import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  APP_URL: z.string().default('http://localhost:4000'),
  TRUST_PROXY: z.coerce.number().default(1),
  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: z.coerce.number().default(3306),
  DB_NAME: z.string().default('onlinebanocrm'),
  DB_USER: z.string().default('obcrm'),
  DB_PASS: z.string().default('obcrm_dev_pass'),
  JWT_SECRET: z.string().min(32).default('dev-only-secret-change-me-32-chars-minimum!!'),
  ACCESS_TTL_MIN: z.coerce.number().default(15),
  REFRESH_TTL_DAYS: z.coerce.number().default(30),
  COOKIE_DOMAIN: z.string().optional(),
  // 'none' required when app runs inside a cross-site iframe (secure preview); production default: lax
  COOKIE_SAMESITE: z.enum(['lax', 'none']).default('lax'),
  COOKIE_SECURE: z.coerce.boolean().default(false),
  FRAME_ANCESTORS: z.string().default("'none'"),
  TOKEN_ENC_KEY: z.string().length(64).default('0'.repeat(64)), // 32-byte hex, AES-256-GCM
  TOKEN_ENC_KEY_VERSION: z.coerce.number().default(1),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().default('OnlineBanoCRM <no-reply@onlinebano.local>'),
  META_APP_SECRET: z.string().optional(),
  META_VERIFY_TOKEN: z.string().default('obcrm-meta-verify'),
  WHATSAPP_VERIFY_TOKEN: z.string().default('obcrm-wa-verify'),
  CAPTURE_RATE_PER_MIN: z.coerce.number().default(30),
  LOGIN_RATE_PER_MIN: z.coerce.number().default(10),
  LOG_LEVEL: z.string().default('info'),
  CRON_NET_SECRET: z.string().default('dev-cron-net-secret'),
  FEATURE_SOCKETS: z.coerce.boolean().default(false),
  FEATURE_IMAP: z.coerce.boolean().default(true),
  FEATURE_INDIAMART: z.coerce.boolean().default(true),
  WORKERS_ENABLED: z.coerce.boolean().default(true),
  WEB_DIST: z.string().default('../web/dist'),
  SEED_DEMO: z.coerce.boolean().default(false),
});

export type Config = z.infer<typeof envSchema>;

let cached: Config | null = null;
export function config(): Config {
  if (!cached) {
    const parsed = envSchema.safeParse(process.env);
    if (!parsed.success) {
      // eslint-disable-next-line no-console
      console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
      throw new Error('Invalid environment configuration');
    }
    cached = parsed.data;
  }
  return cached;
}
export function resetConfigForTest(): void { cached = null; }
