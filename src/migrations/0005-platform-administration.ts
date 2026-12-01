import type { MigrationContext } from "../database/migration-context";
import { quoteRole } from "../database/connection";
import { getOrThrow } from "../utils/helper";

export const up = async ({ context }: { context: MigrationContext }) => {
	const app = quoteRole(getOrThrow("DB_USERNAME"));
	await context._sequelize.transaction(async transaction => {
		await context._sequelize.query(`
			ALTER TABLE orbithr.tenants ADD COLUMN city text NOT NULL DEFAULT '', ADD COLUMN provision_key uuid UNIQUE, ADD COLUMN provision_fingerprint text;
			ALTER TABLE orbithr.plans ADD COLUMN monthly_price_paise bigint CHECK(monthly_price_paise >= 0), ADD COLUMN entitlement_version integer NOT NULL DEFAULT 1;
			ALTER TABLE orbithr.auth_sessions ADD COLUMN last_activity_at timestamptz NOT NULL DEFAULT now();
			INSERT INTO orbithr.system_settings(key,value) VALUES ('minimum_password_length','12'),('session_timeout_minutes','30'),('maintenance_mode','false') ON CONFLICT(key) DO NOTHING;
			UPDATE orbithr.system_settings SET value='12' WHERE key='minimum_password_length' AND (value::text)::integer < 12;

			CREATE FUNCTION orbithr.auth_policy() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
				SELECT jsonb_build_object('minimumPasswordLength',coalesce((SELECT (value::text)::integer FROM orbithr.system_settings WHERE key='minimum_password_length'),12),
					'sessionTimeoutMinutes',coalesce((SELECT (value::text)::integer FROM orbithr.system_settings WHERE key='session_timeout_minutes'),30),
					'maintenanceMode',coalesce((SELECT (value::text)::boolean FROM orbithr.system_settings WHERE key='maintenance_mode'),false))
			$$;
			REVOKE ALL ON FUNCTION orbithr.auth_policy() FROM PUBLIC;
			GRANT EXECUTE ON FUNCTION orbithr.auth_policy() TO ${app};

			CREATE FUNCTION orbithr.platform_command(op text, actor uuid, session uuid, a jsonb) RETURNS jsonb
			LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
			DECLARE result jsonb; page_number integer:=coalesce((a->>'page')::integer,1); page_size integer:=coalesce((a->>'pageSize')::integer,20);
				search_text text:=coalesce(a->>'search',''); total bigint; tid uuid; uid uuid; rid uuid; target uuid; role_record record;
				plan_record orbithr.plans%ROWTYPE; tenant_record orbithr.tenants%ROWTYPE; user_record orbithr.users%ROWTYPE;
				role_defaults jsonb; permission text; module_key text; item text; invitation jsonb; action_name text; policy jsonb;
			BEGIN
				IF op NOT IN ('overview','organizations','organization_create','organization_update','organization_status','users','user_invite','user_status','plans','plan_save','plan_module','audit','settings','settings_save') THEN RAISE EXCEPTION USING ERRCODE='P0400',MESSAGE='Unsupported platform operation.'; END IF;
				IF op NOT IN ('overview','organizations','users','plans','audit','settings') THEN PERFORM pg_advisory_xact_lock(hashtext('orbithr_platform_admin')); END IF;
				policy:=orbithr.auth_policy();
				IF NOT EXISTS(SELECT 1 FROM orbithr.auth_sessions s JOIN orbithr.users u ON u.id=s.user_id JOIN orbithr.platform_user_roles p ON p.user_id=u.id
					WHERE s.id=session AND s.user_id=actor AND s.panel='super_admin' AND s.tenant_id IS NULL AND s.revoked_at IS NULL AND s.expires_at>now()
					AND s.last_activity_at>now()-make_interval(mins=>(policy->>'sessionTimeoutMinutes')::integer) AND u.status='active' AND NOT u.is_system AND u.mfa_secret IS NOT NULL) THEN
					RAISE EXCEPTION USING ERRCODE='P0403',MESSAGE='An active two-factor Super Admin session is required.';
				END IF;
				IF page_number<1 OR page_size<1 OR page_size>100 THEN RAISE EXCEPTION USING ERRCODE='P0400',MESSAGE='Invalid pagination.'; END IF;
				target:=nullif(a->>'id','')::uuid;
				IF op='overview' THEN
					SELECT jsonb_build_object('organizations',(SELECT count(*) FROM orbithr.tenants),'activeOrganizations',(SELECT count(*) FROM orbithr.tenants WHERE status='active'),
						'employees',(SELECT count(*) FROM orbithr.employees WHERE deleted_at IS NULL),'users',(SELECT count(*) FROM orbithr.users WHERE NOT is_system),
						'pendingInvitations',(SELECT count(*) FROM orbithr.auth_tokens WHERE kind='invite' AND used_at IS NULL AND expires_at>now()),
						'recentActivity',coalesce((SELECT jsonb_agg(x) FROM (SELECT l.id,l.action,l.created_at,u.name AS actor_name FROM orbithr.audit_log l JOIN orbithr.users u ON u.id=l.actor_id WHERE l.tenant_id IS NULL ORDER BY l.created_at DESC,l.id LIMIT 5) x),'[]'),
						'organizationsByPlan',coalesce((SELECT jsonb_agg(x) FROM (SELECT p.id,p.name,count(t.id) AS organizations FROM orbithr.plans p LEFT JOIN orbithr.tenants t ON t.plan_id=p.id GROUP BY p.id ORDER BY p.name) x),'[]')) INTO result;
				ELSIF op='organizations' THEN
					WITH filtered AS (SELECT t.id,t.name,t.slug,t.city,t.status,t.plan_id,p.name AS plan_name,t.trial_ends_at,t.timezone,t.created_at,
						(SELECT count(*) FROM orbithr.employees e WHERE e.tenant_id=t.id AND e.deleted_at IS NULL) AS employees,
						(SELECT u.email FROM orbithr.tenant_memberships m JOIN orbithr.user_roles ur ON ur.tenant_id=m.tenant_id AND ur.user_id=m.user_id JOIN orbithr.roles r ON r.id=ur.role_id AND r.tenant_id=m.tenant_id JOIN orbithr.users u ON u.id=m.user_id WHERE m.tenant_id=t.id AND r.key='admin' ORDER BY m.created_at LIMIT 1) AS admin_email
						FROM orbithr.tenants t JOIN orbithr.plans p ON p.id=t.plan_id WHERE (search_text='' OR t.name ILIKE '%'||search_text||'%' OR t.slug ILIKE '%'||search_text||'%')
						AND (coalesce(a->>'status','')='' OR t.status=a->>'status') AND (coalesce(a->>'planId','')='' OR t.plan_id=(a->>'planId')::uuid))
					SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(x) FROM (SELECT * FROM filtered ORDER BY created_at DESC,id LIMIT page_size OFFSET (page_number-1)*page_size) x),'[]'),'total',(SELECT count(*) FROM filtered)) INTO result;
				ELSIF op='organization_create' THEN
					SELECT * INTO tenant_record FROM orbithr.tenants WHERE provision_key=(a->>'requestId')::uuid;
					IF FOUND THEN
						IF tenant_record.created_by<>actor OR tenant_record.provision_fingerprint IS DISTINCT FROM a->>'requestFingerprint' THEN RAISE EXCEPTION USING ERRCODE='P0409',MESSAGE='This provisioning request already exists with different details.'; END IF;
						result:=jsonb_build_object('id',tenant_record.id,'slug',tenant_record.slug,'replayed',true); target:=tenant_record.id;
					ELSE
						SELECT * INTO plan_record FROM orbithr.plans WHERE id=(a->>'planId')::uuid AND active;
						IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0400',MESSAGE='Choose an active plan.'; END IF;
						INSERT INTO orbithr.tenants(name,slug,city,plan_id,status,trial_ends_at,timezone,created_by,provision_key,provision_fingerprint)
						VALUES(a->>'name',a->>'slug',a->>'city',plan_record.id,'trial',now()+make_interval(days=>(a->>'trialDays')::integer),a->>'timezone',actor,(a->>'requestId')::uuid,a->>'requestFingerprint') RETURNING id INTO tid;
						role_defaults:='{"admin":{"name":"Organization Admin","permissions":["organization.manage","users.manage","roles.manage","modules.manage"]},"hr":{"name":"HR Admin","permissions":["employees.view","employees.create","employees.edit","attendance.manage","leave.view","leave.approve","salary.manage","payroll.calculate","payroll.approve","payroll.publish","payslips.manage"]},"employee":{"name":"Employee","permissions":["employees.view_own","attendance.manage_own","leave.manage_own","payslips.view_own"]}}';
						FOR role_record IN SELECT key,value FROM jsonb_each(role_defaults) LOOP
							INSERT INTO orbithr.roles(tenant_id,key,name,is_system,created_by) VALUES(tid,role_record.key,role_record.value->>'name',true,actor) RETURNING id INTO rid;
							FOR permission IN SELECT jsonb_array_elements_text(role_record.value->'permissions') LOOP INSERT INTO orbithr.role_permissions(tenant_id,role_id,permission_key,created_by) VALUES(tid,rid,permission,actor); END LOOP;
						END LOOP;
						FOR item IN SELECT jsonb_array_elements_text(a->'departments') LOOP INSERT INTO orbithr.departments(tenant_id,name,created_by) VALUES(tid,item,actor); END LOOP;
						INSERT INTO orbithr.locations(tenant_id,name,type,created_by) VALUES(tid,a->>'city','head_office',actor);
						INSERT INTO orbithr.tenant_modules(tenant_id,module_key,enabled,created_by) SELECT tid,m.key,EXISTS(SELECT 1 FROM orbithr.plan_modules pm WHERE pm.plan_id=plan_record.id AND pm.module_key=m.key),actor FROM orbithr.modules m;
						INSERT INTO orbithr.tenant_settings(tenant_id,key,value,created_by) VALUES(tid,'financial_year_start_month','4',actor),(tid,'working_days','[1,2,3,4,5]',actor);
						invitation:=orbithr.auth_command('invite',jsonb_build_object('actorId',actor,'sessionId',session,'tenantId',tid,'email',a->>'adminEmail','name',a->>'adminName','role','admin','hash',a->>'inviteHash'));
						IF invitation IS NULL OR invitation ? 'error' THEN RAISE EXCEPTION USING ERRCODE='P0409',MESSAGE='The first Admin invitation could not be created. Check the identity status.'; END IF;
						result:=jsonb_build_object('id',tid,'slug',a->>'slug','email',a->>'adminEmail','replayed',false); target:=tid;
					END IF;
				ELSIF op='organization_update' THEN
					SELECT * INTO tenant_record FROM orbithr.tenants WHERE id=target FOR UPDATE;
					IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0404',MESSAGE='Organization not found.'; END IF;
					IF NOT EXISTS(SELECT 1 FROM orbithr.plans WHERE id=(a->>'planId')::uuid AND active) THEN RAISE EXCEPTION USING ERRCODE='P0400',MESSAGE='Choose an active plan.'; END IF;
					UPDATE orbithr.tenants SET name=a->>'name',city=a->>'city',timezone=a->>'timezone',plan_id=(a->>'planId')::uuid,trial_ends_at=CASE WHEN a ? 'trialEndsAt' THEN (a->>'trialEndsAt')::timestamptz ELSE trial_ends_at END WHERE id=target;
					-- Slugs stay immutable so sessions and invitation URLs cannot silently move hosts.
					result:=jsonb_build_object('id',target);
				ELSIF op='organization_status' THEN
					UPDATE orbithr.tenants SET status=a->>'status' WHERE id=target;
					IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0404',MESSAGE='Organization not found.'; END IF;
					IF a->>'status'='suspended' THEN
						UPDATE orbithr.auth_sessions SET revoked_at=coalesce(revoked_at,now()) WHERE tenant_id=target;
						UPDATE orbithr.auth_tokens SET used_at=now() WHERE kind IN ('login','enroll') AND payload->>'slug'=(SELECT slug FROM orbithr.tenants WHERE id=target) AND used_at IS NULL;
					END IF;
					result:=jsonb_build_object('id',target,'status',a->>'status');
				ELSIF op='users' THEN
					WITH filtered AS (SELECT u.id,u.email,u.name,u.status,u.created_at,
						(SELECT max(s.last_used_at) FROM orbithr.auth_sessions s WHERE s.user_id=u.id) AS last_active,
						EXISTS(SELECT 1 FROM orbithr.platform_user_roles WHERE user_id=u.id) AS super_admin,
						coalesce((SELECT jsonb_agg(jsonb_build_object('tenantId',t.id,'organization',t.name,'role',r.key,'status',m.status)) FROM orbithr.tenant_memberships m JOIN orbithr.tenants t ON t.id=m.tenant_id JOIN orbithr.user_roles ur ON ur.tenant_id=m.tenant_id AND ur.user_id=m.user_id JOIN orbithr.roles r ON r.id=ur.role_id AND r.tenant_id=ur.tenant_id WHERE m.user_id=u.id),'[]') AS memberships,
						EXISTS(SELECT 1 FROM orbithr.auth_tokens tok WHERE tok.user_id=u.id AND kind='invite' AND used_at IS NULL AND expires_at>now()) AS invitation_pending,
						coalesce((SELECT jsonb_agg(jsonb_build_object('tenantId',tok.tenant_id,'expiresAt',tok.expires_at,'role',CASE WHEN tok.tenant_id IS NULL THEN 'super_admin' ELSE
							(SELECT r.key FROM orbithr.user_roles ur JOIN orbithr.roles r ON r.tenant_id=ur.tenant_id AND r.id=ur.role_id WHERE ur.user_id=u.id AND ur.tenant_id=tok.tenant_id LIMIT 1) END))
							FROM orbithr.auth_tokens tok WHERE tok.user_id=u.id AND tok.kind='invite' AND tok.used_at IS NULL),'[]') AS invitations
						FROM orbithr.users u WHERE NOT u.is_system AND (search_text='' OR u.email ILIKE '%'||search_text||'%' OR u.name ILIKE '%'||search_text||'%')
						AND (coalesce(a->>'status','')='' OR u.status=a->>'status')
						AND (coalesce(a->>'tenantId','')='' OR EXISTS(SELECT 1 FROM orbithr.tenant_memberships m WHERE m.user_id=u.id AND m.tenant_id=(a->>'tenantId')::uuid))
						AND (coalesce(a->>'role','')='' OR (a->>'role'='super_admin' AND (EXISTS(SELECT 1 FROM orbithr.platform_user_roles p WHERE p.user_id=u.id) OR EXISTS(SELECT 1 FROM orbithr.auth_tokens tok WHERE tok.user_id=u.id AND tok.kind='invite' AND tok.tenant_id IS NULL AND tok.used_at IS NULL))) OR EXISTS(SELECT 1 FROM orbithr.user_roles ur JOIN orbithr.roles r ON r.tenant_id=ur.tenant_id AND r.id=ur.role_id WHERE ur.user_id=u.id AND r.key=a->>'role')))
					SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(x) FROM (SELECT * FROM filtered ORDER BY created_at DESC,id LIMIT page_size OFFSET (page_number-1)*page_size) x),'[]'),'total',(SELECT count(*) FROM filtered)) INTO result;
				ELSIF op='user_invite' THEN
					IF a->>'role'<>'super_admin' THEN
						result:=orbithr.auth_command('invite',a || jsonb_build_object('actorId',actor,'sessionId',session,'hash',a->>'inviteHash'));
						IF result IS NULL OR result ? 'error' THEN RAISE EXCEPTION USING ERRCODE='P0409',MESSAGE='Invitation requires an active organization and an invited membership.'; END IF;
					ELSE
						PERFORM pg_advisory_xact_lock(hashtext('invite:'||(a->>'email')));
						INSERT INTO orbithr.users(email,name,created_by) VALUES(a->>'email',a->>'name',actor) ON CONFLICT(lower(email)) DO NOTHING;
						SELECT * INTO user_record FROM orbithr.users WHERE email=a->>'email' FOR UPDATE;
						IF user_record.is_system OR user_record.status='disabled' OR EXISTS(SELECT 1 FROM orbithr.platform_user_roles WHERE user_id=user_record.id) THEN RAISE EXCEPTION USING ERRCODE='P0409',MESSAGE='This identity cannot receive a platform invitation.'; END IF;
						UPDATE orbithr.auth_tokens SET used_at=now() WHERE user_id=user_record.id AND kind='invite' AND tenant_id IS NULL AND used_at IS NULL;
						INSERT INTO orbithr.auth_tokens(token_hash,user_id,kind,payload,expires_at) VALUES(a->>'inviteHash',user_record.id,'invite',jsonb_build_object('platform',true,'invitedBy',actor),now()+interval '48 hours');
						result:=jsonb_build_object('email',user_record.email,'slug',NULL); target:=user_record.id;
					END IF;
				ELSIF op='user_status' THEN
					SELECT * INTO user_record FROM orbithr.users WHERE id=target AND NOT is_system FOR UPDATE;
					IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0404',MESSAGE='User not found.'; END IF;
					IF a->>'status'='disabled' AND (target=actor OR (EXISTS(SELECT 1 FROM orbithr.platform_user_roles WHERE user_id=target) AND (SELECT count(*) FROM orbithr.platform_user_roles p JOIN orbithr.users u ON u.id=p.user_id WHERE u.status='active')<=1)) THEN RAISE EXCEPTION USING ERRCODE='P0409',MESSAGE='You cannot disable yourself or the last active Super Admin.'; END IF;
					UPDATE orbithr.users SET status=CASE WHEN a->>'status'='disabled' THEN 'disabled' WHEN password_hash IS NULL THEN 'invited' ELSE 'active' END WHERE id=target;
					IF a->>'status'='disabled' THEN
						UPDATE orbithr.auth_sessions SET revoked_at=coalesce(revoked_at,now()) WHERE user_id=target;
						UPDATE orbithr.auth_tokens SET used_at=now() WHERE user_id=target AND used_at IS NULL;
					END IF;
					result:=jsonb_build_object('id',target);
				ELSIF op='plans' THEN
					WITH filtered AS (SELECT p.*,coalesce((SELECT jsonb_agg(pm.module_key ORDER BY pm.module_key) FROM orbithr.plan_modules pm WHERE pm.plan_id=p.id),'[]') AS modules,
						(SELECT count(*) FROM orbithr.tenants t WHERE t.plan_id=p.id) AS organizations FROM orbithr.plans p WHERE (search_text='' OR p.name ILIKE '%'||search_text||'%' OR p.key ILIKE '%'||search_text||'%') AND (coalesce(a->>'status','')='' OR p.active=(a->>'status'='active')))
					SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(x) FROM (SELECT * FROM filtered ORDER BY key,id LIMIT page_size OFFSET (page_number-1)*page_size) x),'[]'),'total',(SELECT count(*) FROM filtered),'modules',(SELECT coalesce(jsonb_agg(m ORDER BY m.key),'[]') FROM orbithr.modules m)) INTO result;
				ELSIF op='plan_save' THEN
					IF target IS NULL THEN INSERT INTO orbithr.plans(key,name,active,monthly_price_paise) VALUES(a->>'key',a->>'name',(a->>'active')::boolean,(a->>'monthlyPricePaise')::bigint) RETURNING id INTO target;
					ELSE
						SELECT * INTO plan_record FROM orbithr.plans WHERE id=target FOR UPDATE;
						IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0404',MESSAGE='Plan not found.'; END IF;
						IF plan_record.entitlement_version<>(a->>'version')::integer THEN RAISE EXCEPTION USING ERRCODE='P0409',MESSAGE='This plan changed. Reload before saving.'; END IF;
						UPDATE orbithr.plans SET name=a->>'name',active=(a->>'active')::boolean,monthly_price_paise=(a->>'monthlyPricePaise')::bigint,entitlement_version=entitlement_version+1 WHERE id=target;
					END IF;
					DELETE FROM orbithr.plan_modules WHERE plan_id=target;
					FOR module_key IN SELECT jsonb_array_elements_text(a->'modules') LOOP INSERT INTO orbithr.plan_modules(plan_id,module_key) VALUES(target,module_key); END LOOP;
					result:=jsonb_build_object('id',target);
				ELSIF op='plan_module' THEN
					SELECT * INTO plan_record FROM orbithr.plans WHERE id=target FOR UPDATE;
					IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0404',MESSAGE='Plan not found.'; END IF;
					IF plan_record.entitlement_version<>(a->>'version')::integer THEN RAISE EXCEPTION USING ERRCODE='P0409',MESSAGE='This plan changed. Reload before updating modules.'; END IF;
					IF (a->>'enabled')::boolean THEN INSERT INTO orbithr.plan_modules(plan_id,module_key) VALUES(target,a->>'module') ON CONFLICT DO NOTHING;
					ELSE DELETE FROM orbithr.plan_modules WHERE plan_id=target AND module_key=a->>'module'; END IF;
					UPDATE orbithr.plans SET entitlement_version=entitlement_version+1 WHERE id=target;
					result:=jsonb_build_object('id',target);
				ELSIF op='audit' THEN
					WITH filtered AS (SELECT l.id,l.action,l.target_type,l.target_id,l.metadata,l.created_at,u.name AS actor_name,u.email AS actor_email FROM orbithr.audit_log l JOIN orbithr.users u ON u.id=l.actor_id WHERE l.tenant_id IS NULL
						AND (search_text='' OR l.action ILIKE '%'||search_text||'%' OR u.name ILIKE '%'||search_text||'%') AND (coalesce(a->>'action','')='' OR l.action=a->>'action')
						AND (coalesce(a->>'actorId','')='' OR l.actor_id=(a->>'actorId')::uuid) AND (coalesce(a->>'from','')='' OR l.created_at>=(a->>'from')::timestamptz) AND (coalesce(a->>'to','')='' OR l.created_at<=(a->>'to')::timestamptz))
					SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(x) FROM (SELECT * FROM filtered ORDER BY created_at DESC,id LIMIT page_size OFFSET (page_number-1)*page_size) x),'[]'),'total',(SELECT count(*) FROM filtered)) INTO result;
				ELSIF op='settings' THEN result:=policy;
				ELSIF op='settings_save' THEN
					INSERT INTO orbithr.system_settings(key,value,created_by) VALUES('minimum_password_length',a->'minimumPasswordLength',actor),('session_timeout_minutes',a->'sessionTimeoutMinutes',actor),('maintenance_mode',a->'maintenanceMode',actor)
					ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,created_by=EXCLUDED.created_by;
					result:=orbithr.auth_policy();
				END IF;
				INSERT INTO orbithr.audit_log(actor_id,action,target_type,target_id,metadata,created_by) VALUES(actor,'platform.'||op,'platform',target,
					jsonb_build_object('page',page_number,'pageSize',page_size,'status',a->>'status','module',a->>'module','settings',CASE WHEN op='settings_save' THEN result ELSE NULL END),actor);
				IF op IN ('organizations','users','plans','audit') THEN result:=result||jsonb_build_object('page',page_number,'pageSize',page_size); END IF;
				RETURN result;
			EXCEPTION WHEN SQLSTATE 'P0400' THEN RETURN jsonb_build_object('error',jsonb_build_object('status',400,'message',SQLERRM));
				WHEN SQLSTATE 'P0403' THEN RETURN jsonb_build_object('error',jsonb_build_object('status',403,'message',SQLERRM));
				WHEN SQLSTATE 'P0404' THEN RETURN jsonb_build_object('error',jsonb_build_object('status',404,'message',SQLERRM));
				WHEN SQLSTATE 'P0409' THEN RETURN jsonb_build_object('error',jsonb_build_object('status',409,'message',SQLERRM));
				WHEN unique_violation THEN RETURN '{"error":{"status":409,"message":"This organization slug, email or plan key already exists."}}'::jsonb;
				WHEN foreign_key_violation THEN RETURN '{"error":{"status":400,"message":"The selected organization, plan, role or module is unavailable."}}'::jsonb;
			END $$;
			REVOKE ALL ON FUNCTION orbithr.platform_command(text,uuid,uuid,jsonb) FROM PUBLIC;
			GRANT EXECUTE ON FUNCTION orbithr.platform_command(text,uuid,uuid,jsonb) TO ${app};
		`, { transaction });
	});
};

export const down = async ({ context }: { context: MigrationContext }) => {
	await context._sequelize.transaction(async transaction => {
		await context._sequelize.query(`DROP FUNCTION orbithr.platform_command(text,uuid,uuid,jsonb); DROP FUNCTION orbithr.auth_policy();
			ALTER TABLE orbithr.auth_sessions DROP COLUMN last_activity_at;
			ALTER TABLE orbithr.plans DROP COLUMN monthly_price_paise,DROP COLUMN entitlement_version;
			ALTER TABLE orbithr.tenants DROP COLUMN city,DROP COLUMN provision_key,DROP COLUMN provision_fingerprint;`, { transaction });
	});
};
