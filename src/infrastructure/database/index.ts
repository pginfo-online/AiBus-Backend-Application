import { PrismaClient } from '@prisma/client';
import { env } from '../../config/env';
import { logger } from '../logger';

// ---------------------------------------------------------------------------
// Prisma client — singleton with logging and connection lifecycle
// ---------------------------------------------------------------------------

const prismaLogger = logger.child({ module: 'prisma' });

let prisma: PrismaClient;

function buildPrismaDatasourceUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const isSupabasePooler = parsed.hostname.endsWith('.pooler.supabase.com');

    // Session poolers (port 5432) cap concurrent clients and are not the
    // recommended runtime mode for serverless or repeatedly spawning workers.
    // Use Supabase's transaction pooler (port 6543) and PgBouncer mode.
    if (isSupabasePooler && parsed.port === '5432') {
      parsed.port = '6543';
      parsed.searchParams.set('pgbouncer', 'true');
    }

    if (isSupabasePooler && parsed.port === '6543') {
      parsed.searchParams.set('pgbouncer', 'true');
    }

    const poolMax = isSupabasePooler
      ? Math.min(env.DATABASE_POOL_MAX, 5)
      : env.DATABASE_POOL_MAX;

    // Configure connection limit if not explicitly set in DATABASE_URL
    if (!parsed.searchParams.has('connection_limit')) {
      parsed.searchParams.set('connection_limit', String(poolMax));
    }
    // Configure pool timeout (seconds) if not set
    if (!parsed.searchParams.has('pool_timeout')) {
      parsed.searchParams.set('pool_timeout', '10');
    }
    // Configure connect timeout (seconds) if not set
    if (!parsed.searchParams.has('connect_timeout')) {
      parsed.searchParams.set('connect_timeout', '15');
    }
    return parsed.toString();
  } catch {
    // If URL parsing fails, fallback to rawUrl
    return rawUrl;
  }
}

function createPrismaClient(): PrismaClient {
  const datasourceUrl = buildPrismaDatasourceUrl(env.DATABASE_URL);
  const enableQueryEvents = env.NODE_ENV !== 'production' || env.LOG_LEVEL === 'debug' || env.LOG_LEVEL === 'trace';
  const client = new PrismaClient({
    datasourceUrl,
    log: [
      ...(enableQueryEvents ? [{ level: 'query' as const, emit: 'event' as const }] : []),
      { level: 'error', emit: 'event' },
      { level: 'warn', emit: 'event' },
    ],
  });

  if (enableQueryEvents) {
    client.$on('query', (e) => {
      if (e.duration > 500) {
        prismaLogger.warn(
          { duration: e.duration, query: e.query },
          'Slow query detected'
        );
      } else {
        prismaLogger.trace(
          { duration: e.duration, query: e.query },
          'Query executed'
        );
      }
    });
  }

  client.$on('error', (e) => {
    prismaLogger.error({ target: e.target, ...(env.NODE_ENV !== "production" && {message: e.message}) }, 'Prisma error');
  });

  client.$on('warn', (e) => {
    prismaLogger.warn({ target: e.target, ...(env.NODE_ENV !== "production" && {message: e.message}) }, 'Prisma warning');
  });

  return client;
}

export function getPrismaClient(): PrismaClient {
  if (!prisma) {
    prisma = createPrismaClient();
  }
  return prisma;
}

export async function connectDatabase(maxRetries = 5, retryDelayMs = 1500): Promise<void> {
  const client = getPrismaClient();
  let attempt = 0;

  while (attempt < maxRetries) {
    attempt++;
    try {
      await client.$connect();
      // Verify connectivity with a quick query
      await client.$queryRaw`SELECT 1`;
      prismaLogger.info({ attempt }, 'Database connected and query verified successfully');
      return;
    } catch (error: any) {
      prismaLogger.warn(
        { attempt, maxRetries, err: error.message },
        `Database connection attempt ${attempt}/${maxRetries} failed`
      );
      if (attempt >= maxRetries) {
        prismaLogger.fatal({ err: error }, 'Exhausted database connection retries (5 attempts)');
        throw error;
      }
      const backoff = retryDelayMs * Math.pow(1.5, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, backoff));
    }
  }
}

export async function disconnectDatabase(timeoutMs = 5000): Promise<void> {
  if (prisma) {
    try {
      const client = prisma;
      const disconnectPromise = client.$disconnect();
      const timeoutPromise = new Promise((resolve) => setTimeout(resolve, timeoutMs));
      await Promise.race([disconnectPromise, timeoutPromise]);
      prismaLogger.info('Database disconnected cleanly');
    } catch (err) {
      prismaLogger.error({ err }, 'Error disconnecting database');
    }
  }
}

/**
 * Health check — execute a simple query to verify connectivity with timeout.
 */
export async function checkDatabaseHealth(timeoutMs = 3000): Promise<boolean> {
  try {
    const client = getPrismaClient();
    const queryPromise = client.$queryRaw`SELECT 1`;
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Database health check query timed out')), timeoutMs)
    );
    await Promise.race([queryPromise, timeoutPromise]);
    return true;
  } catch (err: any) {
    prismaLogger.warn({ err: err.message }, 'Database health check failed');
    return false;
  }
}

export { PrismaClient };
