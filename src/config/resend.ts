import AppError from "../utils/errorHandler";
import { statusCodes } from "../utils/status-codes";

/** Resolve credentials lazily: local API startup does not require email provisioning. */
export const getResendConfiguration = () => {
	const apiKey = process.env.RESEND_API_KEY?.trim();
	const from = process.env.RESEND_FROM_EMAIL?.trim();
	if (!apiKey || !from) {
		throw new AppError(statusCodes.SERVICE_UNAVAILABLE, "Transactional email is not configured.");
	}
	return { apiKey, from, replyTo: process.env.RESEND_REPLY_TO?.trim() || undefined };
};
