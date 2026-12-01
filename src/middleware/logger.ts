import { randomUUID } from "node:crypto";
import pinoHttp from "pino-http";
import type { Request, Response, NextFunction } from "express";
import { logger } from "../utils";

const requestLogger = pinoHttp({
	logger,
	genReqId(req, res) {
		const existingId = (req as Request & { id?: string }).id ?? req.headers["x-request-id"];
		if (existingId) {
			return existingId;
		}
		const id = randomUUID();
		res.setHeader("X-Request-Id", id);
		return id;
	},
	wrapSerializers: true,
	customLogLevel(_req, res, err) {
		if (res.statusCode >= 400 && res.statusCode < 500) {
			return "warn";
		}
		if (res.statusCode >= 500 || err) {
			return "error";
		}
		if (res.statusCode >= 300 && res.statusCode < 400) {
			return "silent";
		}
		return "info";
	},
	customSuccessMessage(req, res) {
		const { method, path } = req as Request;
		if (res.statusCode === 404) {
			return `${method} ${path} resource not found`;
		}
		return `${method} ${path} ${res.statusCode} completed`;
	},
	customReceivedMessage(req) {
		const { method, path } = req as Request;
		return `request received: ${method} ${path}`;
	},
	customErrorMessage(req, res) {
		const { method, path } = req as Request;
		return `${method} ${path} request errored with status code: ${res.statusCode}`;
	},
	customAttributeKeys: { req: "request", res: "response", err: "error" },
	serializers: {
		req(req) { return { id: req.id, method: req.method, url: String(req.url || "").split("?")[0] }; },
		res(res) { return { statusCode: res.statusCode }; },
	},
	customProps(req) {
		const expressReq = req as Request & { id?: string };
		return {
			requestId: expressReq.id,
			userId: expressReq.user?.id,
		};
	},
});

const loggerMiddleware = (req: Request, res: Response, next: NextFunction): void => {
	requestLogger(req, res);
	next();
};

export { loggerMiddleware };
