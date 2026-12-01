export const modules = [
	{ key: "employees", label: "Employees", mvp: true },
	{ key: "attendance", label: "Attendance", mvp: true },
	{ key: "leave", label: "Leave management", mvp: true },
	{ key: "payroll", label: "Payroll", mvp: true },
	{ key: "salary", label: "Salary structures", mvp: true },
	{ key: "payslips", label: "Payslips", mvp: true },
	{ key: "compliance", label: "Compliance", mvp: false },
	{ key: "onboarding", label: "Onboarding", mvp: false },
	{ key: "reports", label: "Reports and analytics", mvp: false },
] as const;

export const panels = [
	{ key: "super_admin", label: "Super Admin", scope: "platform" },
	{ key: "admin", label: "Admin", scope: "tenant" },
	{ key: "hr", label: "HR", scope: "tenant" },
	{ key: "employee", label: "Employee", scope: "tenant" },
] as const;

export type ModuleKey = (typeof modules)[number]["key"];
export type PanelKey = (typeof panels)[number]["key"];
export type AccessScope = (typeof panels)[number]["scope"];

// This models the rule; protected routes must still resolve and enforce each input server-side.
export const hasModuleAccess = (access: {
	planIncludesModule: boolean;
	organizationEnabledModule: boolean;
	roleGrantsPermission: boolean;
}): boolean =>
	access.planIncludesModule === true &&
	access.organizationEnabledModule === true &&
	access.roleGrantsPermission === true;
