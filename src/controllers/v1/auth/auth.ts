import type { Request, Response } from "express";
import { Auth } from "../../../services/auth";
import { authContext, authResponse, readRefreshCookie, clearRefreshCookie } from "../../../middleware/auth-http";

const service = new Auth();
export const login = async (req: Request, res: Response) => authResponse(res,await service.login(req.body,authContext(req)));
export const verifyMfa = async (req: Request, res: Response) => authResponse(res,await service.verifyMfa(req.body,authContext(req)));
export const refresh = async (req: Request, res: Response) => {
	try { return authResponse(res,await service.refresh(readRefreshCookie(req),authContext(req))); }
	catch (error) { clearRefreshCookie(res); throw error; }
};
export const me = (req: Request) => service.me(req.user!,authContext(req).slug);
export const sessions = (req: Request) => service.sessions(req.user!);
export const revoke = async (req: Request, res: Response) => {
	const result = await service.revoke(req.user!,req.body,authContext(req));
	if (req.body.all === true || req.body.sessionId === req.user!.sid) clearRefreshCookie(res);
	return result;
};
export const logout = async (req: Request, res: Response) => { const result = await service.logout(req.user!,authContext(req)); clearRefreshCookie(res); return result; };
export const switchPanel = async (req: Request, res: Response) => authResponse(res,await service.switchPanel(req.body,req.user!,authContext(req)));
export const setupMfa = (req: Request) => service.setupMfa(req.body,req.user!,authContext(req));
export const forgot = (req: Request) => service.forgot(req.body,authContext(req));
export const resetInfo = (req: Request) => service.tokenInfo(req.body,"reset");
export const inviteInfo = (req: Request) => service.tokenInfo(req.body,"invite");
export const resetPassword = (req: Request) => service.setPassword(req.body,"reset",authContext(req));
export const acceptInvite = (req: Request) => service.setPassword(req.body,"invite",authContext(req),req.user);
export const invite = (req: Request) => service.invite(req.body,req.user!,authContext(req));
export const panelEntry = (req: Request) => service.me(req.user!,authContext(req).slug);
