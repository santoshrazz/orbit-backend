import { AsyncLocalStorage } from "node:async_hooks";
import { QueryTypes, type Transaction } from "sequelize";
import { sequelize } from "../config/db";
import AppError from "../utils/errorHandler";
import { statusCodes } from "../utils/status-codes";

export type TenantIdentity = Readonly<{ tenantId: string; actorId: string; slug: string }>;
export type TenantContext = TenantIdentity & { transaction: Transaction };
const storage = new AsyncLocalStorage<TenantContext>();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === "string" && uuid.test(value);

export const requireTenantContext = (): TenantContext => {
	const context = storage.getStore();
	if (!context) throw new AppError(statusCodes.FORBIDDEN, "A verified tenant transaction is required.");
	return context;
};

export const withTenantTransaction = async <T>(identity: TenantIdentity, work: () => Promise<T>): Promise<T> => {
	if (!isUuid(identity.tenantId) || !isUuid(identity.actorId)) throw new AppError(statusCodes.FORBIDDEN, "Invalid tenant context.");
	const current = storage.getStore();
	if (current) {
		if (current.tenantId !== identity.tenantId || current.actorId !== identity.actorId) {
			throw new AppError(statusCodes.FORBIDDEN, "Tenant context cannot change inside a transaction.");
		}
		return work();
	}
	return sequelize.transaction(async transaction => {
		// SET LOCAL semantics: pool reuse must never carry tenant or actor settings forward.
		await sequelize.query(`SELECT set_config('orbithr.tenant_id', $tenant, true), set_config('orbithr.actor_id', $actor, true)`, {
			bind: { tenant: identity.tenantId, actor: identity.actorId }, type: QueryTypes.SELECT, transaction,
		});
		const [membership] = await sequelize.query<{ allowed: boolean }>(
			"SELECT orbithr.has_active_membership($actor::uuid, $tenant::uuid) AS allowed",
			{ bind: { actor: identity.actorId, tenant: identity.tenantId }, type: QueryTypes.SELECT, transaction },
		);
		if (!membership?.allowed) throw new AppError(statusCodes.FORBIDDEN, "Tenant access is not available.");
		return storage.run(Object.freeze({ ...identity, transaction }), work);
	});
};
