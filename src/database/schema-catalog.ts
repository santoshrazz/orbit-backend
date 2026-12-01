/** New tenant tables are checked by default; exceptions must be explicitly classified here. */
export const publicCatalogTables = new Set(["modules", "plans", "plan_modules"]);
export const scopedPlatformTables = new Set(["users", "platform_user_roles", "tenants", "system_settings", "auth_sessions", "auth_refresh_history", "auth_tokens", "auth_events"]);
export const mixedScopeTables = new Set(["audit_log"]);
export const requiredTables = [
	"modules", "plans", "plan_modules", "users", "platform_user_roles", "tenants", "system_settings",
	"auth_sessions", "auth_refresh_history", "auth_tokens", "auth_events",
	"tenant_memberships", "tenant_modules", "roles", "role_permissions", "user_roles", "departments", "locations", "employees", "tenant_settings", "audit_log",
];
