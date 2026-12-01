import type { Request, Response, NextFunction } from "express";
import { Tenant } from "../services/tenant";
import type { TenantIdentity } from "../database/tenant-context";
import AppError from "../utils/errorHandler";
import { statusCodes } from "../utils/status-codes";

declare global {
	// eslint-disable-next-line @typescript-eslint/no-namespace
	namespace Express {
		interface Request { tenant?: TenantIdentity; }
	}
}

const reserved = new Set(["app", "admin", "api", "www", "auth", "mail", "support"]);
const validSlug = (slug: string) => /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(slug) && !reserved.has(slug);

export const resolveSlug = (req: Request, required = true): string | null => {
	const base = (process.env.TENANT_BASE_DOMAIN || "localhost").toLowerCase();
	const hosts = [req.hostname.toLowerCase()];
	const origin = req.get("origin");
	if (origin) {
		let parsed: URL;
		try { parsed = new URL(origin); } catch { throw new AppError(statusCodes.FORBIDDEN, "Invalid application origin."); }
		if (!["http:", "https:"].includes(parsed.protocol) || (process.env.NODE_ENV === "production" && parsed.protocol !== "https:")) {
			throw new AppError(statusCodes.FORBIDDEN, "Invalid application origin.");
		}
		if (parsed.hostname !== base && !parsed.hostname.endsWith(`.${base}`)) {
			throw new AppError(statusCodes.FORBIDDEN, "Application origin is not allowed.");
		}
		hosts.push(parsed.hostname.toLowerCase());
	}
	const slugs = hosts.flatMap(host => host.endsWith(`.${base}`) ? [host.slice(0, -(base.length + 1))] : []).filter(validSlug);
	if (new Set(slugs).size > 1) throw new AppError(statusCodes.FORBIDDEN, "Conflicting tenant context.");
	const developmentSlug = process.env.NODE_ENV === "development" && process.env.ALLOW_DEV_TENANT_HEADER === "true"
		? req.get("x-tenant-slug")?.toLowerCase() : undefined;
	if (developmentSlug && slugs[0] && developmentSlug !== slugs[0]) throw new AppError(statusCodes.FORBIDDEN, "Conflicting tenant context.");
	const slug = slugs[0] || developmentSlug;
	if (!slug && !required) return null;
	if (!slug || !validSlug(slug)) throw new AppError(statusCodes.FORBIDDEN, "A tenant application address is required.");
	return slug;
};

/** Must run after authenticate. Body/query tenant identifiers are never used for access. */
export const requireTenant = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
	try {
		if (!req.user || req.user.scope !== "tenant" || typeof req.user.tenantId !== "string" || typeof req.user.exp !== "number") {
			throw new AppError(statusCodes.FORBIDDEN, "An expiring tenant-scoped access token is required.");
		}
		req.tenant = await new Tenant().resolveForActor(req.user.id, resolveSlug(req)!, req.user.tenantId);
		next();
	} catch (error) { next(error); }
};
