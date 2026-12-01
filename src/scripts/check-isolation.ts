import { loadEnvironment } from "../config/load-env";
import { validateMigrationEnvironment } from "../config/environment";

loadEnvironment();
validateMigrationEnvironment();

const run = async () => {
	const { closeMigrationDatabase } = await import("../config/migration-db");
	try {
		const { IsolationInspector } = await import("../services/database/isolation-inspector");
		const problems = await new IsolationInspector().inspect();
		if (problems.length) {
			for (const problem of problems) console.error(problem);
			process.exitCode = 1;
		} else console.log("OrbitHR schema isolation guard passed.");
	} catch {
		console.error("Schema inspection failed. Ensure roles/schema are installed and the migration connection is available.");
		process.exitCode = 1;
	} finally { await closeMigrationDatabase(); }
};
void run();
