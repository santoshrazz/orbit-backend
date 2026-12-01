import { getAuthPolicy } from "./policy";
import { randomUUID } from "node:crypto";
import Joi from "joi";
import jwt from "jsonwebtoken";
import { authCommand, type Challenge, type Identity, type Panel, type SessionResult } from "./store";
import { decryptSecret, encryptSecret, hashPassword, newTotpSecret, opaqueToken, tokenHash, verifyPassword, verifyTotp } from "./crypto";
import { Email } from "../email";
import AppError from "../../utils/errorHandler";
import { getOrThrow } from "../../utils/helper";
import { logger } from "../../utils/logger";

export type AuthRequest = { slug: string | null; ip: string; userAgent: string };
export type Principal = { id: string; sid: string; panel: Panel; tenantId?: string };
const invalid = () => new AppError(401,"Sign-in details or verification code are invalid, expired, or temporarily locked. Try again later.");
const emailField = Joi.string().trim().lowercase().email({ tlds: { allow: false } }).max(254).required();
const passwordField = Joi.string().min(1).max(128).required();
const validate = <T>(schema: Joi.Schema, value: unknown): T => {
	const result = schema.validate(value, { abortEarly: true, stripUnknown: false });
	if (result.error) throw new AppError(400,"Check the supplied fields and try again.");
	return result.value as T;
};
const emailInput = (input: unknown) => validate<{ email: string }>(Joi.object({ email: emailField }).required(), input);
const tokenInput = (input: unknown) => validate<{ token: string }>(Joi.object({ token: Joi.string().pattern(/^[A-Za-z0-9_-]{43}$/).required() }).required(), input);
const genericEmail = { message: "If the account is eligible, an email will arrive shortly." };
export const jwtOptions = { issuer: "orbithr", audience: "orbithr-api" };

export class Auth {
	private response(result: SessionResult, refreshToken: string) {
		const { session, profile } = result;
		const accessToken = jwt.sign({ sid: session.id, panel: session.panel, scope: session.tenant_id ? "tenant" : "platform",
			...(session.tenant_id && { tenantId: session.tenant_id }) }, getOrThrow("JWT_SECRET"), {
			algorithm: "HS256", subject: session.user_id, expiresIn: "15m", ...jwtOptions,
		});
		return { accessToken, expiresIn: 900, user: profile.user,
			panels: profile.panels.filter(choice => choice.tenantId === session.tenant_id),
			panel: session.panel, tenantId: session.tenant_id, sessionId: session.id,
			refreshToken, refreshExpiresAt: session.expires_at };
	}

	async login(input: unknown, context: AuthRequest) {
		const { email, password, panel } = validate<{ email: string; password: string; panel?: Panel }>(Joi.object({
			email: emailField, password: passwordField, panel: Joi.string().valid("super_admin","admin","hr","employee"),
		}).required(), input);
		const identity = await authCommand<Identity>("identity",{ email });
		const correct = await verifyPassword(identity?.password_hash ?? null,password);
		if (!identity || !correct || identity.status !== "active" || (identity.locked_until && new Date(identity.locked_until).getTime() > Date.now())) {
			await authCommand("failure",{ email, ip: context.ip }); throw invalid();
		}
		const choices = identity.profile?.panels.filter(choice => choice.slug === context.slug) ?? [];
		const choice = panel ? choices.find(choice => choice.panel === panel) : choices.sort((a,b) => ["super_admin","admin","hr","employee"].indexOf(a.panel)-["super_admin","admin","hr","employee"].indexOf(b.panel))[0];
		if (!choice) {
			// Credentials were verified, so it is safe to offer only this identity's workspaces.
			return { workspaces: identity.profile?.panels.map(item => ({ ...item, url: this.appUrl(item.slug,"/login") })) ?? [], message: "Open an authorized workspace to sign in." };
		}
		const token = opaqueToken();
		const pendingSecret = !identity.mfa_secret && identity.superAdmin ? newTotpSecret() : undefined;
		const created = await authCommand("challenge",{ userId: identity.id, passwordHash: identity.password_hash, hash: tokenHash(token), kind: "login",
			payload: { panel: choice.panel, slug: context.slug, ...(pendingSecret && { pendingSecret: encryptSecret(pendingSecret) }) } });
		if (!created) throw invalid();
		if (identity.mfa_secret || pendingSecret) return {
			challengeToken: token, mfaRequired: true, enrollmentRequired: !!pendingSecret,
			...(pendingSecret && { secret: pendingSecret, otpauthUri: this.totpUri(identity.email,pendingSecret) }),
		};
		return this.finish(token,undefined,context);
	}

	private totpUri(email: string, secret: string) {
		return `otpauth://totp/${encodeURIComponent(`OrbitHR:${email}`)}?secret=${secret}&issuer=OrbitHR&algorithm=SHA1&digits=6&period=30`;
	}

