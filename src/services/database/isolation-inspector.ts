import { QueryTypes } from "sequelize";
import { getMigrationDatabase } from "../../config/migration-db";
import { publicCatalogTables, scopedPlatformTables, mixedScopeTables, requiredTables } from "../../database/schema-catalog";
import { getOrThrow } from "../../utils/helper";

/** Operational schema guard for owner/CI use. It does not substitute for cross-tenant acceptance. */
export class IsolationInspector {
	async inspect(): Promise<string[]> {
		const database = getMigrationDatabase();
		const tables = await database.query<{ name: string; rls: boolean; forced: boolean }>(`
			SELECT c.relname AS name, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced
			FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
			WHERE n.nspname = 'orbithr' AND c.relkind IN ('r','p')
		`, { type: QueryTypes.SELECT });
		const columns = await database.query<{ table_name: string; column_name: string; is_nullable: string; data_type: string }>(
			"SELECT table_name, column_name, is_nullable, data_type FROM information_schema.columns WHERE table_schema = 'orbithr'",
			{ type: QueryTypes.SELECT },
		);
		const policies = await database.query<{ tablename: string; policyname: string; qual: string | null; with_check: string | null }>(
			"SELECT tablename, policyname, qual, with_check FROM pg_policies WHERE schemaname = 'orbithr'", { type: QueryTypes.SELECT },
		);
		const problems: string[] = [];
		if (!tables.length) problems.push("OrbitHR schema is not installed.");
		for (const name of requiredTables) if (!tables.some(table => table.name === name)) problems.push(`Missing required table: ${name}.`);
		for (const table of tables) {
			if (publicCatalogTables.has(table.name)) continue;
			if (!table.rls || !table.forced) problems.push(`${table.name}: ENABLE and FORCE RLS are required.`);
			if (scopedPlatformTables.has(table.name)) continue;
			const tableColumns = columns.filter(column => column.table_name === table.name);
			const tenant = tableColumns.find(column => column.column_name === "tenant_id");
			if (!tenant || tenant.data_type !== "uuid" || (!mixedScopeTables.has(table.name) && tenant.is_nullable !== "NO")) {
				problems.push(`${table.name}: a non-null UUID tenant_id is required (audit is explicitly mixed-scope).`);
			}
			for (const name of ["created_at", "updated_at", "created_by"]) {
				if (!tableColumns.some(column => column.column_name === name)) problems.push(`${table.name}: missing ${name}.`);
			}
			const tenantPolicy = policies.some(policy => policy.tablename === table.name &&
				(policy.qual || "").includes("current_tenant_id") && (policy.qual || "").includes("has_active_membership"));
			const writePolicy = policies.some(policy => policy.tablename === table.name &&
				(policy.with_check || "").includes("current_tenant_id") && (policy.with_check || "").includes("has_active_membership"));
			if (!tenantPolicy || !writePolicy) problems.push(`${table.name}: tenant membership read/write policies are required.`);
		}
		const [role] = await database.query<{ unsafe: boolean }>(`
			SELECT r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb
				OR has_schema_privilege(r.rolname, 'public', 'CREATE')
				OR has_schema_privilege(r.rolname, 'orbithr', 'CREATE')
				OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
					WHERE n.nspname = 'orbithr' AND pg_has_role(r.rolname, c.relowner, 'MEMBER')) AS unsafe
			FROM pg_roles r WHERE r.rolname = $app
		`, { bind: { app: getOrThrow("DB_USERNAME") }, type: QueryTypes.SELECT });
		if (!role || role.unsafe) problems.push("Runtime role is privileged or owns/inherits OrbitHR tables.");
		return problems;
	}
}
