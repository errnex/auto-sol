import pino from "pino";
import { env } from "./env.js";

export const logger = pino({
  level: env.LOG_LEVEL,
  transport:
    env.NODE_ENV === "development"
      ? {
          target: "pino-pretty",
          options: {
            colorize: true,
            translateTime: "SYS:standard",
            ignore: "pid,hostname"
          }
        }
      : undefined,
  redact: {
    paths: [
      "PRIVATE_KEY",
      "privateKey",
      "config.PRIVATE_KEY",
      "headers.authorization",
      "headers.Authorization",
      "headers.x-api-key",
      "apiKey",
      "*.apiKey"
    ],
    censor: "[redacted]"
  }
});