	private async finish(token: string, code: string | undefined, context: AuthRequest) {
		const hash = tokenHash(token);
		const challenge = await authCommand<Challenge>("challenge_read",{ hash });
		if (!challenge || challenge.payload.slug !== context.slug) throw invalid();
		const encrypted = challenge.secret || challenge.payload.pendingSecret;
		const step = encrypted ? verifyTotp(decryptSecret(encrypted),code || "") : null;
		const refreshToken = opaqueToken();
		const result = await authCommand<SessionResult>("complete",{ hash,
			verified: encrypted ? step !== null : true, step, sessionId: randomUUID(), refreshHash: tokenHash(refreshToken), ...context });
		if (!result) throw invalid();
		return this.response(result,refreshToken);
	}

	async verifyMfa(input: unknown, context: AuthRequest) {
		const { challengeToken, code } = validate<{ challengeToken: string; code: string }>(Joi.object({
			challengeToken: Joi.string().pattern(/^[A-Za-z0-9_-]{43}$/).required(), code: Joi.string().pattern(/^\d{6}$/).required(),
		}).required(), input);
		return this.finish(challengeToken,code,context);
	}

	async refresh(token: string | undefined, context: AuthRequest) {
		if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw invalid();
		const next = opaqueToken();
		const result = await authCommand<SessionResult>("refresh",{ hash: tokenHash(token), nextHash: tokenHash(next), ...context });
		if (!result) throw invalid();
		return this.response(result,next);
	}

	async authenticate(user: Principal, slug: string | null): Promise<SessionResult> {
		const result = await authCommand<SessionResult>("session",{ userId: user.id, sessionId: user.sid, slug });
		if (!result || result.session.panel !== user.panel || (result.session.tenant_id ?? undefined) !== user.tenantId) throw invalid();
		return result;
	}

	async switchPanel(input: unknown, user: Principal, context: AuthRequest) {
		const { panel } = validate<{ panel: Panel }>(Joi.object({ panel: Joi.string().valid("super_admin","admin","hr","employee").required() }).required(),input);
		const refreshToken = opaqueToken();
		const result = await authCommand<SessionResult>("switch",{ userId: user.id, sessionId: user.sid, panel, nextHash: tokenHash(refreshToken), ...context });
		if (!result) throw new AppError(403,"This panel is not assigned to your account.");
		return this.response(result,refreshToken);
	}

	async me(user: Principal, slug: string | null) {
		const result = await this.authenticate(user,slug);
		return { user: result.profile.user, panels: result.profile.panels.filter(choice => choice.tenantId === result.session.tenant_id), panel: result.session.panel, sessionId: result.session.id, tenantId: result.session.tenant_id };
	}
	async sessions(user: Principal) { return { sessions: await authCommand("sessions",{ userId: user.id }) }; }
	async revoke(user: Principal, input: unknown, context: AuthRequest) {
		const { sessionId, all } = validate<{ sessionId?: string; all?: boolean }>(Joi.object({ sessionId: Joi.string().guid(), all: Joi.boolean().valid(true) }).xor("sessionId","all").required(),input);
		await authCommand("revoke",{ userId: user.id, sessionId: sessionId || user.sid, all: all === true, ip: context.ip });
		return { message: "Sessions updated." };
	}
	async logout(user: Principal, context: AuthRequest) {
		await authCommand("revoke",{ userId: user.id, sessionId: user.sid, ip: context.ip });
		return { message: "Signed out." };
	}

	async setupMfa(input: unknown, user: Principal, context: AuthRequest) {
		const { password } = validate<{ password: string }>(Joi.object({ password: passwordField }).required(),input);
		const identity = await authCommand<Identity>("identity",{ userId: user.id });
		if (!identity || !await verifyPassword(identity.password_hash,password)) {
			if (identity) await authCommand("failure",{ email: identity.email, ip: context.ip }); throw invalid();
		}
		if (identity.mfa_secret) throw new AppError(409,"Two-factor authentication is already enabled.");
		if (!["admin","super_admin"].includes(user.panel)) throw new AppError(403,"Only administrators can enroll two-factor authentication here.");
		const secret = newTotpSecret(); const challengeToken = opaqueToken();
		const created = await authCommand("challenge",{ userId: user.id, passwordHash: identity.password_hash, hash: tokenHash(challengeToken), kind: "enroll", payload: { pendingSecret: encryptSecret(secret), slug: context.slug, panel: user.panel } });
		if (!created) throw invalid();
		return { challengeToken, secret, otpauthUri: this.totpUri(identity.email,secret), mfaRequired: true, enrollmentRequired: true };
	}

