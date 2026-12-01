import assert from "node:assert/strict";
import { test } from "node:test";
import { hasModuleAccess, modules, panels } from "../domain/catalog";
import { Catalog } from "../services/catalog";

test("catalog exposes stable product metadata without tenant records or access grants", () => {
	const catalog = new Catalog().getCatalog();
	assert.equal(catalog.contractVersion, 1);
	assert.deepEqual(catalog.product, {
		name: "OrbitHR",
		currency: "INR",
		moneyUnit: "paise",
		timestampStorage: "UTC",
	});
	assert.equal(new Set(modules.map(module => module.key)).size, modules.length);
	assert.deepEqual(
		catalog.modules.map(module => module.key),
		[
			"employees",
			"attendance",
			"leave",
			"payroll",
			"salary",
			"payslips",
			"compliance",
			"onboarding",
			"reports",
		],
	);
	assert.deepEqual(
		panels.filter(panel => panel.scope === "platform").map(panel => panel.key),
		["super_admin"],
	);
	assert.equal(panels.filter(panel => panel.scope === "tenant").length, 3);
	assert.deepEqual(Object.keys(catalog).sort(), [
		"contractVersion",
		"modules",
		"panels",
		"product",
	]);
	// Consumers cannot mutate the domain definitions through a service response.
	assert.notEqual(catalog.modules[0], modules[0]);
});

test("module access requires plan entitlement, organization enablement, and permission", () => {
	for (const planIncludesModule of [false, true]) {
		for (const organizationEnabledModule of [false, true]) {
			for (const roleGrantsPermission of [false, true]) {
				assert.equal(
					hasModuleAccess({
						planIncludesModule,
						organizationEnabledModule,
						roleGrantsPermission,
					}),
					planIncludesModule && organizationEnabledModule && roleGrantsPermission,
				);
			}
		}
	}
});
