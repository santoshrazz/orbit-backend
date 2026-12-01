import { QueryTypes } from "sequelize";
import { createDatabaseConnection, quoteRole } from "../../database/connection";
import { getOrThrow } from "../../utils/helper";

/** Explicit local-only provisioning; never executes in the API process. Existing passwords are not rotated. */
export class DatabaseProvisioner {
	async provisionLocalRoles(): Promise<void> {
		if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1"].includes(getOrThrow("DB_HOST"))) {
			throw new Error("Automatic role provisioning is restricted to a local development database.");
		}
		const bootstrap = getOrThrow("DB_BOOTSTRAP_USERNAME");
		const owner = getOrThrow("MIGRATION_DB_USERNAME");
		const app = getOrThrow("DB_USERNAME");
		if (new Set([bootstrap, owner, app]).size !== 3) throw new Error("Bootstrap, migration and runtime roles must be distinct.");
		const ownerSql = quoteRole(owner);
		const appSql = quoteRole(app);
		const dbSql = `"${getOrThrow("DB_NAME").replace(/"/g, '""')}"`;
		const database = createDatabaseConnection(bootstrap, getOrThrow("DB_BOOTSTRAP_PASSWORD"), 1);
		try {
			await database.transaction(async transaction => {
				await database.query("SELECT pg_advisory_xact_lock(hashtext('orbithr_local_roles'))", { transaction });
				for (const [username, password] of [[owner, getOrThrow("MIGRATION_DB_PASSWORD")], [app, getOrThrow("DB_PASSWORD")]]) {
					const existing = await database.query<{ rolsuper: boolean; rolbypassrls: boolean; rolcreaterole: boolean; rolcreatedb: boolean }>(
						"SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = $name",
						{ bind: { name: username }, type: QueryTypes.SELECT, transaction },
					);
					if (existing.length) {
						if (Object.values(existing[0]).some(Boolean)) throw new Error("An existing application/migration role is privileged. Choose new restricted role names; existing roles were not changed.");
					} else {
						await database.query(`CREATE ROLE ${quoteRole(username)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD ${database.escape(password)}`, { transaction });
					}
				}
				await database.query(`
					REVOKE CREATE, TEMPORARY ON DATABASE ${dbSql} FROM PUBLIC;
					REVOKE CREATE ON SCHEMA public FROM PUBLIC;
					GRANT CONNECT, CREATE ON DATABASE ${dbSql} TO ${ownerSql};
					GRANT USAGE, CREATE ON SCHEMA public TO ${ownerSql};
					REVOKE ALL ON DATABASE ${dbSql} FROM ${appSql};
					GRANT CONNECT ON DATABASE ${dbSql} TO ${appSql};
					REVOKE CREATE ON SCHEMA public FROM ${appSql};
				`, { transaction });
				const [metadata] = await database.query<{ present: boolean }>(`SELECT to_regclass('public."SequelizeMeta"') IS NOT NULL AS present`, { type: QueryTypes.SELECT, transaction });
				if (metadata?.present) {
					await database.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON public."SequelizeMeta" TO ${ownerSql}`, { transaction });
				}
				const [membership] = await database.query<{ member: boolean }>(
					"SELECT pg_has_role($app, $owner, 'MEMBER') AS member",
					{ bind: { app, owner }, type: QueryTypes.SELECT, transaction },
				);
				if (membership?.member) throw new Error("Runtime role must not be a member of the migration role. Existing memberships were not changed.");
			});
		} finally { await database.close(); }
	}
}
