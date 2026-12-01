import Joi from "joi";
import { QueryTypes } from "sequelize";
import { getMigrationDatabase } from "../../config/migration-db";
import { hashPassword } from "./crypto";

/** Explicit operator command only. Never imported by the API or used as a public registration endpoint. */
export class ProvisionAuthUser {
	async create(input: unknown, password: string): Promise<void> {
		const { value, error } = Joi.object({
			email: Joi.string().trim().lowercase().email({ tlds: { allow: false } }).max(254).required(),
			name: Joi.string().trim().min(1).max(100).required(),
			role: Joi.string().valid("super_admin","admin","hr","employee").required(),
			tenant: Joi.when("role", { is: "super_admin", then: Joi.forbidden(), otherwise: Joi.string().required() }),
		}).required().validate(input);
		if (error) throw new Error("Supply --email, --name, --role and --tenant for tenant roles.");
		const database = getMigrationDatabase();
		const [policy]=await database.query<{ policy:{ minimumPasswordLength:number } }>("SELECT orbithr.auth_policy() AS policy",{ type:QueryTypes.SELECT });
		const passwordHash = await hashPassword(password,policy.policy.minimumPasswordLength);
		await database.transaction(async transaction => {
			await database.query("SELECT pg_advisory_xact_lock(hashtext('orbithr_auth_provision'))", { transaction });
			if (value.role === "super_admin") {
				const [existing] = await database.query<{ count: string }>("SELECT count(*) FROM orbithr.platform_user_roles", { type: QueryTypes.SELECT, transaction });
				if (Number(existing.count) > 0) throw new Error("Initial Super Admin already exists. Use account recovery instead of provisioning another.");
			}
			// Refuse existing identities rather than silently replacing a global password or reactivating an account.
			const [existing] = await database.query<{ id: string }>("SELECT id FROM orbithr.users WHERE email=$email", { bind: { email: value.email }, type: QueryTypes.SELECT, transaction });
			if (existing) throw new Error("Identity already exists. Use the authenticated invitation or recovery flow.");
			const [user] = await database.query<{ id: string }>(`WITH identity AS (SELECT gen_random_uuid() AS id) INSERT INTO orbithr.users(id,email,name,password_hash,status,created_by)
				SELECT id,$email,$name,$hash,'active',id FROM identity RETURNING id`, { bind: { email: value.email, name: value.name, hash: passwordHash }, type: QueryTypes.SELECT, transaction });
			if (value.role === "super_admin") {
				await database.query("INSERT INTO orbithr.platform_user_roles(user_id,role_key,created_by) VALUES($user::uuid,'super_admin',$user::uuid)", { bind: { user: user.id }, transaction });
			} else {
				const [role] = await database.query<{ id: string; tenant_id: string }>(`SELECT r.id,r.tenant_id FROM orbithr.roles r JOIN orbithr.tenants t ON t.id=r.tenant_id
					WHERE t.slug=$slug AND r.key=$role AND t.status IN ('active','trial') AND (t.status<>'trial' OR t.trial_ends_at IS NULL OR t.trial_ends_at>now())`, {
					bind: { slug: value.tenant, role: value.role }, type: QueryTypes.SELECT, transaction,
				});
				if (!role) throw new Error("An active organization and baseline role must exist before provisioning a tenant user.");
				await database.query("INSERT INTO orbithr.tenant_memberships(tenant_id,user_id,status,created_by) VALUES($tenant::uuid,$user::uuid,'active',$user::uuid)", { bind: { tenant: role.tenant_id, user: user.id }, transaction });
				await database.query("INSERT INTO orbithr.user_roles(tenant_id,user_id,role_id,created_by) VALUES($tenant::uuid,$user::uuid,$role::uuid,$user::uuid)", { bind: { tenant: role.tenant_id, user: user.id, role: role.id }, transaction });
				await database.query("UPDATE orbithr.employees SET user_id=$user::uuid WHERE tenant_id=$tenant::uuid AND work_email=$email AND user_id IS NULL AND deleted_at IS NULL", { bind: { tenant: role.tenant_id, user: user.id, email: value.email }, transaction });
			}
			await database.query("INSERT INTO orbithr.auth_events(user_id,action) VALUES($user::uuid,'auth.operator_provisioned')", { bind: { user: user.id }, transaction });
		});
	}
}
