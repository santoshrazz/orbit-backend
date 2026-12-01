import Joi from "joi";

const databaseFields = {
	DB_HOST: Joi.string().trim().required(),
	DB_PORT: Joi.number().integer().min(1).max(65535).default(5432),
	DB_NAME: Joi.string().trim().required(),
	DB_USERNAME: Joi.string().trim().required(),
	DB_PASSWORD: Joi.string().required(),
	DB_SSL: Joi.string().valid("true", "false"),
	DB_SSL_REJECT_UNAUTHORIZED: Joi.string().valid("true", "false"),
};

const schema = Joi.object({
	...databaseFields,
	NODE_ENV: Joi.string().valid("development", "test", "production").default("development"),
	PORT: Joi.number().integer().min(1).max(65535).default(3000),
	LOG_LEVEL: Joi.string()
		.valid("fatal", "error", "warn", "info", "debug", "trace", "silent")
		.default("info"),
	REDIS_URL: Joi.string()
		.uri({ scheme: ["redis", "rediss"] })
		.empty(""),
	JWT_SECRET: Joi.when("NODE_ENV", {
		is: "production",
		then: Joi.string().min(32).required(),
		otherwise: Joi.string().min(32).empty(""),
	}),
	AUTH_ENCRYPTION_KEY: Joi.string().pattern(/^[a-fA-F0-9]{64}$/).empty(""),
	AUTH_APP_URL: Joi.string().uri({ scheme: ["http", "https"] }).default("http://localhost:5173"),
	TENANT_BASE_DOMAIN: Joi.string().trim().lowercase().hostname().default("localhost"),
	ALLOW_DEV_TENANT_HEADER: Joi.string().valid("true", "false").default("false"),
	RESEND_API_KEY: Joi.string().trim().empty(""),
	RESEND_FROM_EMAIL: Joi.string().trim().email({ tlds: { allow: false } }).empty(""),
	RESEND_REPLY_TO: Joi.string().trim().email({ tlds: { allow: false } }).empty(""),
}).and("RESEND_API_KEY", "RESEND_FROM_EMAIL").unknown(true);

/** Report names only: Joi's default messages can include secret values. */
const parse = (env: NodeJS.ProcessEnv, configSchema: Joi.ObjectSchema): NodeJS.ProcessEnv => {
	const { value, error } = configSchema.validate(env, { abortEarly: false });
	if (error) {
		const fields = [...new Set(error.details.map(detail =>
			detail.path.length ? detail.path.join(".") : "RESEND_API_KEY / RESEND_FROM_EMAIL",
		))];
		throw new Error(
			`Invalid environment configuration: ${fields.join(", ")}. Check .env.example.`,
		);
	}
	return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, String(item)]));
};

export const parseEnvironment = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => parse(env, schema);

export const validateEnvironment = (): void => {
	Object.assign(process.env, parseEnvironment(process.env));
	if (!process.env.JWT_SECRET || !process.env.AUTH_ENCRYPTION_KEY) throw new Error("JWT_SECRET and AUTH_ENCRYPTION_KEY are required for authentication. See .env.example.");
	const application = new URL(process.env.AUTH_APP_URL!);
	if (application.username || application.password || application.search || application.hash || application.pathname !== "/"
		|| (application.hostname !== process.env.TENANT_BASE_DOMAIN && application.hostname !== `app.${process.env.TENANT_BASE_DOMAIN}`)
		|| (process.env.NODE_ENV === "production" && application.protocol !== "https:")) {
		throw new Error("AUTH_APP_URL must be a root application origin on TENANT_BASE_DOMAIN (or app.<base>), using HTTPS in production.");
	}
	if (process.env.NODE_ENV === "production" && (process.env.MIGRATION_DB_PASSWORD || process.env.DB_BOOTSTRAP_PASSWORD)) {
		throw new Error("Do not supply migration or bootstrap credentials to the production API process.");
	}
};

export const validateMigrationEnvironment = (): void => {
	const connectionFields = {
		DB_HOST: databaseFields.DB_HOST, DB_PORT: databaseFields.DB_PORT, DB_NAME: databaseFields.DB_NAME,
		DB_SSL: databaseFields.DB_SSL, DB_SSL_REJECT_UNAUTHORIZED: databaseFields.DB_SSL_REJECT_UNAUTHORIZED,
	};
	Object.assign(process.env, parse(process.env, Joi.object({
		...connectionFields,
		DB_USERNAME: Joi.string().pattern(/^[a-z_][a-z0-9_]{0,62}$/).required(),
		MIGRATION_DB_USERNAME: Joi.string().pattern(/^[a-z_][a-z0-9_]{0,62}$/).required(),
		MIGRATION_DB_PASSWORD: Joi.string().required(),
	}).unknown(true)));
	if (process.env.DB_USERNAME === process.env.MIGRATION_DB_USERNAME) throw new Error("Migration and runtime database roles must be different.");
};

export const validateDatabaseEnvironment = (): void => {
	Object.assign(process.env, parse(process.env, Joi.object(databaseFields).unknown(true)));
};
