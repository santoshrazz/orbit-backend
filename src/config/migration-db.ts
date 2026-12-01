import type { Sequelize } from "sequelize";
import { createDatabaseConnection } from "../database/connection";
import { getOrThrow } from "../utils/helper";

let migrationDatabase: Sequelize | undefined;

export const getMigrationDatabase = (): Sequelize => {
	const username = getOrThrow("MIGRATION_DB_USERNAME");
	if (username === process.env.DB_USERNAME) throw new Error("Migration and runtime database roles must be different.");
	migrationDatabase ??= createDatabaseConnection(username, getOrThrow("MIGRATION_DB_PASSWORD"), 1);
	return migrationDatabase;
};

export const closeMigrationDatabase = async (): Promise<void> => {
	await migrationDatabase?.close();
	migrationDatabase = undefined;
};
