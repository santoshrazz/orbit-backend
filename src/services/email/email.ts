import axios from "axios";
import Joi from "joi";
import { getResendConfiguration } from "../../config/resend";
import AppError from "../../utils/errorHandler";
import { logger } from "../../utils/logger";
import { statusCodes } from "../../utils/status-codes";

export type TransactionalEmail = {
	to: string | string[];
	subject: string;
	html?: string;
	text?: string;
	/** Reuse the business event's key when retrying the same message. */
	idempotencyKey: string;
};

const address = Joi.string().email({ tlds: { allow: false } });
const messageSchema = Joi.object({
	to: Joi.alternatives().try(address, Joi.array().items(address).min(1).max(50)).required(),
	subject: Joi.string().max(998).pattern(/[\r\n]/, { invert: true }).required(),
	html: Joi.string(),
	text: Joi.string(),
	idempotencyKey: Joi.string().max(256).pattern(/[\r\n]/, { invert: true }).required(),
}).or("html", "text");

/** Internal provider service. Feature controllers invoke their owning business service first. */
export class Email {
	async send(message: TransactionalEmail): Promise<{ id: string }> {
		if (messageSchema.validate(message).error) {
			throw new AppError(statusCodes.BAD_REQUEST, "Invalid transactional email message.");
		}
		const { apiKey, from, replyTo } = getResendConfiguration();
		try {
			const { data } = await axios.post<{ id: string }>("https://api.resend.com/emails", {
				from: `OrbitHR <${from}>`,
				to: Array.isArray(message.to) ? message.to : [message.to],
				subject: message.subject,
				...(message.html !== undefined && { html: message.html }),
				...(message.text !== undefined && { text: message.text }),
				...(replyTo && { reply_to: replyTo }),
			}, {
				timeout: 10000,
				maxRedirects: 0,
				headers: {
					Authorization: `Bearer ${apiKey}`,
					"Content-Type": "application/json",
					"Idempotency-Key": message.idempotencyKey,
				},
			});
			if (typeof data?.id !== "string" || !data.id) throw new Error("Missing provider message identifier");
			return { id: data.id };
		} catch (error) {
			// Do not log Axios errors: they can contain credentials, recipients and message bodies.
			logger.error({ provider: "resend", status: axios.isAxiosError(error) ? error.response?.status : undefined }, "Transactional email request failed");
			throw new AppError(statusCodes.SERVICE_UNAVAILABLE, "Transactional email could not be sent.");
		}
	}
}
