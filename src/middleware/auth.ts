import jwt, { type JwtPayload } from "jsonwebtoken";
import type { Request, Response, NextFunction } from "express";
import AppError from "../utils/errorHandler";
import { getOrThrow } from "../utils/helper";
import { Auth, jwtOptions, type Principal, type Panel, type SessionResult } from "../services/auth";
import { resolveSlug } from "./tenant";
import { isUuid } from "../database/tenant-context";

type AuthUser = JwtPayload & Principal;
declare global {
	// eslint-disable-next-line @typescript-eslint/no-namespace
	namespace Express {
		interface Request { user?: AuthUser; authSession?: SessionResult; }
	}
}

export const authenticate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
	res.setHeader("Cache-Control","no-store");
	try {
		const parts = (req.headers.authorization ?? "").split(" ");
		if (parts.length !== 2 || parts[0].toLowerCase() !== "bearer") throw new AppError(401,"Sign in to continue.");
		let payload: string | JwtPayload;
		try { payload = jwt.verify(parts[1],getOrThrow("JWT_SECRET"),{ algorithms: ["HS256"], ...jwtOptions }); }
		catch { throw new AppError(401,"Your session has expired. Sign in again."); }
		if (typeof payload === "string" || !payload.sub || !isUuid(payload.sub) || typeof payload.sid !== "string" || !isUuid(payload.sid) || typeof payload.exp !== "number"
			|| !["super_admin","admin","hr","employee"].includes(payload.panel)
			|| (payload.panel === "super_admin" ? payload.scope !== "platform" || payload.tenantId !== undefined : payload.scope !== "tenant" || typeof payload.tenantId !== "string" || !isUuid(payload.tenantId))) {
			throw new AppError(401,"Invalid session credentials.");
		}
		const user = { ...payload, id: payload.sub } as AuthUser;
		req.authSession = await new Auth().authenticate(user,resolveSlug(req,false));
		req.user = user;
		next();
	} catch (error) { next(error); }
};

/** Panels are role assignments, never an unrestricted UI switch or an Admin -> HR grant. */
export const requirePanel = (...panels: Panel[]) => (req: Request, _res: Response, next: NextFunction): void => {
	if (!req.user || !panels.includes(req.user.panel)) return next(new AppError(403,"This panel is not assigned to your account."));
	next();
};
export type { AuthUser };