	private appUrl(slug: string | null, path: string): string {
		const base = new URL(getOrThrow("AUTH_APP_URL"));
		base.hostname = slug ? `${slug}.${getOrThrow("TENANT_BASE_DOMAIN")}` : base.hostname;
		base.pathname = path; base.search = ""; base.hash = "";
		return base.toString();
	}
	private async emailLink(email: string, slug: string | null, route: string, token: string, subject: string) {
		const url = new URL(this.appUrl(slug,route));
		// Fragments are removed before rendering and never reach access logs or Referer headers.
		url.hash = new URLSearchParams({ token }).toString();
		await new Email().send({ to: email, subject, text: `${subject}\n\nOpen this link: ${url}\n\nIf you did not expect this email, you can ignore it.`, idempotencyKey: `auth-${tokenHash(token)}` });
	}
	async sendInvitationLink(email: string, slug: string | null, token: string) {
		return this.emailLink(email,slug,"/accept-invite",token,"You are invited to OrbitHR (expires in 48 hours)");
	}
	async forgot(input: unknown, context: AuthRequest) {
		const { email } = emailInput(input); const token = opaqueToken();
		const result = await authCommand<{ email: string }>("reset_issue",{ email, hash: tokenHash(token), ip: context.ip });
		if (result) {
			try { await this.emailLink(email,context.slug,"/reset-password",token,"Reset your OrbitHR password (expires in 30 minutes)"); }
			catch { logger.warn("Password reset email could not be delivered; the requester receives the same response."); }
		}
		return genericEmail;
	}
	async tokenInfo(input: unknown, kind: "invite" | "reset") {
		const { token } = tokenInput(input);
		const info = await authCommand<{ hasPassword: boolean; email: string; name: string; mfaEnabled: boolean }>("token_read",{ hash: tokenHash(token),kind });
		if (!info) throw new AppError(400,"This link is invalid, expired or already used. Request another email.");
		return { requiresSignIn: kind === "invite" && info.hasPassword, minimumPasswordLength: (await getAuthPolicy()).minimumPasswordLength, mfaRequired: info.mfaEnabled, ...(kind === "invite" && { email: info.email, name: info.name }) };
	}
	async setPassword(input: unknown, kind: "invite" | "reset", context: AuthRequest, user?: Principal) {
		const { token, password, existingPassword, code } = validate<{ token: string; password?: string; existingPassword?: string; code?: string }>(Joi.object({
			token: Joi.string().pattern(/^[A-Za-z0-9_-]{43}$/).required(), password: kind === "reset" ? passwordField : Joi.string().min(1).max(128),
			existingPassword: kind === "invite" ? Joi.string().min(1).max(128) : Joi.forbidden(), code: kind === "invite" ? Joi.string().pattern(/^\d{6}$/) : Joi.forbidden(),
		}).required(),input);
		const info = await authCommand<{ hasPassword: boolean; email: string; userId: string }>("token_read",{ hash: tokenHash(token), kind });
		if (!info) throw new AppError(400,"This link is invalid, expired or already used.");
		let verifiedIdentity: Identity | null = null;
		let step: number | null = null;
		if (kind === "invite" && info.hasPassword && user?.id !== info.userId) {
			verifiedIdentity = await authCommand<Identity>("identity",{ userId: info.userId });
			const correct = await verifyPassword(verifiedIdentity?.password_hash ?? null,existingPassword || "");
			if (verifiedIdentity?.mfa_secret) step = verifyTotp(decryptSecret(verifiedIdentity.mfa_secret),code || "");
			if (!verifiedIdentity || !correct || (verifiedIdentity.mfa_secret && step === null) || (verifiedIdentity.superAdmin && !verifiedIdentity.mfa_secret)) {
				await authCommand("failure",{ email: info.email, ip: context.ip }); throw invalid();
			}
		}
		const policy = await getAuthPolicy();
		const passwordHash = kind === "reset" || !info.hasPassword ? await hashPassword(password || "",policy.minimumPasswordLength) : null;
		const result = await authCommand("password",{ hash: tokenHash(token), passwordHash, passwordLength: password?.length ?? 0, actorId: user?.id, verified: !!verifiedIdentity, expectedHash: verifiedIdentity?.password_hash, step, ip: context.ip });
		if (!result) throw new AppError(400,"This link cannot be used by this account. Request a new invitation or reset link.");
		return { message: kind === "invite" ? "Invitation accepted. You can now sign in to your workspace." : "Password changed. Sign in with your new password; existing sessions are signed out." };
	}
	async invite(input: unknown, user: Principal, context: AuthRequest) {
		if (user.panel === "super_admin") {
			const { Platform } = await import("../platform");
			return new Platform().execute("user_invite",input,user);
		}
		const data = validate<{ email: string; name: string; role: string; tenantId?: string }>(Joi.object({
			email: emailField, name: Joi.string().trim().min(1).max(100).required(), role: Joi.string().valid("admin","hr","employee").required(), tenantId: user.panel === "super_admin" ? Joi.string().guid().required() : Joi.forbidden(),
		}).required(),input);
		if (!["admin","super_admin"].includes(user.panel)) throw new AppError(403,"Administrator access is required.");
		const token = opaqueToken();
		const result = await authCommand<{ email: string; slug: string }>("invite",{ ...data, tenantId: user.panel === "super_admin" ? data.tenantId : user.tenantId,
			actorId: user.id, sessionId: user.sid, hash: tokenHash(token), ip: context.ip });
		if (!result) throw new AppError(409,"Invitation could not be created. Check the organization, assigned role and membership status.");
		try { await this.emailLink(result.email,result.slug,"/accept-invite",token,"You are invited to OrbitHR (expires in 48 hours)"); }
		catch { throw new AppError(503,"Invitation saved but email delivery failed. Resend the invitation to retry delivery."); }
		return { message: "Invitation sent. Repeating this action resends it and expires the previous link." };
	}
}
