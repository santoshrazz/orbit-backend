import { QueryTypes } from "sequelize";
import { sequelize } from "../../config/db";
import AppError from "../../utils/errorHandler";
export type AuthPolicy = { minimumPasswordLength: number; sessionTimeoutMinutes: number; maintenanceMode: boolean };
export const getAuthPolicy = async (): Promise<AuthPolicy> => {
	try {
		const [row] = await sequelize.query<{ policy: AuthPolicy }>("SELECT orbithr.auth_policy() AS policy", { type: QueryTypes.SELECT });
		return row.policy;
	} catch { throw new AppError(503,"Authentication policy is temporarily unavailable."); }
};
