import assert from "node:assert/strict";
import { test } from "node:test";
import { parseEnvironment } from "../config/environment";

const valid = { DB_HOST: "localhost", DB_NAME: "test", DB_USERNAME: "test", DB_PASSWORD: "test" };

test("startup configuration applies safe defaults", () => {
	const env = parseEnvironment(valid);
	assert.equal(env.NODE_ENV, "development");
	assert.equal(env.PORT, "3000");
	assert.equal(env.DB_PORT, "5432");
	assert.equal(env.LOG_LEVEL, "info");
	assert.equal(
		parseEnvironment({ ...valid, PORT: "4100", REDIS_URL: "redis://localhost:6379" }).PORT,
		"4100",
	);
});

test("startup rejects malformed settings without including secret values", () => {
	for (const override of [
		{ PORT: "abc" },
		{ DB_PORT: "70000" },
		{ LOG_LEVEL: "bad" },
		{ NODE_ENV: "staging" },
		{ REDIS_URL: "https://user:secret-value@host" },
		{ JWT_SECRET: "secret-value" },
		{ DB_PASSWORD: "" },
	]) {
		assert.throws(
			() => parseEnvironment({ ...valid, ...override }),
			error => {
				assert.ok(error instanceof Error);
				assert.match(error.message, /Invalid environment configuration/);
				assert.doesNotMatch(error.message, /secret-value/);
				return true;
			},
		);
	}
});

test("production requires a strong signing secret and all database settings", () => {
	assert.throws(() => parseEnvironment({ ...valid, NODE_ENV: "production" }), /JWT_SECRET/);
	assert.throws(() => parseEnvironment({ NODE_ENV: "production" }), /DB_HOST/);
	assert.equal(
		parseEnvironment({ ...valid, NODE_ENV: "production", JWT_SECRET: "x".repeat(32) }).NODE_ENV,
		"production",
	);
});
