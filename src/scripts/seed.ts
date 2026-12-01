import { loadEnvironment } from "../config/load-env";
import { validateMigrationEnvironment } from "../config/environment";

loadEnvironment();
validateMigrationEnvironment();

const run = async () => {
	const { closeMigrationDatabase } = await import("../config/migration-db");
	try {
		const { DatabaseSeed } = await import("../services/database/seed");
		await new DatabaseSeed().run(process.argv.includes("--demo"));
		console.log("OrbitHR seed completed. No passwords, active logins, invitations or emails were created.");
	} catch {
		console.error("Seed failed. Apply migrations with the owner connection first and review seed/domain conflicts.");
		process.exitCode = 1;
	} finally { await closeMigrationDatabase(); }
};
void run();
