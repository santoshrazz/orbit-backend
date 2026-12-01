import type { QueryInterface, Sequelize } from "sequelize";

export type MigrationContext = {
	_sequelize: Sequelize;
	_queryInterface: QueryInterface;
};
