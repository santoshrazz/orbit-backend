import { sequelize } from "../config/db";
import { assertRedisReachable } from "../middleware/rateLimiter";
import { assertRestrictedRuntimeRole } from "../database/runtime-role";
import { logger } from "../utils/logger";

// Migrations are a separate command and deployment step, never an API startup privilege.
async function initializeEnvironment() {
	await sequelize.authenticate();
	await assertRestrictedRuntimeRole();
	await assertRedisReachable();
	logger.info("Runtime database role, schema and configured dependencies are ready.");
}

export { initializeEnvironment };
