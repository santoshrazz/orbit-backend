import { Router } from "express";
import { dispatcher, authenticate, authLimiter } from "../../../middleware";
import { requirePanel } from "../../../middleware/auth";
import { authHttpGuard } from "../../../middleware/auth-http";
import * as controller from "../../../controllers/v1/auth";

export const authRoute = Router();
authRoute.use(authHttpGuard);
authRoute.post("/login",authLimiter,(req,res,next) => dispatcher(req,res,next,controller.login));
authRoute.post("/mfa/verify",authLimiter,(req,res,next) => dispatcher(req,res,next,controller.verifyMfa));
authRoute.post("/refresh",(req,res,next) => dispatcher(req,res,next,controller.refresh));
authRoute.post("/forgot-password",authLimiter,(req,res,next) => dispatcher(req,res,next,controller.forgot));
authRoute.post("/reset-info",authLimiter,(req,res,next) => dispatcher(req,res,next,controller.resetInfo));
authRoute.post("/invite-info",authLimiter,(req,res,next) => dispatcher(req,res,next,controller.inviteInfo));
authRoute.post("/reset-password",authLimiter,(req,res,next) => dispatcher(req,res,next,controller.resetPassword));
authRoute.post("/accept-invite",authLimiter,(req,res,next) => dispatcher(req,res,next,controller.acceptInvite));
authRoute.use(authenticate);
authRoute.get("/me",(req,res,next) => dispatcher(req,res,next,controller.me));
authRoute.get("/sessions",(req,res,next) => dispatcher(req,res,next,controller.sessions));
authRoute.post("/sessions/revoke",(req,res,next) => dispatcher(req,res,next,controller.revoke));
authRoute.post("/logout",(req,res,next) => dispatcher(req,res,next,controller.logout));
authRoute.post("/switch-panel",(req,res,next) => dispatcher(req,res,next,controller.switchPanel));
authRoute.post("/mfa/setup",authLimiter,requirePanel("admin","super_admin"),(req,res,next) => dispatcher(req,res,next,controller.setupMfa));
authRoute.post("/invitations",authLimiter,requirePanel("admin","super_admin"),(req,res,next) => dispatcher(req,res,next,controller.invite));
for (const panel of ["super_admin","admin","hr","employee"] as const) {
	authRoute.get(`/panels/${panel}`,requirePanel(panel),(req,res,next) => dispatcher(req,res,next,controller.panelEntry));
}
