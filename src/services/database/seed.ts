import { QueryTypes, type Transaction } from "sequelize";
import { modules } from "../../domain/catalog";
import { getMigrationDatabase } from "../../config/migration-db";

const initialPlans: Record<string, { name: string; modules: string[] }> = {
	starter: { name: "Starter", modules: ["employees", "attendance", "leave", "onboarding"] },
	growth: { name: "Growth", modules: modules.filter(module => module.key !== "compliance").map(module => module.key) },
	enterprise: { name: "Enterprise", modules: modules.map(module => module.key) },
};

/** Explicit and idempotent. No passwords, active logins, invitations, or provider sends are created. */
export class DatabaseSeed {
	async run(includeDemo: boolean): Promise<void> {
		if (includeDemo && process.env.NODE_ENV === "production") throw new Error("Demo seeding is disabled in production.");
		const database = getMigrationDatabase();
		await database.transaction(async transaction => {
			await database.query("SELECT pg_advisory_xact_lock(hashtext('orbithr_seed'))", { transaction });
			for (const module of modules) {
				await database.query(`INSERT INTO orbithr.modules(key, label, mvp) VALUES ($key, $label, $mvp)
					ON CONFLICT(key) DO UPDATE SET label = EXCLUDED.label, mvp = EXCLUDED.mvp`, {
					bind: { key: module.key, label: module.label, mvp: module.mvp }, transaction,
				});
			}
			for (const [key, plan] of Object.entries(initialPlans)) {
				const inserted = await database.query<{ id: string }>(`INSERT INTO orbithr.plans(key, name) VALUES ($key, $name)
					ON CONFLICT(key) DO NOTHING RETURNING id`, { bind: { key, name: plan.name }, type: QueryTypes.SELECT, transaction });
				// Existing operator-edited plan entitlements are never repopulated or reset by a rerun.
				if (inserted[0]) {
					for (const module of plan.modules) await database.query(
						"INSERT INTO orbithr.plan_modules(plan_id, module_key) VALUES ($plan::uuid, $module) ON CONFLICT DO NOTHING",
						{ bind: { plan: inserted[0].id, module }, transaction },
					);
				}
			}
			for (const [key, value] of [["minimum_password_length", "12"], ["session_timeout_minutes", "30"], ["maintenance_mode", "false"]]) {
				await database.query("INSERT INTO orbithr.system_settings(key, value) VALUES ($key, $value::jsonb) ON CONFLICT(key) DO NOTHING", { bind: { key, value }, transaction });
			}
			if (includeDemo) await this.seedDemo(transaction);
		});
	}

