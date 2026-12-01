import { Router } from "express";
import { getCatalog } from "../../../controllers";
import { dispatcher } from "../../../middleware";

const catalogRoute: Router = Router();

// Public product metadata only. This never returns a user's effective access or tenant records.
catalogRoute.get("/", (req, res, next) => dispatcher(req, res, next, getCatalog));

export { catalogRoute };
