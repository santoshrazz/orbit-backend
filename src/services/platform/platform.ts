import Joi from "joi";
import { QueryTypes } from "sequelize";
import { sequelize } from "../../config/db";
import type { Principal } from "../auth";
import { Auth } from "../auth";
import { opaqueToken, tokenHash } from "../auth/crypto";
import AppError from "../../utils/errorHandler";
import { logger } from "../../utils/logger";

const uuid = Joi.string().guid();
const name = Joi.string().trim().min(1).max(120);
const email = Joi.string().trim().lowercase().email({ tlds: { allow: false } }).max(254);
const reserved = ["app","admin","api","www","auth","mail","support"];
const timezone = Joi.string().max(100).custom((value,helpers) => { try { new Intl.DateTimeFormat("en",{ timeZone: value }); return value; } catch { return helpers.error("any.invalid"); } });
const paging = { page: Joi.number().integer().min(1).max(100000).default(1), pageSize: Joi.number().integer().min(1).max(100).default(20), search: Joi.string().trim().max(120).allow("").default("") };
const schemas: Record<string,Joi.ObjectSchema> = {
	overview: Joi.object({}),
	organizations: Joi.object({ ...paging, status: Joi.string().valid("trial","active","suspended").allow(""), planId: uuid.allow("") }),
	organization_create: Joi.object({ requestId: uuid.required(), name: name.required(), slug: Joi.string().trim().lowercase().pattern(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/).invalid(...reserved).required(), city: name.required(), planId: uuid.required(), timezone: timezone.default("Asia/Kolkata"), trialDays: Joi.number().integer().min(1).max(90).default(14), adminName: name.required(), adminEmail: email.required(), departments: Joi.array().items(name).unique((a:string,b:string) => a.toLowerCase()===b.toLowerCase()).min(1).max(20).default(["Engineering","Sales","Operations","People","Finance"]) }),
	organization_update: Joi.object({ id: uuid.required(), name: name.required(), city: name.required(), planId: uuid.required(), timezone: timezone.required(), trialEndsAt: Joi.string().isoDate() }),
	organization_status: Joi.object({ id: uuid.required(), status: Joi.string().valid("trial","active","suspended").required() }),
	users: Joi.object({ ...paging, status: Joi.string().valid("invited","active","disabled").allow(""), role: Joi.string().valid("super_admin","admin","hr","employee").allow(""), tenantId: uuid.allow("") }),
	user_invite: Joi.object({ email: email.required(), name: name.required(), role: Joi.string().valid("super_admin","admin","hr","employee").required(), tenantId: Joi.when("role",{ is:"super_admin",then:Joi.forbidden(),otherwise:uuid.required() }) }),
	user_status: Joi.object({ id: uuid.required(), status: Joi.string().valid("active","disabled").required() }),
	plans: Joi.object({ ...paging, status: Joi.string().valid("active","inactive").allow("") }),
	plan_save: Joi.object({ id: uuid, key: Joi.when("id",{ is:Joi.exist(),then:Joi.forbidden(),otherwise:Joi.string().pattern(/^[a-z][a-z0-9_]{1,39}$/).required() }), name: name.required(), active: Joi.boolean().required(), monthlyPricePaise: Joi.number().integer().min(0).max(Number.MAX_SAFE_INTEGER).allow(null).required(), version: Joi.when("id",{ is:Joi.exist(),then:Joi.number().integer().min(1).required(),otherwise:Joi.forbidden() }), modules: Joi.array().items(Joi.string().valid("employees","attendance","leave","payroll","salary","payslips","compliance","onboarding","reports")).unique().required() }),
	plan_module: Joi.object({ id: uuid.required(), module: Joi.string().valid("employees","attendance","leave","payroll","salary","payslips","compliance","onboarding","reports").required(), enabled: Joi.boolean().required(), version: Joi.number().integer().min(1).required() }),
	audit: Joi.object({ ...paging, action: Joi.string().pattern(/^platform\.[a-z_]+$/).allow(""), actorId: uuid.allow(""), from: Joi.string().isoDate().allow(""), to: Joi.string().isoDate().allow("") }),
	settings: Joi.object({}),
	settings_save: Joi.object({ minimumPasswordLength: Joi.number().integer().min(12).max(128).required(), sessionTimeoutMinutes: Joi.number().integer().min(5).max(480).required(), maintenanceMode: Joi.boolean().required() }),
};

type CommandResult = Record<string,unknown> & { error?: { status:number; message:string }; email?:string; slug?:string|null; replayed?:boolean };
export class Platform {
	async execute(operation: string, input: unknown, user: Principal): Promise<CommandResult> {
		if (user.panel!=="super_admin" || user.tenantId) throw new AppError(403,"Super Admin access is required.");
		const schema=schemas[operation];
		if (!schema) throw new AppError(400,"Unsupported platform action.");
		const { value,error }=schema.required().validate(input,{ abortEarly:true });
		if (error) throw new AppError(400,`Check ${error.details[0]?.path.join(".") || "the supplied fields"}.`);
		if (operation==="audit" && value.from && value.to && new Date(value.from)>new Date(value.to)) throw new AppError(400,"The end date must follow the start date.");
		const token=["organization_create","user_invite"].includes(operation) ? opaqueToken() : undefined;
		let result: CommandResult;
		try {
			const [row]=await sequelize.query<{ result:CommandResult }>("SELECT orbithr.platform_command($operation,$actor::uuid,$session::uuid,$args::jsonb) AS result",{
				bind:{ operation,actor:user.id,session:user.sid,args:JSON.stringify({ ...value,...(operation==="organization_create" && { requestFingerprint:tokenHash(JSON.stringify(value)) }),...(token && { inviteHash:tokenHash(token) }) }) },type:QueryTypes.SELECT,
			}); result=row.result;
		} catch { logger.error({ operation },"Platform storage operation failed"); throw new AppError(503,"Platform administration is temporarily unavailable."); }
		if (result.error) throw new AppError(result.error.status,result.error.message);
		if (token && result.email && !result.replayed) {
			try {
				await new Auth().sendInvitationLink(result.email,result.slug ?? null,token);
				return { ...result,email:undefined,message:"Invitation sent.",emailDelivery:"sent" };
			} catch {
				// Provisioning has committed. Return a recoverable delivery state rather than prompting a duplicate create.
				return { ...result,email:undefined,message:"Saved, but email delivery failed. Resend the invitation from Platform users.",emailDelivery:"failed" };
			}
		}
		if (result.replayed) return { ...result,message:"Organization already saved for this request. Use Platform users to resend its Admin invitation if needed." };
		return result;
	}
}
