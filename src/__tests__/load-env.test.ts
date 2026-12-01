import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { loadEnvironment, resolveEnvFileList } from "../config/load-env";

test("local env files override each other while preserving explicit process values", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orbithr-env-"));
	const localKey = "ORBITHR_TEST_LOCAL_VALUE";
	const protectedKey = "ORBITHR_TEST_PROTECTED_VALUE";
	const oldLocal = process.env[localKey];
	const oldProtected = process.env[protectedKey];
	delete process.env[localKey];
	process.env[protectedKey] = "deployment";
	try {
		for (const [name, value] of [
			[".env", "base"],
			[".env.test", "mode"],
			[".env.worktree", "worktree"],
			[".env.local", "local"],
		]) {
			fs.writeFileSync(path.join(dir, name), `${localKey}=${value}\n${protectedKey}=file\n`);
		}
		loadEnvironment("test", dir);
		assert.equal(process.env[localKey], "local");
		assert.equal(process.env[protectedKey], "deployment");
		assert.deepEqual(
			resolveEnvFileList("test", dir).map(file => path.basename(file)),
			[".env", ".env.test", ".env.worktree", ".env.local"],
		);
	} finally {
		if (oldLocal === undefined) delete process.env[localKey];
		else process.env[localKey] = oldLocal;
		if (oldProtected === undefined) delete process.env[protectedKey];
		else process.env[protectedKey] = oldProtected;
		fs.rmSync(dir, { recursive: true, force: true });
	}
});
