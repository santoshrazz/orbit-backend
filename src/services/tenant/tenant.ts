import { getPlanModuleKeys } from "../platform/entitlements";
import { QueryTypes } from "sequelize";
import { sequelize } from "../../config/db";
import { isUuid, requireTenantContext, type TenantIdentity } from "../../database/tenant-context";
import AppError from "../../utils/errorHandler";
import { statusCodes } from "../../utils/status-codes";

export class Tenant {
	async resolveForActor(actorId: string, slug: string, tokenTenantId: string): Promise<TenantIdentity> {
		if (!isUuid(actorId) || !isUuid(tokenTenantId)) throw new AppError(statusCodes.FORBIDDEN, "Invalid tenant credentials.");
		const [tenant] = await sequelize.query<{ id: string; slug: string }>(
			"SELECT id, slug FROM orbithr.resolve_tenant_for_actor($actor::uuid, $slug)",
			{ bind: { actor: actorId, slug }, type: QueryTypes.SELECT },
		);
		if (!tenant || tenant.id !== tokenTenantId) throw new AppError(statusCodes.FORBIDDEN, "Tenant access is not available.");
		return Object.freeze({ tenantId: tenant.id, actorId, slug: tenant.slug });
	}

	async getContext() {
		const { tenantId, actorId, slug, transaction } = requireTenantContext();
		const [plan] = await sequelize.query<{ id:string; entitlement_version:number }>(`SELECT p.id,p.entitlement_version FROM orbithr.tenants t JOIN orbithr.plans p ON p.id=t.plan_id WHERE p.active`,{ type:QueryTypes.SELECT,transaction });
		const keys=plan ? await getPlanModuleKeys(plan.id,plan.entitlement_version,transaction) : [];
		const modules = await sequelize.query<{ key: string; label: string }>(`
			SELECT m.key,m.label FROM orbithr.tenant_modules tm JOIN orbithr.modules m ON m.key=tm.module_key
			WHERE tm.enabled AND tm.module_key=ANY($keys::text[]) ORDER BY m.key
		`,{ bind:{ keys },type:QueryTypes.SELECT,transaction });
		const roles = await sequelize.query<{ key: string; name: string }>(`
			SELECT r.key, r.name FROM orbithr.user_roles ur
			JOIN orbithr.roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
			WHERE ur.user_id = $actor::uuid ORDER BY r.key
		`, { bind: { actor: actorId }, type: QueryTypes.SELECT, transaction });
		return { tenantId, slug, actorId, roles, modules };
	}
}