	private async seedDemo(transaction: Transaction): Promise<void> {
		const database = getMigrationDatabase();
		const [existing] = await database.query<{ id: string }>("SELECT id FROM orbithr.tenants WHERE slug = 'acme'", { type: QueryTypes.SELECT, transaction });
		if (existing) return; // Never change a live/demo tenant's records on rerun.
		const actorId = "00000000-0000-4000-8000-000000000001";
		await database.query(`INSERT INTO orbithr.users(id, email, name, status, is_system)
			VALUES ($id::uuid, 'seed@system.invalid', 'Seed process', 'disabled', true) ON CONFLICT DO NOTHING`, { bind: { id: actorId }, transaction });
		const [system] = await database.query<{ is_system: boolean; status: string }>("SELECT is_system, status FROM orbithr.users WHERE id = $id::uuid", { bind: { id: actorId }, type: QueryTypes.SELECT, transaction });
		if (!system?.is_system || system.status !== "disabled") throw new Error("The reserved demo seed actor is unavailable.");
		const [tenant] = await database.query<{ id: string }>(`INSERT INTO orbithr.tenants(slug, name, plan_id, trial_ends_at, created_by)
			SELECT 'acme', 'Acme Technologies Pvt Ltd', id, now() + interval '14 days', $actor::uuid
			FROM orbithr.plans WHERE key = 'enterprise' RETURNING id`, { bind: { actor: actorId }, type: QueryTypes.SELECT, transaction });
		if (!tenant) throw new Error("Seed the Enterprise plan before the demo tenant.");
		const bind = { tenant: tenant.id, actor: actorId };
		await database.query(`INSERT INTO orbithr.tenant_modules(tenant_id, module_key, enabled, created_by)
			SELECT $tenant::uuid, key, true, $actor::uuid FROM orbithr.modules`, { bind, transaction });
		const rolePermissions: Record<string, { name: string; permissions: string[] }> = {
			admin: { name: "Organization Admin", permissions: ["organization.manage", "users.manage", "roles.manage", "modules.manage"] },
			hr: { name: "HR Admin", permissions: ["employees.view", "employees.create", "employees.edit", "attendance.manage", "leave.view", "leave.approve", "salary.manage", "payroll.calculate", "payroll.approve", "payroll.publish", "payslips.manage"] },
			employee: { name: "Employee", permissions: ["employees.view_own", "attendance.manage_own", "leave.manage_own", "payslips.view_own"] },
		};
		for (const [key, role] of Object.entries(rolePermissions)) {
			const [created] = await database.query<{ id: string }>(`INSERT INTO orbithr.roles(tenant_id, key, name, is_system, created_by)
				VALUES ($tenant::uuid, $key, $name, true, $actor::uuid) RETURNING id`, {
				bind: { ...bind, key, name: role.name }, type: QueryTypes.SELECT, transaction,
			});
			for (const permission of role.permissions) await database.query(`INSERT INTO orbithr.role_permissions(tenant_id, role_id, permission_key, created_by)
				VALUES ($tenant::uuid, $role::uuid, $permission, $actor::uuid)`, { bind: { ...bind, role: created.id, permission }, transaction });
		}
		const departments = ["Engineering", "Sales", "Operations", "Product", "Finance", "People", "Design", "Marketing"];
		for (const name of departments) await database.query("INSERT INTO orbithr.departments(tenant_id, name, created_by) VALUES ($tenant::uuid, $name, $actor::uuid)", { bind: { ...bind, name }, transaction });
		for (const [name, type] of [["Bengaluru", "head_office"], ["Mumbai", "office"], ["Delhi", "office"], ["Remote", "remote"]]) {
			await database.query("INSERT INTO orbithr.locations(tenant_id, name, type, created_by) VALUES ($tenant::uuid, $name, $type, $actor::uuid)", { bind: { ...bind, name, type }, transaction });
		}
		const people = [
			["EMP001", "Aarav", "Sharma", "Engineering", "Software Engineer", 120000000],
			["EMP002", "Priya", "Nair", "Product", "Product Manager", 180000000],
			["EMP003", "Rohan", "Mehta", "Sales", "Account Executive", 96000000],
			["EMP004", "Sneha", "Iyer", "People", "HR Generalist", 84000000],
			["EMP005", "Kabir", "Singh", "Design", "Product Designer", 144000000],
			["EMP006", "Ananya", "Gupta", "Finance", "Finance Analyst", 108000000],
			["EMP007", "Vikram", "Rao", "Operations", "Operations Manager", 156000000],
			["EMP008", "Meera", "Joshi", "Marketing", "Marketing Lead", 132000000],
		];
		for (const [code, first, last, department, designation, ctc] of people) {
			await database.query(`INSERT INTO orbithr.employees(tenant_id, employee_code, first_name, last_name, work_email, department_id, location_id, designation, joining_date, annual_ctc_paise, created_by)
				SELECT $tenant::uuid, $code, $first, $last, $email, d.id, l.id, $designation, current_date, $ctc, $actor::uuid
				FROM orbithr.departments d JOIN orbithr.locations l ON l.tenant_id = d.tenant_id AND l.name = 'Bengaluru'
				WHERE d.tenant_id = $tenant::uuid AND d.name = $department`, {
				bind: { ...bind, code, first, last, department, designation, ctc, email: `${first}.${last}@acme.example`.toLowerCase() }, transaction,
			});
		}
		await database.query(`INSERT INTO orbithr.tenant_settings(tenant_id, key, value, created_by) VALUES
			($tenant::uuid, 'financial_year_start_month', '4'::jsonb, $actor::uuid),
			($tenant::uuid, 'working_days', '[1,2,3,4,5]'::jsonb, $actor::uuid)`, { bind, transaction });
		await database.query(`INSERT INTO orbithr.audit_log(tenant_id, actor_id, action, target_type, target_id, created_by)
			VALUES ($tenant::uuid, $actor::uuid, 'demo.seeded', 'tenant', $tenant::uuid, $actor::uuid)`, { bind, transaction });
	}
}
