import { Sequelize } from "sequelize";
import { getOrThrow } from "../utils/helper";

export const createDatabaseConnection = (username: string, password: string, poolMax = 5) =>
	new Sequelize(getOrThrow("DB_NAME"), username, password, {
		host: getOrThrow("DB_HOST"),
		port: Number(process.env.DB_PORT || 5432),
		dialect: "postgres",
		logging: false,
		pool: { max: poolMax, min: 0, acquire: 30000, idle: 10000 },
		dialectOptions: process.env.NODE_ENV === "production" && process.env.DB_SSL !== "false"
			? { ssl: {
				require: true,
				rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== "false",
				...(process.env.DB_SSL_CA && { ca: process.env.DB_SSL_CA.split("\\n").join("\n") }),
			} }
			: {},
	});

export const quoteRole = (name: string): string => {
	if (!/^[a-z_][a-z0-9_]{0,62}$/.test(name)) throw new Error("Database role names must use lowercase PostgreSQL identifiers (maximum 63 characters).");
	return `"${name}"`;
};
