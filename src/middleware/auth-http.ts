import type { Request, Response, NextFunction } from "express";
import AppError from "../utils/errorHandler";
import { resolveSlug } from "./tenant";
import type { AuthRequest } from "../services/auth";

export const authContext = (req: Request): AuthRequest => ({ slug: resolveSlug(req,false), ip: req.ip || "unknown", userAgent: req.get("user-agent") || "Unknown browser" });
export const refreshCookieName = () => process.env.NODE_ENV === "production" ? "__Host-orbithr-refresh" : "orbithr-refresh";
const cookieOptions = () => ({ httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict" as const, path: "/" });
export const readRefreshCookie = (req: Request): string | undefined => {
	const prefix = `${refreshCookieName()}=`;
	return req.headers.cookie?.split(";").map(value => value.trim()).find(value => value.startsWith(prefix))?.slice(prefix.length);
};
export const clearRefreshCookie = (res: Response): void => { res.clearCookie(refreshCookieName(),cookieOptions()); };
export const authResponse = <T extends object>(res: Response, result: T) => {
	if ("refreshToken" in result && "refreshExpiresAt" in result) {
		const { refreshToken, refreshExpiresAt, ...body } = result;
		res.cookie(refreshCookieName(),refreshToken,{ ...cookieOptions(), expires: new Date(String(refreshExpiresAt)) });
		return body;
	}
	return result;
};

/** Custom header + JSON force browser preflight; deployment must keep /api same-origin and never allow wildcard credentialed CORS. */
export const authHttpGuard = (req: Request, res: Response, next: NextFunction): void => {
	res.setHeader("Cache-Control","no-store"); res.setHeader("Referrer-Policy","no-referrer");
	try {
		if (req.method !== "GET" && req.get("x-orbithr-request") !== "1") throw new AppError(403,"Application request header is required.");
		if (req.method !== "GET" && !req.is("application/json")) throw new AppError(415,"Use a JSON request.");
		const origin = req.get("origin");
		if (req.get("sec-fetch-site") === "cross-site") throw new AppError(403,"Cross-site authentication requests are not allowed.");
		if (origin) {
			const parsed = new URL(origin); const configured = new URL(process.env.AUTH_APP_URL || "http://localhost:5173");
			const base = process.env.TENANT_BASE_DOMAIN || "localhost";
			if (parsed.protocol !== configured.protocol || parsed.port !== configured.port || (parsed.hostname !== configured.hostname && !parsed.hostname.endsWith(`.${base}`))) throw new AppError(403,"Application origin is not allowed.");
		}
		resolveSlug(req,false);
		next();
	} catch (error) { next(error instanceof AppError ? error : new AppError(403,"Invalid application origin.")); }
};
