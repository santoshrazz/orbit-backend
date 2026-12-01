import { createDatabaseConnection } from "../database/connection";
import { getOrThrow } from "../utils/helper";

// Runtime only: never fall back to migration or bootstrap credentials.
const sequelize = createDatabaseConnection(getOrThrow("DB_USERNAME"), getOrThrow("DB_PASSWORD"));

export { sequelize };
