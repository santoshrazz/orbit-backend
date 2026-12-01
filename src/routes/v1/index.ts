import { platformRoute } from "./platform";
import { authRoute } from "./auth";
import express, { Express } from "express";
import { generalRoute } from "./general";
import { catalogRoute } from "./catalog";
import { tenantRoute } from "./tenant";

const app: Express = express();
app.disable("x-powered-by");

app.use("/", generalRoute);
app.use("/catalog", catalogRoute);
app.use("/tenant", tenantRoute);
app.use("/auth", authRoute);
app.use("/platform", platformRoute);

export default app;
