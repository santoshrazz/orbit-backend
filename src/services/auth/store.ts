import { QueryTypes } from "sequelize";
import { sequelize } from "../../config/db";
import AppError from "../../utils/errorHandler";
import { logger } from "../../utils/logger";

export type Panel = "super_admin" | "admin" | "hr" | "employee";
export type PanelChoice = { panel: Panel; tenantId: string | null; slug: string | null; name: string };
export type Profile = { user: { id: string; email: string; name: string; mfaEnabled: boolean }; panels: PanelChoice[] };
export type Identity = { id: string; email: string; status: string; password_hash: string | null; mfa_secret: string | null; locked_until: string | null; superAdmin: boolean; profile: Profile | null };
export type Session = { id: string; user_id: string; tenant_id: string | null; panel: Panel; expires_at: string };
export type SessionResult = { session: Session; profile: Profile };
export type Challenge = { user_id: string; payload: { passwordHash: string; pendingSecret?: string; panel: Panel; slug: string | null }; secret: string | null; lastStep: number };

/** Fixed-operation database boundary. Privileged credentials never enter the API process. */
export const authCommand = async <T>(operation: string, args: object): Promise<T | null> => {
	let result: T | null;
	try {
		const [row] = await sequelize.query<{ result: T | null }>("SELECT orbithr.auth_command($operation, $args::jsonb) AS result", {
			bind: { operation, args: JSON.stringify(args) }, type: QueryTypes.SELECT,
		}); result = row?.result ?? null;
	} catch {
		logger.error({ operation },"Authentication storage operation failed");
		throw new AppError(503,"Authentication is temporarily unavailable.");
	}
	if (result && typeof result === "object" && "error" in result) {
		const error = (result as { error: { status:number; message:string } }).error;
		throw new AppError(error.status,error.message);
	}
	return result;
};
