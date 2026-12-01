import assert from "node:assert/strict";
import { test } from "node:test";

test(
	"migrations are repeatable and configured dependencies drive readiness",
	{
		skip: process.env.ORBIT_TEST_INTEGRATION !== "true",
		timeout: 30000,
	},
	async () => {
		const { loadEnvironment } = await import("../config/load-env");
		const { validateEnvironment } = await import("../config/environment");
		loadEnvironment();
		validateEnvironment();
		const { migrator, sequelize } = await import("../config");
		const { General } = await import("../services/general");
		try {
			assert.ok(process.env.REDIS_URL, "Integration checks require configured Redis");
			await migrator.up();
			assert.deepEqual(await migrator.up(), []);
			const executed = await migrator.executed();
			assert.ok(executed.some(migration => migration.name === "0001-create-user.ts"));
			await sequelize.query("SELECT id, name, email FROM users LIMIT 0");
			await new General().checkReadiness();
			// Readiness must reject an unreachable configured Redis before any API request initializes a store.
			const redisUrl = process.env.REDIS_URL;
			process.env.REDIS_URL = "redis://127.0.0.1:1";
			try {
				await assert.rejects(new General().checkReadiness(), { statusCode: 503 });
			} finally {
				process.env.REDIS_URL = redisUrl;
			}
		} finally {
			await sequelize.close();
		}
	},
);
