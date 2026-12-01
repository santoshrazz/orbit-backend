import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { loadEnvironment } from "../config/load-env";
import { validateMigrationEnvironment } from "../config/environment";

loadEnvironment();
validateMigrationEnvironment();
const run = async () => {
	const { closeMigrationDatabase } = await import("../config/migration-db");
	let terminal: ReturnType<typeof createInterface> | undefined;
	try {
		const args = process.argv.slice(2);
		if (args.length % 2 || args.some((part,index) => index % 2 === 0 && !["--email","--name","--role","--tenant"].includes(part))) throw new Error("Invalid options");
		const input = Object.fromEntries(args.flatMap((part,index) => index % 2 === 0 ? [[part.slice(2),args[index+1]]] : []));
		if (!process.stdin.isTTY) throw new Error("Use an interactive terminal to enter a private password.");
		// Readline sends typed characters to this muted output instead of echoing the password.
		terminal = createInterface({ input: process.stdin, output: new Writable({ write(_chunk,_encoding,callback) { callback(); } }), terminal: true });
		process.stdout.write("Password (current platform minimum, maximum 128; hidden): ");
		const password = await terminal.question("");
		process.stdout.write("\n");
		terminal.close(); terminal = undefined;
		const { ProvisionAuthUser } = await import("../services/auth/provision-user");
		await new ProvisionAuthUser().create(input,password);
		console.log("Account provisioned. Super Admins must enroll an authenticator at their first sign-in. No email was sent.");
	} catch {
		console.error("Account was not provisioned. Check options, the current password policy, migrations, existing identities and active organization/role. Existing accounts and passwords are never replaced.");
		process.exitCode = 1;
	} finally { terminal?.close(); await closeMigrationDatabase(); }
};
void run();
