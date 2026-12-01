import { Catalog } from "../../../services";

export const getCatalog = async () => new Catalog().getCatalog();
