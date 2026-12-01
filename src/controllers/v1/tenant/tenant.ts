import { Tenant } from "../../../services";

export const getTenantContext = async () => new Tenant().getContext();
