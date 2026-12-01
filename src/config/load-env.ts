import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
const resolveEnvFileList = (nodeEnv = process.env.NODE_ENV, cwd = process.cwd()) => {
	const env = nodeEnv || "development";

	return [".env", `.env.${env}`, ".env.worktree", ".env.local"].map(file => path.join(cwd, file));
};

const loadEnvironment = (nodeEnv = process.env.NODE_ENV, cwd = process.cwd(), options: { runtimeOnly?: boolean } = {}) => {
	const localValues: Record<string, string> = {};
	for (const filePath of resolveEnvFileList(nodeEnv, cwd)) {
		if (!fs.existsSync(filePath)) {
			continue;
		}
		console.log(`🔍 Loading environment variables from ${filePath}`);
		Object.assign(localValues, dotenv.parse(fs.readFileSync(filePath)));
	}
	// Explicit shell/deployment values win; later local files override earlier local files.
	for (const [key, value] of Object.entries(localValues)) {
		if (options.runtimeOnly && (key.startsWith("MIGRATION_DB_") || key.startsWith("DB_BOOTSTRAP_"))) continue;
		if (process.env[key] === undefined) process.env[key] = value;
	}
};

export { loadEnvironment, resolveEnvFileList };
