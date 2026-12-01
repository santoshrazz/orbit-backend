import type { MigrationContext } from "../database/migration-context";
import { quoteRole } from "../database/connection";
import { getOrThrow } from "../utils/helper";

const tenantTables = ["tenant_memberships", "tenant_modules", "roles", "role_permissions", "user_roles", "departments", "locations", "employees", "tenant_settings"];

export const up = async ({ context }: { context: MigrationContext }) => {
	const app = quoteRole(getOrThrow("DB_USERNAME"));
	const owner = quoteRole(getOrThrow("MIGRATION_DB_USERNAME"));
	await context._sequelize.transaction(async transaction => {
		await context._sequelize.query(`
			CREATE TABLE orbithr.tenant_memberships (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES orbithr.tenants(id),
				user_id uuid NOT NULL REFERENCES orbithr.users(id),
				status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','active','disabled')),
				created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
				created_by uuid REFERENCES orbithr.users(id), UNIQUE(tenant_id, user_id), UNIQUE(tenant_id, id)
			);
			CREATE TABLE orbithr.tenant_modules (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES orbithr.tenants(id),
				module_key text NOT NULL REFERENCES orbithr.modules(key), enabled boolean NOT NULL DEFAULT false,
				created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
				created_by uuid REFERENCES orbithr.users(id), UNIQUE(tenant_id, module_key), UNIQUE(tenant_id, id)
			);
			CREATE TABLE orbithr.roles (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES orbithr.tenants(id),
				key text NOT NULL, name text NOT NULL, is_system boolean NOT NULL DEFAULT false,
				created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
				created_by uuid REFERENCES orbithr.users(id), UNIQUE(tenant_id, key), UNIQUE(tenant_id, id)
			);
			CREATE TABLE orbithr.role_permissions (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES orbithr.tenants(id),
				role_id uuid NOT NULL, permission_key text NOT NULL CHECK (permission_key ~ '^[a-z_]+[.][a-z_]+$'),
				created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
				created_by uuid REFERENCES orbithr.users(id), UNIQUE(tenant_id, role_id, permission_key),
				FOREIGN KEY(tenant_id, role_id) REFERENCES orbithr.roles(tenant_id, id)
			);
			CREATE TABLE orbithr.user_roles (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES orbithr.tenants(id),
				user_id uuid NOT NULL, role_id uuid NOT NULL,
				created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
				created_by uuid REFERENCES orbithr.users(id), UNIQUE(tenant_id, user_id, role_id),
				FOREIGN KEY(tenant_id, user_id) REFERENCES orbithr.tenant_memberships(tenant_id, user_id),
				FOREIGN KEY(tenant_id, role_id) REFERENCES orbithr.roles(tenant_id, id)
			);
			CREATE TABLE orbithr.departments (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES orbithr.tenants(id),
				name text NOT NULL, archived_at timestamptz,
				created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
				created_by uuid REFERENCES orbithr.users(id), UNIQUE(tenant_id, id)
			);
			CREATE UNIQUE INDEX departments_tenant_name ON orbithr.departments(tenant_id, lower(name));
			CREATE TABLE orbithr.locations (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES orbithr.tenants(id),
				name text NOT NULL, type text NOT NULL DEFAULT 'office', archived_at timestamptz,
				created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
				created_by uuid REFERENCES orbithr.users(id), UNIQUE(tenant_id, id)
			);
			CREATE UNIQUE INDEX locations_tenant_name ON orbithr.locations(tenant_id, lower(name));
			CREATE TABLE orbithr.employees (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES orbithr.tenants(id),
				employee_code text NOT NULL, first_name text NOT NULL, last_name text NOT NULL,
				work_email text NOT NULL CHECK (work_email = lower(btrim(work_email))),
				user_id uuid, department_id uuid, location_id uuid, designation text,
				joining_date date NOT NULL, status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','on_leave','inactive')),
				annual_ctc_paise bigint NOT NULL DEFAULT 0 CHECK(annual_ctc_paise >= 0), deleted_at timestamptz,
				created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
				created_by uuid REFERENCES orbithr.users(id), UNIQUE(tenant_id, id), UNIQUE(tenant_id, employee_code),
				FOREIGN KEY(tenant_id, user_id) REFERENCES orbithr.tenant_memberships(tenant_id, user_id),
				FOREIGN KEY(tenant_id, department_id) REFERENCES orbithr.departments(tenant_id, id),
				FOREIGN KEY(tenant_id, location_id) REFERENCES orbithr.locations(tenant_id, id)
			);
			CREATE UNIQUE INDEX employees_tenant_email ON orbithr.employees(tenant_id, lower(work_email)) WHERE deleted_at IS NULL;
			CREATE UNIQUE INDEX employees_tenant_user ON orbithr.employees(tenant_id, user_id) WHERE user_id IS NOT NULL AND deleted_at IS NULL;
			CREATE TABLE orbithr.tenant_settings (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES orbithr.tenants(id),
				key text NOT NULL, value jsonb NOT NULL,
				created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
				created_by uuid REFERENCES orbithr.users(id), UNIQUE(tenant_id, key)
			);
			CREATE TABLE orbithr.audit_log (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid REFERENCES orbithr.tenants(id),
				actor_id uuid NOT NULL REFERENCES orbithr.users(id), action text NOT NULL,
				target_type text NOT NULL, target_id uuid, metadata jsonb NOT NULL DEFAULT '{}',
				created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
				created_by uuid NOT NULL REFERENCES orbithr.users(id)
			);
			CREATE INDEX audit_log_tenant_time ON orbithr.audit_log(tenant_id, created_at DESC);
		`, { transaction });

		for (const table of [...tenantTables, "audit_log"]) {
			await context._sequelize.query(`
				ALTER TABLE orbithr.${table} ENABLE ROW LEVEL SECURITY;
				ALTER TABLE orbithr.${table} FORCE ROW LEVEL SECURITY;
				CREATE POLICY migration_owner ON orbithr.${table} TO ${owner} USING (true) WITH CHECK (true);
				CREATE INDEX ${table}_tenant_lookup ON orbithr.${table}(tenant_id);
				CREATE TRIGGER touch_updated_at BEFORE UPDATE ON orbithr.${table} FOR EACH ROW EXECUTE FUNCTION orbithr.touch_updated_at();
			`, { transaction });
		}

		// Owner-only policy makes these narrowly scoped functions work with FORCE RLS.
		await context._sequelize.query(`
			CREATE FUNCTION orbithr.has_active_membership(actor uuid, tenant uuid) RETURNS boolean
			LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
				SELECT EXISTS (
					SELECT 1 FROM orbithr.tenant_memberships m
					JOIN orbithr.users u ON u.id = m.user_id
					JOIN orbithr.tenants t ON t.id = m.tenant_id
					WHERE m.user_id = actor AND m.tenant_id = tenant AND m.status = 'active'
					AND u.status = 'active' AND NOT u.is_system AND t.status IN ('trial','active')
					AND (t.status <> 'trial' OR t.trial_ends_at IS NULL OR t.trial_ends_at > now())
				)
			$$;
			CREATE FUNCTION orbithr.resolve_tenant_for_actor(actor uuid, requested_slug text)
			RETURNS TABLE(id uuid, slug text, name text)
			LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
				SELECT t.id, t.slug, t.name FROM orbithr.tenants t
				WHERE t.slug = requested_slug AND orbithr.has_active_membership(actor, t.id)
			$$;
			REVOKE ALL ON FUNCTION orbithr.has_active_membership(uuid, uuid), orbithr.resolve_tenant_for_actor(uuid, text) FROM PUBLIC;
			GRANT EXECUTE ON FUNCTION orbithr.has_active_membership(uuid, uuid), orbithr.resolve_tenant_for_actor(uuid, text) TO ${app};
			CREATE POLICY tenant_read ON orbithr.tenants FOR SELECT TO ${app}
				USING (id = orbithr.current_tenant_id() AND orbithr.has_active_membership(orbithr.current_actor_id(), id));
			GRANT SELECT ON orbithr.tenants TO ${app};
		`, { transaction });

		for (const table of tenantTables) {
			await context._sequelize.query(`
				CREATE POLICY tenant_access ON orbithr.${table} TO ${app}
				USING (tenant_id = orbithr.current_tenant_id() AND orbithr.has_active_membership(orbithr.current_actor_id(), tenant_id))
				WITH CHECK (tenant_id = orbithr.current_tenant_id() AND orbithr.has_active_membership(orbithr.current_actor_id(), tenant_id));
				GRANT SELECT ON orbithr.${table} TO ${app};
			`, { transaction });
		}
		// Business endpoints grant only their needed write privileges in later migrations.
		await context._sequelize.query(`
			GRANT INSERT, UPDATE ON orbithr.departments, orbithr.locations, orbithr.employees, orbithr.tenant_settings TO ${app};
			CREATE POLICY tenant_read ON orbithr.audit_log FOR SELECT TO ${app}
				USING (tenant_id = orbithr.current_tenant_id() AND orbithr.has_active_membership(orbithr.current_actor_id(), tenant_id));
			CREATE POLICY tenant_append ON orbithr.audit_log FOR INSERT TO ${app}
				WITH CHECK (tenant_id = orbithr.current_tenant_id() AND actor_id = orbithr.current_actor_id()
					AND created_by = orbithr.current_actor_id() AND orbithr.has_active_membership(orbithr.current_actor_id(), tenant_id));
			GRANT SELECT, INSERT ON orbithr.audit_log TO ${app};
		`, { transaction });
	});
};

export const down = async ({ context }: { context: MigrationContext }) => {
	const app = quoteRole(getOrThrow("DB_USERNAME"));
	await context._sequelize.transaction(async transaction => {
		await context._sequelize.query(`DROP POLICY tenant_read ON orbithr.tenants; REVOKE SELECT ON orbithr.tenants FROM ${app}`, { transaction });
		for (const table of ["audit_log", "tenant_settings", "employees", "locations", "departments", "user_roles", "role_permissions", "roles", "tenant_modules", "tenant_memberships"]) {
			await context._sequelize.query(`DROP TABLE orbithr.${table}`, { transaction });
		}
		await context._sequelize.query(`
			DROP FUNCTION orbithr.resolve_tenant_for_actor(uuid, text);
			DROP FUNCTION orbithr.has_active_membership(uuid, uuid);
		`, { transaction });
	});
};
