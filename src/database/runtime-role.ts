import { QueryTypes } from "sequelize";
import { sequelize } from "../config/db";

/** Fail closed when deployed with an owner/superuser connection instead of the application role. */
export const assertRestrictedRuntimeRole = async (): Promise<void> => {
	const [role] = await sequelize.query<{ unsafe: boolean }>(`
		SELECT r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb
			OR has_schema_privilege(current_user, 'public', 'CREATE')
			OR has_schema_privilege(current_user, 'orbithr', 'CREATE')
			OR EXISTS (
				SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
				WHERE n.nspname = 'orbithr' AND c.relkind IN ('r', 'p')
				AND pg_has_role(current_user, c.relowner, 'MEMBER')
			) AS unsafe
		FROM pg_roles r WHERE r.rolname = current_user
	`, { type: QueryTypes.SELECT });
	if (!role || role.unsafe) throw new Error("Unsafe database runtime role. Provision a non-owner role without superuser, schema CREATE, or BYPASSRLS privileges.");
	await sequelize.query("SELECT id FROM orbithr.modules LIMIT 0", { type: QueryTypes.SELECT });
};
