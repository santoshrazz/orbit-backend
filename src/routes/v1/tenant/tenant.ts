import { Router } from "express";
import { authenticate, requireTenant, dispatcher } from "../../../middleware";
import { getTenantContext } from "../../../controllers";

const tenantRoute: Router = Router();
tenantRoute.get("/context", authenticate, requireTenant, (req, res, next) => dispatcher(req, res, next, getTenantContext));

export { tenantRoute };
