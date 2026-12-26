import { z } from 'zod';
import dotenv from 'dotenv';
import path from 'path';

// Load .env file from project root
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

// ---------------------------------------------------------------------------
// Environment schema — validated at startup; crash fast on invalid config
// ---------------------------------------------------------------------------
const envSchema = z.object({
  // Application
  NODE_ENV: z.enum(['development', 'staging', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
  API_VERSION: z.string().default('v1'),
  APP_NAME: z.string().default('aibus-backend'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  // CORS
  CORS_ORIGINS: z.string().default('http://localhost:3000'),

  // JWT
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_ACCESS_EXPIRY: z.string().default('15m'),
  JWT_REFRESH_EXPIRY: z.string().default('7d'),
  JWT_ISSUER: z.string().default('aibus'),

  // Database — Supabase PostgreSQL
  DATABASE_URL: z
    .string()
    .min(1)
    .refine(
      (url) => url.startsWith('postgresql://') || url.startsWith('postgres://'),
      { message: 'DATABASE_URL must be a valid PostgreSQL connection URL starting with postgres:// or postgresql://' }
    ),
  DATABASE_POOL_MIN: z.coerce.number().int().nonnegative().default(2),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),

  // Redis
  REDIS_URL: z.string().default('redis://localhost:6379'),
  REDIS_PASSWORD: z.string().optional(),
  REDIS_TLS: z.preprocess((value) => {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') return value.toLowerCase() === 'true';
    return false;
  }, z.boolean().default(false)),
  REDIS_KEY_PREFIX: z.string().default('aibus:'),

  // BullMQ
  BULL_PREFIX: z.string().default('bull'),

  // GDS Provider
  GDS_PARTNER_BASE_URL: z.string().url().default('https://partnerapi.iamgds.com'),
  GDS_TRANSACTION_BASE_URL: z.string().url().default('https://partnertranapi.iamgds.com'),
  GDS_CLIENT_ID: z.coerce.number().int().positive(),
  GDS_CLIENT_SECRET: z.string().min(1),
  GDS_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
  GDS_CONNECT_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),


  // Credentials are sent only to the two official PG origins.
  CASHFREE_URL: z.enum(['https://sandbox.cashfree.com', 'https://api.cashfree.com']).default('https://sandbox.cashfree.com'),
  CASHFREE_API_VERSION: z.enum(['2025-01-01', '2026-01-01']).default('2025-01-01'),
  CASHFREE_CLIENT_ID: z.string().trim().optional(),
  CASHFREE_CLIENT_SECRET: z.string().trim().optional(),
  CASHFREE_NOTIFY_URL: z.union([z.literal(''), z.string().url().startsWith('https://')]).optional(),
  CASHFREE_RETURN_URL: z.union([z.literal(''), z.string().url()]).optional(),
  CASHFREE_TERMINAL_ID: z.coerce.number().int().positive().optional(),
  CASHFREE_TERMINAL_PHONE: z.string().trim().regex(/^\d{10}$/).optional(),

  // Payment Orchestration & Smart Routing Defaults
  PAYMENT_HOLD_CUTOFF_SECONDS: z.coerce.number().int().positive().default(90), // 90s cutoff before hold expiry

  // Cloudinary
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),

  // Email (Resend)
  RESEND_API_KEY: z.string().optional(),
  RESEND_FROM_EMAIL: z.string().email().default('otp@pginfo.online'),

  // SMS Gateway (Dreamz Technology DLT)
  SMS_GATEWAY_URL: z.string().url().default('https://sms.example.com/smsstatuswithid.aspx'),
  SMS_GATEWAY_MOBILE: z.string().default(''),
  SMS_GATEWAY_PASSWORD: z.string().default(''),
  SMS_GATEWAY_APIKEY: z.string().default(''),
  SMS_GATEWAY_PEID: z.string().default('1701176380063580392'),
  SMS_GATEWAY_TEMPLATE_ID: z.string().default('1777179197804384361'),
  SMS_GATEWAY_SENDER_ID: z.string().default('PGINF'),
  SMS_DEFAULT_APP_HASH: z.string().default('AbCdEfGhIjK'),
  OTP_EXPIRY_SECONDS: z.coerce.number().int().positive().default(300), // 5 minutes
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().positive().default(30),
  OTP_LENGTH: z.coerce.number().int().min(4).max(6).default(6),
  SMS_SIMULATE: z.preprocess((val) => {
    if (typeof val === 'boolean') return val;
    if (typeof val === 'string') return val.toLowerCase() === 'true';
    return false;
  }, z.boolean().default(false)),
  SMS_ALLOW_INSECURE_HTTP: z.preprocess((val) => {
    if (typeof val === 'boolean') return val;
    if (typeof val === 'string') return val.toLowerCase() === 'true';
    return false;
  }, z.boolean().default(false)),

  // Rate limiting
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(100),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000), // 15 min
  AUTH_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(10),

  // Security
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),
  REQUEST_BODY_LIMIT: z.string().default('1mb'),

  // Seat Hold
  SEAT_HOLD_TTL_SECONDS: z.coerce.number().int().positive().default(600), // 10 minutes
  SEAT_LOCK_TTL_SECONDS: z.coerce.number().int().positive().default(30),

  // Graceful Shutdown
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
});

export type Env = z.infer<typeof envSchema>;

// ---------------------------------------------------------------------------
// Parse and validate — will throw at startup if config is invalid
// ---------------------------------------------------------------------------
function loadEnv(): Env {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const formatted = result.error.format();
    console.error('❌ Invalid environment configuration:');
    console.error(JSON.stringify(formatted, null, 2));
    process.exit(1);
  }

  const config = result.data;
  if (
    config.CASHFREE_URL === 'https://api.cashfree.com' &&
    config.CASHFREE_RETURN_URL &&
    !config.CASHFREE_RETURN_URL.startsWith('https://')
  ) {
    throw new Error(
      'Live Cashfree (https://api.cashfree.com) requires an https:// CASHFREE_RETURN_URL (or leave it empty / use sandbox.cashfree.com for http://localhost)',
    );
  }
  if (config.NODE_ENV === 'production' &&
      (config.CASHFREE_URL !== 'https://api.cashfree.com' || !config.CASHFREE_CLIENT_ID ||
       !config.CASHFREE_CLIENT_SECRET || !config.CASHFREE_NOTIFY_URL ||
       !config.CASHFREE_RETURN_URL?.startsWith('https://'))) {
    throw new Error('Production requires live Cashfree credentials and HTTPS notify and return URLs');
  }
  if (config.NODE_ENV === 'production' && (
    config.JWT_ACCESS_SECRET === config.JWT_REFRESH_SECRET ||
    [config.JWT_ACCESS_SECRET,config.JWT_REFRESH_SECRET].some(key => key.startsWith('REPLACE_')) ||
    (!config.SMS_ALLOW_INSECURE_HTTP && !config.SMS_GATEWAY_URL.startsWith('https://')) ||
    [config.SMS_GATEWAY_URL,config.CASHFREE_NOTIFY_URL,config.CASHFREE_RETURN_URL].some(url => url && /(^|\.)example\.com$/.test(new URL(url).hostname))
  )) throw new Error('Production requires distinct JWT secrets, HTTPS SMS (unless SMS_ALLOW_INSECURE_HTTP=true) and configured callback endpoints');
  return config;
}

export const env = loadEnv();

// ---------------------------------------------------------------------------
// Derived configuration helpers
// ---------------------------------------------------------------------------
export const isProduction = env.NODE_ENV === 'production';
export const isDevelopment = env.NODE_ENV === 'development';
export const isTest = env.NODE_ENV === 'test';
