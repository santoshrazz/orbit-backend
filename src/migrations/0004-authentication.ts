import type { MigrationContext } from "../database/migration-context";
import { quoteRole } from "../database/connection";
import { getOrThrow } from "../utils/helper";

/** Authentication storage is owner-only. The API uses a fixed-operation function, never owner credentials. */
export const up = async ({ context }: { context: MigrationContext }) => {
	const app = quoteRole(getOrThrow("DB_USERNAME"));
	const owner = quoteRole(getOrThrow("MIGRATION_DB_USERNAME"));
	await context._sequelize.transaction(async transaction => {
		await context._sequelize.query(`
			ALTER TABLE orbithr.users ADD COLUMN failed_attempts integer NOT NULL DEFAULT 0,
				ADD COLUMN locked_until timestamptz, ADD COLUMN mfa_secret text, ADD COLUMN mfa_last_step bigint NOT NULL DEFAULT -1;
			CREATE TABLE orbithr.auth_sessions (
				id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES orbithr.users(id),
				tenant_id uuid REFERENCES orbithr.tenants(id), panel text NOT NULL CHECK(panel IN ('super_admin','admin','hr','employee')),
				refresh_hash text NOT NULL UNIQUE, expires_at timestamptz NOT NULL,
				revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), last_used_at timestamptz NOT NULL DEFAULT now(),
				user_agent text NOT NULL, ip text NOT NULL,
				CHECK ((panel = 'super_admin') = (tenant_id IS NULL))
			);
			CREATE INDEX auth_sessions_user ON orbithr.auth_sessions(user_id);
			CREATE TABLE orbithr.auth_refresh_history (
				token_hash text PRIMARY KEY, session_id uuid NOT NULL REFERENCES orbithr.auth_sessions(id), expires_at timestamptz NOT NULL
			);
			CREATE TABLE orbithr.auth_tokens (
				token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES orbithr.users(id),
				kind text NOT NULL CHECK(kind IN ('login','enroll','reset','invite')),
				tenant_id uuid REFERENCES orbithr.tenants(id), payload jsonb NOT NULL DEFAULT '{}',
				expires_at timestamptz NOT NULL, used_at timestamptz, attempts integer NOT NULL DEFAULT 0,
				created_at timestamptz NOT NULL DEFAULT now()
			);
			CREATE INDEX auth_tokens_user_kind ON orbithr.auth_tokens(user_id, kind);
			CREATE TABLE orbithr.auth_events (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES orbithr.users(id),
				tenant_id uuid REFERENCES orbithr.tenants(id), action text NOT NULL,
				ip text, created_at timestamptz NOT NULL DEFAULT now()
			);
			CREATE INDEX auth_events_user_time ON orbithr.auth_events(user_id, created_at DESC);
		`, { transaction });
		for (const table of ["auth_sessions", "auth_refresh_history", "auth_tokens", "auth_events"]) {
			await context._sequelize.query(`ALTER TABLE orbithr.${table} ENABLE ROW LEVEL SECURITY;
				ALTER TABLE orbithr.${table} FORCE ROW LEVEL SECURITY;
				CREATE POLICY migration_owner ON orbithr.${table} TO ${owner} USING(true) WITH CHECK(true);
				REVOKE ALL ON orbithr.${table} FROM PUBLIC, ${app};`, { transaction });
		}
		await context._sequelize.query(`
			CREATE FUNCTION orbithr.auth_profile(actor uuid) RETURNS jsonb
			LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
				SELECT jsonb_build_object('user', jsonb_build_object('id', u.id, 'email', u.email, 'name', u.name, 'mfaEnabled', u.mfa_secret IS NOT NULL),
					'panels', coalesce((SELECT jsonb_agg(p) FROM (
						SELECT 'super_admin' AS panel, NULL::uuid AS "tenantId", NULL::text AS slug, 'OrbitHR platform' AS name
						WHERE EXISTS(SELECT 1 FROM orbithr.platform_user_roles pr WHERE pr.user_id = u.id AND pr.role_key = 'super_admin')
						UNION ALL SELECT r.key, t.id, t.slug, t.name FROM orbithr.user_roles ur
						JOIN orbithr.roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
						JOIN orbithr.tenants t ON t.id = ur.tenant_id
						WHERE ur.user_id = u.id AND r.key IN ('admin','hr','employee') AND orbithr.has_active_membership(u.id, t.id)
					) p), '[]'::jsonb))
				FROM orbithr.users u WHERE u.id = actor AND u.status = 'active' AND NOT u.is_system
			$$;
			REVOKE ALL ON FUNCTION orbithr.auth_profile(uuid) FROM PUBLIC;

			CREATE FUNCTION orbithr.auth_command(op text, a jsonb) RETURNS jsonb
			LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
			DECLARE u orbithr.users%ROWTYPE; s orbithr.auth_sessions%ROWTYPE; tok orbithr.auth_tokens%ROWTYPE;
				profile jsonb; choice jsonb; uid uuid; tid uuid; rid uuid; sid uuid; ok boolean; result jsonb;
			BEGIN
				IF op = 'identity' THEN
					SELECT * INTO u FROM orbithr.users WHERE (email = a->>'email' OR id = nullif(a->>'userId','')::uuid) AND NOT is_system;
					IF NOT FOUND THEN RETURN NULL; END IF;
					RETURN to_jsonb(u) || jsonb_build_object('profile', orbithr.auth_profile(u.id), 'superAdmin', EXISTS(SELECT 1 FROM orbithr.platform_user_roles WHERE user_id = u.id));
				ELSIF op = 'failure' THEN
					SELECT * INTO u FROM orbithr.users WHERE email = a->>'email' AND status = 'active' AND NOT is_system FOR UPDATE;
					IF FOUND THEN
						UPDATE orbithr.users SET failed_attempts = CASE WHEN locked_until <= now() THEN 1 ELSE failed_attempts + 1 END,
							locked_until = CASE WHEN failed_attempts >= 4 AND (locked_until IS NULL OR locked_until > now()) THEN now() + interval '15 minutes' ELSE NULL END WHERE id = u.id;
					END IF;
					INSERT INTO orbithr.auth_events(user_id, action, ip) VALUES(u.id, 'auth.failed', a->>'ip');
					RETURN '{}'::jsonb;
				ELSIF op = 'challenge' THEN
					SELECT * INTO u FROM orbithr.users WHERE id = (a->>'userId')::uuid FOR UPDATE;
					IF u.status <> 'active' OR u.is_system OR u.password_hash IS DISTINCT FROM a->>'passwordHash' OR u.locked_until > now() THEN RETURN NULL; END IF;
					IF u.mfa_secret IS NULL AND a->'payload'->>'pendingSecret' IS NULL AND EXISTS(SELECT 1 FROM orbithr.platform_user_roles WHERE user_id=u.id) THEN RETURN NULL; END IF;
					INSERT INTO orbithr.auth_tokens(token_hash,user_id,kind,payload,expires_at)
					VALUES(a->>'hash',u.id,a->>'kind',a->'payload' || jsonb_build_object('passwordHash',u.password_hash),now()+interval '5 minutes');
					RETURN '{}'::jsonb;
				ELSIF op = 'challenge_read' THEN
					SELECT * INTO tok FROM orbithr.auth_tokens WHERE token_hash = a->>'hash' AND kind IN ('login','enroll') AND used_at IS NULL AND expires_at > now() AND attempts < 5;
					IF NOT FOUND THEN RETURN NULL; END IF;
					SELECT * INTO u FROM orbithr.users WHERE id = tok.user_id AND status = 'active' AND NOT is_system;
					IF NOT FOUND OR u.locked_until > now() OR u.password_hash IS DISTINCT FROM tok.payload->>'passwordHash' THEN RETURN NULL; END IF;
					RETURN to_jsonb(tok) || jsonb_build_object('secret',u.mfa_secret,'lastStep',u.mfa_last_step,'superAdmin',EXISTS(SELECT 1 FROM orbithr.platform_user_roles WHERE user_id = u.id));
				ELSIF op = 'complete' THEN
					-- Consistent user -> token lock order also serializes MFA replay and password changes.
					SELECT user_id INTO uid FROM orbithr.auth_tokens WHERE token_hash = a->>'hash';
					SELECT * INTO u FROM orbithr.users WHERE id = uid FOR UPDATE;
					SELECT * INTO tok FROM orbithr.auth_tokens WHERE token_hash = a->>'hash' FOR UPDATE;
					IF tok.token_hash IS NULL OR tok.kind NOT IN ('login','enroll') OR tok.used_at IS NOT NULL OR tok.expires_at <= now() OR tok.attempts >= 5
						OR u.status <> 'active' OR u.is_system OR u.locked_until > now() OR u.password_hash IS DISTINCT FROM tok.payload->>'passwordHash' THEN RETURN NULL; END IF;
					IF tok.payload->>'slug' IS DISTINCT FROM a->>'slug' THEN RETURN NULL; END IF;
					IF NOT coalesce((a->>'verified')::boolean,false) OR ((u.mfa_secret IS NOT NULL OR tok.payload->>'pendingSecret' IS NOT NULL) AND (a->>'step')::bigint <= u.mfa_last_step) THEN
						UPDATE orbithr.auth_tokens SET attempts = attempts + 1 WHERE token_hash = tok.token_hash;
						UPDATE orbithr.users SET failed_attempts = failed_attempts + 1, locked_until = CASE WHEN failed_attempts >= 4 THEN now()+interval '15 minutes' ELSE locked_until END WHERE id = u.id;
						INSERT INTO orbithr.auth_events(user_id,action,ip) VALUES(u.id,'auth.mfa_failed',a->>'ip'); RETURN NULL;
					END IF;
					profile := orbithr.auth_profile(u.id);
					SELECT p INTO choice FROM jsonb_array_elements(profile->'panels') p
						WHERE p->>'panel' = tok.payload->>'panel' AND p->>'slug' IS NOT DISTINCT FROM tok.payload->>'slug';
					IF choice IS NULL THEN RETURN NULL; END IF;
					IF (EXISTS(SELECT 1 FROM orbithr.platform_user_roles WHERE user_id=u.id) OR u.mfa_secret IS NOT NULL) AND a->>'step' IS NULL THEN RETURN NULL; END IF;
					IF EXISTS(SELECT 1 FROM orbithr.platform_user_roles WHERE user_id=u.id) AND coalesce(u.mfa_secret,tok.payload->>'pendingSecret') IS NULL THEN RETURN NULL; END IF;
					UPDATE orbithr.users SET failed_attempts = 0, locked_until = NULL,
						mfa_secret = coalesce(mfa_secret,tok.payload->>'pendingSecret'), mfa_last_step = coalesce((a->>'step')::bigint,mfa_last_step) WHERE id = u.id;
					UPDATE orbithr.auth_tokens SET used_at = now() WHERE token_hash = tok.token_hash;
					IF tok.kind = 'enroll' THEN UPDATE orbithr.auth_sessions SET revoked_at = now() WHERE user_id = u.id AND revoked_at IS NULL; END IF;
					sid := (a->>'sessionId')::uuid;
					INSERT INTO orbithr.auth_sessions(id,user_id,tenant_id,panel,refresh_hash,expires_at,user_agent,ip)
					VALUES(sid,u.id,(choice->>'tenantId')::uuid,choice->>'panel',a->>'refreshHash',now()+interval '30 days',left(a->>'userAgent',300),a->>'ip');
					INSERT INTO orbithr.auth_events(user_id,tenant_id,action,ip) VALUES(u.id,(choice->>'tenantId')::uuid,CASE WHEN tok.kind = 'enroll' THEN 'auth.mfa_enabled' ELSE 'auth.signed_in' END,a->>'ip');
					RETURN jsonb_build_object('session', (SELECT to_jsonb(x) FROM orbithr.auth_sessions x WHERE id = sid), 'profile',orbithr.auth_profile(u.id));
				ELSIF op IN ('session','refresh','switch') THEN
					IF op = 'refresh' THEN
						SELECT user_id INTO uid FROM orbithr.auth_sessions WHERE refresh_hash = a->>'hash';
						IF uid IS NULL THEN SELECT s1.user_id INTO uid FROM orbithr.auth_refresh_history h JOIN orbithr.auth_sessions s1 ON s1.id=h.session_id WHERE h.token_hash=a->>'hash'; END IF;
					ELSE SELECT user_id INTO uid FROM orbithr.auth_sessions WHERE id = (a->>'sessionId')::uuid; END IF;
					PERFORM 1 FROM orbithr.users WHERE id = uid FOR UPDATE;
					IF op = 'refresh' THEN
						SELECT * INTO s FROM orbithr.auth_sessions WHERE refresh_hash = a->>'hash' FOR UPDATE;
						IF NOT FOUND THEN
							SELECT session_id INTO sid FROM orbithr.auth_refresh_history WHERE token_hash=a->>'hash' AND expires_at > now();
							UPDATE orbithr.auth_sessions SET revoked_at=coalesce(revoked_at,now()) WHERE id=sid;
							IF sid IS NOT NULL THEN INSERT INTO orbithr.auth_events(user_id,action,ip) VALUES(uid,'auth.refresh_reuse',a->>'ip'); END IF;
							RETURN NULL;
						END IF;
					ELSE SELECT * INTO s FROM orbithr.auth_sessions WHERE id=(a->>'sessionId')::uuid AND user_id=(a->>'userId')::uuid FOR UPDATE; END IF;
					IF s.id IS NULL OR s.revoked_at IS NOT NULL OR s.expires_at <= now() THEN RETURN NULL; END IF;
					profile := orbithr.auth_profile(s.user_id);
					SELECT p INTO choice FROM jsonb_array_elements(profile->'panels') p WHERE p->>'panel'=s.panel AND p->>'tenantId' IS NOT DISTINCT FROM s.tenant_id::text;
					IF choice IS NULL OR choice->>'slug' IS DISTINCT FROM a->>'slug' THEN RETURN NULL; END IF;
					IF EXISTS(SELECT 1 FROM orbithr.platform_user_roles WHERE user_id=s.user_id) AND NOT coalesce((profile->'user'->>'mfaEnabled')::boolean,false) THEN RETURN NULL; END IF;
					IF op='switch' THEN
						SELECT p INTO choice FROM jsonb_array_elements(profile->'panels') p WHERE p->>'panel'=a->>'panel' AND p->>'tenantId' IS NOT DISTINCT FROM s.tenant_id::text;
						IF choice IS NULL THEN RETURN NULL; END IF;
						UPDATE orbithr.auth_sessions SET panel=a->>'panel' WHERE id=s.id;
					END IF;
					IF op IN ('refresh','switch') THEN
						INSERT INTO orbithr.auth_refresh_history(token_hash,session_id,expires_at) VALUES(s.refresh_hash,s.id,s.expires_at);
						UPDATE orbithr.auth_sessions SET refresh_hash=a->>'nextHash',last_used_at=now() WHERE id=s.id;
					END IF;
					RETURN jsonb_build_object('session',(SELECT to_jsonb(x) FROM orbithr.auth_sessions x WHERE id=s.id),'profile',profile);
				ELSIF op='sessions' THEN
					RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'panel',panel,'tenantId',tenant_id,'createdAt',created_at,'lastUsedAt',last_used_at,'expiresAt',expires_at,'userAgent',user_agent,'ip',ip) ORDER BY created_at DESC)
						FROM orbithr.auth_sessions WHERE user_id=(a->>'userId')::uuid AND revoked_at IS NULL AND expires_at > now()),'[]'::jsonb);
				ELSIF op='revoke' THEN
					PERFORM 1 FROM orbithr.users WHERE id=(a->>'userId')::uuid FOR UPDATE;
					UPDATE orbithr.auth_sessions SET revoked_at=now() WHERE user_id=(a->>'userId')::uuid AND (coalesce((a->>'all')::boolean,false) OR id=(a->>'sessionId')::uuid) AND revoked_at IS NULL;
					INSERT INTO orbithr.auth_events(user_id,action,ip) VALUES((a->>'userId')::uuid,'auth.session_revoked',a->>'ip'); RETURN '{}'::jsonb;
				ELSIF op='reset_issue' THEN
					SELECT * INTO u FROM orbithr.users WHERE email=a->>'email' AND status='active' AND NOT is_system FOR UPDATE;
					IF NOT FOUND THEN RETURN NULL; END IF;
					UPDATE orbithr.auth_tokens SET used_at=now() WHERE user_id=u.id AND kind='reset' AND used_at IS NULL;
					INSERT INTO orbithr.auth_tokens(token_hash,user_id,kind,expires_at) VALUES(a->>'hash',u.id,'reset',now()+interval '30 minutes');
					INSERT INTO orbithr.auth_events(user_id,action,ip) VALUES(u.id,'auth.reset_requested',a->>'ip');
					RETURN jsonb_build_object('email',u.email);
				ELSIF op='token_read' THEN
					SELECT * INTO tok FROM orbithr.auth_tokens WHERE token_hash=a->>'hash' AND kind=a->>'kind' AND used_at IS NULL AND expires_at>now();
					IF NOT FOUND THEN RETURN NULL; END IF;
					SELECT * INTO u FROM orbithr.users WHERE id=tok.user_id AND NOT is_system AND status<>'disabled';
					IF NOT FOUND THEN RETURN NULL; END IF;
					RETURN jsonb_build_object('userId',u.id,'hasPassword',u.password_hash IS NOT NULL,'mfaEnabled',u.mfa_secret IS NOT NULL,'email',u.email,'name',u.name,'tenantId',tok.tenant_id);
				ELSIF op='password' THEN
					SELECT user_id INTO uid FROM orbithr.auth_tokens WHERE token_hash=a->>'hash';
					SELECT * INTO u FROM orbithr.users WHERE id=uid FOR UPDATE;
					SELECT * INTO tok FROM orbithr.auth_tokens WHERE token_hash=a->>'hash' FOR UPDATE;
					IF tok.token_hash IS NULL OR tok.kind NOT IN ('reset','invite') OR tok.used_at IS NOT NULL OR tok.expires_at<=now() OR u.status='disabled' OR u.is_system THEN RETURN NULL; END IF;
					IF tok.kind='invite' THEN
						-- Existing identities accept with their current authenticated identity; an invite cannot reset their global password.
						IF u.locked_until > now() THEN RETURN NULL; END IF;
						IF u.password_hash IS NOT NULL AND u.id IS DISTINCT FROM nullif(a->>'actorId','')::uuid THEN
							IF NOT coalesce((a->>'verified')::boolean,false) OR u.password_hash IS DISTINCT FROM a->>'expectedHash' THEN RETURN NULL; END IF;
							IF u.mfa_secret IS NOT NULL THEN
								IF a->>'step' IS NULL OR (a->>'step')::bigint <= u.mfa_last_step THEN RETURN NULL; END IF;
								UPDATE orbithr.users SET mfa_last_step=(a->>'step')::bigint WHERE id=u.id;
							END IF;
						END IF;
						IF u.password_hash IS NULL AND a->>'passwordHash' IS NULL THEN RETURN NULL; END IF;
						IF NOT EXISTS(SELECT 1 FROM orbithr.tenants WHERE id=tok.tenant_id AND status IN ('trial','active') AND (status<>'trial' OR trial_ends_at IS NULL OR trial_ends_at>now())) THEN RETURN NULL; END IF;
						UPDATE orbithr.tenant_memberships SET status='active' WHERE tenant_id=tok.tenant_id AND user_id=u.id AND status='invited';
						IF NOT FOUND THEN RETURN NULL; END IF;
						UPDATE orbithr.employees SET user_id=u.id WHERE tenant_id=tok.tenant_id AND work_email=u.email AND user_id IS NULL AND deleted_at IS NULL;
					END IF;
					IF tok.kind='reset' OR u.password_hash IS NULL THEN
						UPDATE orbithr.users SET password_hash=a->>'passwordHash',status='active',failed_attempts=0,locked_until=NULL WHERE id=u.id;
						INSERT INTO orbithr.auth_events(user_id,action,ip) VALUES(u.id,'auth.password_changed',a->>'ip');
						UPDATE orbithr.auth_sessions SET revoked_at=now() WHERE user_id=u.id AND revoked_at IS NULL;
						UPDATE orbithr.auth_tokens SET used_at=now() WHERE user_id=u.id AND kind IN ('login','enroll','reset') AND used_at IS NULL;
					END IF;
					UPDATE orbithr.auth_tokens SET used_at=now() WHERE token_hash=tok.token_hash;
					INSERT INTO orbithr.auth_events(user_id,tenant_id,action,ip) VALUES(u.id,tok.tenant_id,CASE WHEN tok.kind='invite' THEN 'auth.invite_accepted' ELSE 'auth.password_reset' END,a->>'ip'); RETURN '{}'::jsonb;
				ELSIF op='invite' THEN
					uid:=(a->>'actorId')::uuid; tid:=(a->>'tenantId')::uuid;
					-- Authorization is repeated here, inside the write transaction.
					IF NOT EXISTS(SELECT 1 FROM orbithr.auth_sessions active_session WHERE id=(a->>'sessionId')::uuid AND user_id=uid AND revoked_at IS NULL AND expires_at>now()
						AND ((panel='super_admin' AND tenant_id IS NULL) OR (panel='admin' AND tenant_id=tid AND orbithr.has_active_membership(uid,tid)))
						AND EXISTS(SELECT 1 FROM jsonb_array_elements(orbithr.auth_profile(uid)->'panels') assigned
							WHERE assigned->>'panel'=active_session.panel AND assigned->>'tenantId' IS NOT DISTINCT FROM active_session.tenant_id::text)) THEN RETURN NULL; END IF;
					IF NOT EXISTS(SELECT 1 FROM orbithr.tenants WHERE id=tid AND status IN ('active','trial') AND (status<>'trial' OR trial_ends_at IS NULL OR trial_ends_at>now())) THEN RETURN NULL; END IF;
					IF a->>'role' NOT IN ('admin','hr','employee') THEN RETURN NULL; END IF;
					SELECT id INTO rid FROM orbithr.roles WHERE tenant_id=tid AND key=a->>'role';
					IF rid IS NULL THEN RETURN NULL; END IF;
					-- Prevent concurrent first invitations for the same global identity.
					PERFORM pg_advisory_xact_lock(hashtext('invite:' || (a->>'email')));
					INSERT INTO orbithr.users(email,name,created_by) VALUES(a->>'email',a->>'name',uid) ON CONFLICT(lower(email)) DO NOTHING;
					SELECT * INTO u FROM orbithr.users WHERE email=a->>'email' FOR UPDATE;
					IF u.status='disabled' OR u.is_system THEN RETURN NULL; END IF;
					IF EXISTS(SELECT 1 FROM orbithr.tenant_memberships WHERE tenant_id=tid AND user_id=u.id AND status<>'invited') THEN RETURN NULL; END IF;
					INSERT INTO orbithr.tenant_memberships(tenant_id,user_id,status,created_by) VALUES(tid,u.id,'invited',uid) ON CONFLICT(tenant_id,user_id) DO NOTHING;
					DELETE FROM orbithr.user_roles WHERE tenant_id=tid AND user_id=u.id;
					INSERT INTO orbithr.user_roles(tenant_id,user_id,role_id,created_by) VALUES(tid,u.id,rid,uid);
					UPDATE orbithr.auth_tokens SET used_at=now() WHERE user_id=u.id AND tenant_id=tid AND kind='invite' AND used_at IS NULL;
					INSERT INTO orbithr.auth_tokens(token_hash,user_id,tenant_id,kind,expires_at) VALUES(a->>'hash',u.id,tid,'invite',now()+interval '48 hours');
					INSERT INTO orbithr.auth_events(user_id,tenant_id,action,ip) VALUES(uid,tid,'auth.invited',a->>'ip');
					RETURN jsonb_build_object('email',u.email,'slug',(SELECT slug FROM orbithr.tenants WHERE id=tid));
				ELSE RAISE EXCEPTION 'Unsupported authentication operation'; END IF;
			END $$;
			REVOKE ALL ON FUNCTION orbithr.auth_command(text,jsonb) FROM PUBLIC;
			GRANT EXECUTE ON FUNCTION orbithr.auth_command(text,jsonb) TO ${app};
		`, { transaction });
	});
};

export const down = async ({ context }: { context: MigrationContext }) => {
	await context._sequelize.transaction(async transaction => {
		await context._sequelize.query(`DROP FUNCTION orbithr.auth_command(text,jsonb); DROP FUNCTION orbithr.auth_profile(uuid);
			DROP TABLE orbithr.auth_events, orbithr.auth_tokens, orbithr.auth_refresh_history, orbithr.auth_sessions;
			ALTER TABLE orbithr.users DROP COLUMN failed_attempts, DROP COLUMN locked_until, DROP COLUMN mfa_secret, DROP COLUMN mfa_last_step;`, { transaction });
	});
};
