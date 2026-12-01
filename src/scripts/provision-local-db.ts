import { loadEnvironment } from "../config/load-env";
import { validateMigrationEnvironment } from "../config/environment";

loadEnvironment();
validateMigrationEnvironment();

const run = async () => {
	try {
		const { DatabaseProvisioner } = await import("../services/database");
		await new DatabaseProvisioner().provisionLocalRoles();
		console.log("Local runtime and migration roles provisioned. Existing passwords and database records were not reset.");
	} catch {
		console.error("Local role provisioning failed. Review DB_BOOTSTRAP_*, MIGRATION_DB_* and DB_* credentials, distinct role names and existing role privileges. No credentials are logged.");
		process.exitCode = 1;
	}
};
void run();
