import type { MigrationContext } from "../database/migration-context";
import { quoteRole } from "../database/connection";
import { getOrThrow } from "../utils/helper";

export const up = async ({ context }: { context: MigrationContext }) => {
	const app = quoteRole(getOrThrow("DB_USERNAME"));
	await context._sequelize.transaction(async transaction => {
		await context._sequelize.query(`
			ALTER FUNCTION orbithr.auth_command(text,jsonb) RENAME TO auth_command_v3;
			REVOKE ALL ON FUNCTION orbithr.auth_command_v3(text,jsonb) FROM PUBLIC,${app};
			CREATE FUNCTION orbithr.auth_command(op text,a jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
			DECLARE policy jsonb:=orbithr.auth_policy(); s orbithr.auth_sessions%ROWTYPE; tok orbithr.auth_tokens%ROWTYPE; u orbithr.users%ROWTYPE; result jsonb; wanted_panel text; uid uuid;
			BEGIN
				IF op IN ('session','refresh','switch') THEN
					IF op='refresh' THEN SELECT * INTO s FROM orbithr.auth_sessions WHERE refresh_hash=a->>'hash';
					ELSE SELECT * INTO s FROM orbithr.auth_sessions WHERE id=(a->>'sessionId')::uuid; END IF;
					IF s.id IS NOT NULL AND s.last_activity_at<=now()-make_interval(mins=>(policy->>'sessionTimeoutMinutes')::integer) THEN
						UPDATE orbithr.auth_sessions SET revoked_at=coalesce(revoked_at,now()) WHERE id=s.id;
						RETURN NULL;
					END IF;
					wanted_panel:=s.panel;
				ELSIF op='challenge' THEN wanted_panel:=a->'payload'->>'panel';
				ELSIF op='complete' THEN SELECT payload->>'panel' INTO wanted_panel FROM orbithr.auth_tokens WHERE token_hash=a->>'hash';
				END IF;
				IF (policy->>'maintenanceMode')::boolean AND wanted_panel IS NOT NULL AND wanted_panel<>'super_admin' THEN RETURN '{"error":{"status":503,"message":"OrbitHR is temporarily in maintenance. Please try again later."}}'::jsonb; END IF;
				IF op='password' THEN
					SELECT user_id INTO uid FROM orbithr.auth_tokens WHERE token_hash=a->>'hash';
					SELECT * INTO u FROM orbithr.users WHERE id=uid FOR UPDATE;
					SELECT * INTO tok FROM orbithr.auth_tokens WHERE token_hash=a->>'hash' FOR UPDATE;
					IF (tok.kind='reset' OR u.password_hash IS NULL) AND coalesce((a->>'passwordLength')::integer,0)<(policy->>'minimumPasswordLength')::integer THEN RETURN '{"error":{"status":400,"message":"Password is shorter than the current platform policy."}}'::jsonb; END IF;
					IF tok.kind='invite' AND tok.tenant_id IS NULL AND coalesce((tok.payload->>'platform')::boolean,false) THEN
						IF tok.used_at IS NOT NULL OR tok.expires_at<=now() OR u.id IS NULL OR u.status='disabled' OR u.is_system OR u.locked_until>now() THEN RETURN NULL; END IF;
						IF u.password_hash IS NOT NULL THEN
							IF NOT coalesce((a->>'verified')::boolean,false) OR u.password_hash IS DISTINCT FROM a->>'expectedHash' THEN RETURN NULL; END IF;
							IF u.mfa_secret IS NOT NULL AND (a->>'step' IS NULL OR (a->>'step')::bigint<=u.mfa_last_step) THEN RETURN NULL; END IF;
						ELSE
							IF a->>'passwordHash' IS NULL THEN RETURN NULL; END IF;
							UPDATE orbithr.users SET password_hash=a->>'passwordHash',status='active' WHERE id=u.id;
						END IF;
						UPDATE orbithr.users SET failed_attempts=0,locked_until=NULL,mfa_last_step=coalesce((a->>'step')::bigint,mfa_last_step) WHERE id=u.id;
						INSERT INTO orbithr.platform_user_roles(user_id,role_key,created_by) VALUES(u.id,'super_admin',coalesce((tok.payload->>'invitedBy')::uuid,u.id)) ON CONFLICT(user_id,role_key) DO NOTHING;
						UPDATE orbithr.auth_tokens SET used_at=now() WHERE user_id=u.id AND ((kind='invite' AND tenant_id IS NULL) OR kind IN ('login','enroll')) AND used_at IS NULL;
						UPDATE orbithr.auth_sessions SET revoked_at=coalesce(revoked_at,now()) WHERE user_id=u.id;
						INSERT INTO orbithr.auth_events(user_id,action,ip) VALUES(u.id,'auth.platform_invite_accepted',a->>'ip');
						RETURN '{}'::jsonb;
					END IF;
				END IF;
				IF op='sessions' THEN
					UPDATE orbithr.auth_sessions SET revoked_at=now() WHERE user_id=(a->>'userId')::uuid AND revoked_at IS NULL AND last_activity_at<=now()-make_interval(mins=>(policy->>'sessionTimeoutMinutes')::integer);
				END IF;
				result:=orbithr.auth_command_v3(op,a);
				IF result IS NOT NULL AND op IN ('session','switch') THEN UPDATE orbithr.auth_sessions SET last_activity_at=now() WHERE id=(a->>'sessionId')::uuid; END IF;
				RETURN result;
			END $$;
			REVOKE ALL ON FUNCTION orbithr.auth_command(text,jsonb) FROM PUBLIC;
			GRANT EXECUTE ON FUNCTION orbithr.auth_command(text,jsonb) TO ${app};
		`, { transaction });
	});
};
export const down = async ({ context }: { context: MigrationContext }) => {
	const app = quoteRole(getOrThrow("DB_USERNAME"));
	await context._sequelize.transaction(async transaction => {
		await context._sequelize.query(`DROP FUNCTION orbithr.auth_command(text,jsonb); ALTER FUNCTION orbithr.auth_command_v3(text,jsonb) RENAME TO auth_command;
			GRANT EXECUTE ON FUNCTION orbithr.auth_command(text,jsonb) TO ${app};`, { transaction });
	});
};
