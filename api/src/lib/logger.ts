import pino from 'pino';
import { config } from '../config.js';

export const logger = pino({
  level: config().LOG_LEVEL,
  base: { service: 'obcrm-api' },
  redact: ['req.headers.cookie', 'req.headers.authorization', 'password', 'token', '*.password', '*.token'],
  timestamp: pino.stdTimeFunctions.isoTime,
});
