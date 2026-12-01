// src/cli/migrate.ts
import { loadEnvironment } from "../config/load-env";
import { validateMigrationEnvironment } from "../config/environment";

loadEnvironment();
validateMigrationEnvironment();

const command = process.argv[2];

const run = async () => {
	let close: (() => Promise<void>) | undefined;
	try {
		if (["down", "reset"].includes(command) && process.env.ALLOW_DESTRUCTIVE_MIGRATIONS !== "true") {
			throw new Error("Rollback can delete data. Set ALLOW_DESTRUCTIVE_MIGRATIONS=true only after choosing and backing up the intended database.");
		}
		const { migrator } = await import("../config/migrator");
		const { closeMigrationDatabase } = await import("../config/migration-db");
		close = closeMigrationDatabase;
		switch (command) {
			case "up":
				await migrator.up();
				console.log("✅ Migrations executed");
				break;

			case "down":
				await migrator.down();
				console.log("⏪ Rolled back last migration");
				break;

			case "status": {
				const [executed, pending] = await Promise.all([
					migrator.executed(),
					migrator.pending(),
				]);

				console.log("\n📦 Migration Status\n");

				console.log("✅ Applied:");
				if (!executed.length) console.log("  (none)");
				executed.forEach(m => console.log(`  ✔ ${m.name}`));

				console.log("\n⏳ Pending:");
				if (!pending.length) console.log("  (none)");
				pending.forEach(m => console.log(`  ⏺ ${m.name}`));

				break;
			}

			case "reset":
				await migrator.down({ to: 0 });
				console.log("💥 All migrations reverted");
				break;

			default:
				console.log(`
Usage:
  migrate up        Apply all migrations
  migrate down      Revert last migration
  migrate status    Show migration status
  migrate reset     Revert all migrations
        `);
				process.exitCode = 1;
		}
	} catch (error) {
		console.error("❌ Migration error:", error);
		process.exitCode = 1;
	} finally {
		await close?.();
	}
};

run();
