import { modules, panels } from "../../domain/catalog";

export class Catalog {
	getCatalog() {
		return {
			contractVersion: 1,
			product: {
				name: "OrbitHR",
				currency: "INR",
				moneyUnit: "paise",
				timestampStorage: "UTC",
			},
			modules: modules.map(module => ({ ...module })),
			panels: panels.map(panel => ({ ...panel })),
		};
	}
}
