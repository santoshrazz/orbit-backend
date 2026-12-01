import type { MigrationContext } from "../database/migration-context";
import { quoteRole } from "../database/connection";
import { getOrThrow } from "../utils/helper";

export const up = async ({ context }: { context: MigrationContext }) => {
	const app = quoteRole(getOrThrow("DB_USERNAME"));
	await context._sequelize.transaction(async transaction => {
		await context._sequelize.query(`
			CREATE SCHEMA orbithr;
			REVOKE ALL ON SCHEMA orbithr FROM PUBLIC;
			GRANT USAGE ON SCHEMA orbithr TO ${app};
			ALTER DEFAULT PRIVILEGES IN SCHEMA orbithr REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

			CREATE FUNCTION orbithr.touch_updated_at() RETURNS trigger
			LANGUAGE plpgsql SET search_path = pg_catalog AS $$
			BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;
			REVOKE ALL ON FUNCTION orbithr.touch_updated_at() FROM PUBLIC;

			CREATE TABLE orbithr.modules (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
				key text NOT NULL UNIQUE CHECK (key ~ '^[a-z][a-z_]*$'),
				label text NOT NULL, mvp boolean NOT NULL DEFAULT false,
				created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
			);
			CREATE TABLE orbithr.plans (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(), key text NOT NULL UNIQUE,
				name text NOT NULL, active boolean NOT NULL DEFAULT true,
				created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
			);
			CREATE TABLE orbithr.plan_modules (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
				plan_id uuid NOT NULL REFERENCES orbithr.plans(id),
				module_key text NOT NULL REFERENCES orbithr.modules(key),
				created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
				UNIQUE(plan_id, module_key)
			);
			CREATE TABLE orbithr.users (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
				email text NOT NULL CHECK (email = lower(btrim(email))),
				name text NOT NULL, password_hash text,
				status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'disabled')),
				is_system boolean NOT NULL DEFAULT false,
				created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
				created_by uuid REFERENCES orbithr.users(id)
			);
			CREATE UNIQUE INDEX users_email_unique ON orbithr.users(lower(email));
			CREATE TABLE orbithr.platform_user_roles (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
				user_id uuid NOT NULL REFERENCES orbithr.users(id),
				role_key text NOT NULL CHECK (role_key = 'super_admin'),
				created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
				created_by uuid REFERENCES orbithr.users(id), UNIQUE(user_id, role_key)
			);
			CREATE TABLE orbithr.tenants (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
				slug text NOT NULL UNIQUE CHECK (
					slug ~ '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$'
					AND slug NOT IN ('app','admin','api','www','auth','mail','support')
				),
				name text NOT NULL, plan_id uuid NOT NULL REFERENCES orbithr.plans(id),
				status text NOT NULL DEFAULT 'trial' CHECK (status IN ('trial','active','suspended')),
				trial_ends_at timestamptz, timezone text NOT NULL DEFAULT 'Asia/Kolkata',
				currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
				created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
				created_by uuid REFERENCES orbithr.users(id)
			);
			CREATE TABLE orbithr.system_settings (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(), key text NOT NULL UNIQUE, value jsonb NOT NULL,
				created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
				created_by uuid REFERENCES orbithr.users(id)
			);

			CREATE FUNCTION orbithr.current_actor_id() RETURNS uuid
			LANGUAGE sql STABLE SET search_path = pg_catalog
			AS $$ SELECT nullif(current_setting('orbithr.actor_id', true), '')::uuid $$;
			CREATE FUNCTION orbithr.current_tenant_id() RETURNS uuid
			LANGUAGE sql STABLE SET search_path = pg_catalog
			AS $$ SELECT nullif(current_setting('orbithr.tenant_id', true), '')::uuid $$;
			REVOKE ALL ON FUNCTION orbithr.current_actor_id(), orbithr.current_tenant_id() FROM PUBLIC;
			GRANT EXECUTE ON FUNCTION orbithr.current_actor_id(), orbithr.current_tenant_id() TO ${app};
			GRANT SELECT ON orbithr.modules, orbithr.plans, orbithr.plan_modules TO ${app};
			REVOKE CREATE ON SCHEMA orbithr FROM ${app};
		`, { transaction });
		// Even table owners use an explicit policy; runtime roles never own these tables.
		const owner = quoteRole(getOrThrow("MIGRATION_DB_USERNAME"));
		for (const table of ["users", "platform_user_roles", "tenants", "system_settings"]) {
			await context._sequelize.query(`
				ALTER TABLE orbithr.${table} ENABLE ROW LEVEL SECURITY;
				ALTER TABLE orbithr.${table} FORCE ROW LEVEL SECURITY;
				CREATE POLICY migration_owner ON orbithr.${table} TO ${owner} USING (true) WITH CHECK (true);
			`, { transaction });
		}
		await context._sequelize.query(`
			CREATE POLICY self_read ON orbithr.users FOR SELECT TO ${app} USING (id = orbithr.current_actor_id());
			CREATE POLICY self_read ON orbithr.platform_user_roles FOR SELECT TO ${app} USING (user_id = orbithr.current_actor_id());
			GRANT SELECT (id, email, name, status, is_system, created_at, updated_at) ON orbithr.users TO ${app};
			GRANT SELECT ON orbithr.platform_user_roles TO ${app};
		`, { transaction });
		for (const table of ["modules", "plans", "plan_modules", "users", "platform_user_roles", "tenants", "system_settings"]) {
			await context._sequelize.query(`CREATE TRIGGER touch_updated_at BEFORE UPDATE ON orbithr.${table} FOR EACH ROW EXECUTE FUNCTION orbithr.touch_updated_at()`, { transaction });
		}
	});
};

export const down = async ({ context }: { context: MigrationContext }) => {
	// 0003 must be rolled back first. Do not drop the starter public.users table or other schemas.
	await context._sequelize.transaction(async transaction => {
		for (const table of ["system_settings", "tenants", "platform_user_roles", "users", "plan_modules", "plans", "modules"]) {
			await context._sequelize.query(`DROP TABLE orbithr.${table}`, { transaction });
		}
		await context._sequelize.query(`
			DROP FUNCTION orbithr.current_actor_id();
			DROP FUNCTION orbithr.current_tenant_id();
			DROP FUNCTION orbithr.touch_updated_at();
			DROP SCHEMA orbithr;
		`, { transaction });
	});
};
