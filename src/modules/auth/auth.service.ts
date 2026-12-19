import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import ms, { StringValue } from 'ms';
import { v4 as uuidv4 } from 'uuid';
import { env, isProduction, isTest } from '../../config/env';
import { getPrismaClient } from '../../infrastructure/database';
import { getRedisClient, isRedisAvailable } from '../../infrastructure/redis';
import { dreamzSmsProvider } from '../../providers/sms';
import {
  AppError,
  AuthenticationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../shared/errors';
import { RegisterInput, LoginInput, SendOtpInput, VerifyOtpInput } from './auth.validation';
import { UserRole, UserStatus } from '@prisma/client';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number; // in seconds
}

interface StoredOtpData {
  hash: string;
  attempts: number;
  createdAt: number;
  expiresAt: number;
}

export class AuthService {
  private static instance: AuthService;
  private inflightRefreshes = new Map<string, Promise<AuthTokens>>();

  private constructor() {}

  public static getInstance(): AuthService {
    if (!AuthService.instance) {
      AuthService.instance = new AuthService();
    }
    return AuthService.instance;
  }

  public async register(input: RegisterInput): Promise<{ user: any; tokens: AuthTokens }> {
    const prisma = getPrismaClient();

    // 1. Check if email already registered
    const existing = await prisma.user.findUnique({
      where: { email: input.email },
    });
    if (existing) {
      throw new ConflictError('An account with this email already exists');
    }

    // 2. Hash password
    const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);

    // 3. Create user
    const user = await prisma.user.create({
      data: {
        email: input.email,
        passwordHash,
        firstName: input.firstName,
        lastName: input.lastName,
        phone: input.phone,
        role: UserRole.CUSTOMER,
        status: UserStatus.ACTIVE,
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        role: true,
        status: true,
        walletBalance: true,
        createdAt: true,
      },
    });

    // 4. Generate tokens
    const tokens = await this.generateTokenPair(user.id, user.role);

    return { user, tokens };
  }

  public async login(input: LoginInput, deviceInfo?: string, ipAddress?: string): Promise<{ user: any; tokens: AuthTokens }> {
    const prisma = getPrismaClient();

    // 1. Find user by email
    const user = await prisma.user.findUnique({
      where: { email: input.email },
    });

    if (!user) {
      throw new AuthenticationError('Invalid email or password');
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new AuthenticationError('Your account is suspended or inactive');
    }

    // 2. Verify password
    const passwordValid = await bcrypt.compare(input.password, user.passwordHash);
    if (!passwordValid) {
      throw new AuthenticationError('Invalid email or password');
    }

    // 3. Issue token pair
    const tokens = await this.generateTokenPair(user.id, user.role, undefined, deviceInfo, ipAddress);

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        phone: user.phone,
        role: user.role,
        status: user.status,
        walletBalance: user.walletBalance,
        createdAt: user.createdAt,
      },
      tokens,
    };
  }

  public async refreshTokens(rawRefreshToken: string, deviceInfo?: string, ipAddress?: string): Promise<AuthTokens> {
    if (!rawRefreshToken || typeof rawRefreshToken !== 'string') {
      throw new AuthenticationError('Refresh token is required');
    }
    const tokenHash = this.hashToken(rawRefreshToken);
    const existing = this.inflightRefreshes.get(tokenHash);
    if (existing) {
      return existing;
    }

    const promise = this.executeRefreshTokens(rawRefreshToken, tokenHash, deviceInfo, ipAddress).finally(() => {
      this.inflightRefreshes.delete(tokenHash);
    });
    this.inflightRefreshes.set(tokenHash, promise);
    return promise;
  }

  private async executeRefreshTokens(
    rawRefreshToken: string,
    tokenHash: string,
    deviceInfo?: string,
    ipAddress?: string
  ): Promise<AuthTokens> {
    const prisma = getPrismaClient();

    // 1. Verify refresh token signature and issuer
    try {
      jwt.verify(rawRefreshToken, env.JWT_REFRESH_SECRET, {
        issuer: env.JWT_ISSUER,
        algorithms: ['HS256'],
      });
    } catch {
      throw new AuthenticationError('Invalid or expired refresh token');
    }

    // 2. Lookup token in database
    const tokenRecord = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!tokenRecord) {
      throw new AuthenticationError('Refresh token not found');
    }

    // 3. Check for reuse attack: if token was already revoked, check short cluster grace window first
    if (tokenRecord.revokedAt) {
      if (isRedisAvailable()) {
        try {
          const graceRaw = await getRedisClient().get(`refresh:grace:${tokenHash}`);
          if (graceRaw) {
            return JSON.parse(graceRaw) as AuthTokens;
          }
        } catch {
          // Fall through to strict reuse handling
        }
      }
      await prisma.refreshToken.updateMany({
        where: { familyId: tokenRecord.familyId },
        data: { revokedAt: new Date() },
      });
      throw new AuthenticationError('Session invalidated due to token reuse. Please log in again.');
    }

    // 4. Check if token has expired
    if (new Date() > tokenRecord.expiresAt) {
      throw new AuthenticationError('Refresh token expired');
    }

    if (tokenRecord.user.status !== UserStatus.ACTIVE) {
      throw new AuthenticationError('Account is not active');
    }

    // 5. Revoke the used refresh token atomically (Token Rotation)
    const rotated = await prisma.refreshToken.updateMany({
      where: { id: tokenRecord.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!rotated.count) {
      throw new AuthenticationError('Refresh token already used. Please log in again.');
    }

    // 6. Generate next token in the same token family and cache briefly for multi-worker concurrency
    const nextTokens = await this.generateTokenPair(tokenRecord.userId, tokenRecord.user.role, tokenRecord.familyId, deviceInfo, ipAddress);
    if (isRedisAvailable()) {
      try {
        await getRedisClient().set(`refresh:grace:${tokenHash}`, JSON.stringify(nextTokens), 'EX', 5);
      } catch {
        // Non-fatal
      }
    }
    return nextTokens;
  }

  public async logout(rawRefreshToken: string): Promise<void> {
    const tokenHash = this.hashToken(rawRefreshToken);
    const prisma = getPrismaClient();

    await prisma.refreshToken.updateMany({
      where: { tokenHash },
      data: { revokedAt: new Date() },
    });
  }

  private async generateTokenPair(
    userId: string,
    role: UserRole,
    familyId?: string,
    deviceInfo?: string,
    ipAddress?: string
  ): Promise<AuthTokens> {
    const prisma = getPrismaClient();
    const tokenFamily = familyId || uuidv4();
    const tokenId = uuidv4();

    // Access token (15 mins)
    const accessToken = jwt.sign(
      { sub: userId, role, tokenId },
      env.JWT_ACCESS_SECRET,
      { expiresIn: env.JWT_ACCESS_EXPIRY, issuer: env.JWT_ISSUER } as jwt.SignOptions
    );

    // Refresh token (7 days)
    const refreshToken = jwt.sign(
      { sub: userId, familyId: tokenFamily, tokenId },
      env.JWT_REFRESH_SECRET,
      { expiresIn: env.JWT_REFRESH_EXPIRY, issuer: env.JWT_ISSUER } as jwt.SignOptions
    );

    const tokenHash = this.hashToken(refreshToken);
    const refreshTtlMs = ms(env.JWT_REFRESH_EXPIRY as StringValue) || 7 * 24 * 60 * 60 * 1000;
    const accessTtlMs = ms(env.JWT_ACCESS_EXPIRY as StringValue) || 15 * 60 * 1000;
    const expiresAt = new Date(Date.now() + refreshTtlMs);

    // Persist refresh token
    await prisma.refreshToken.create({
      data: {
        userId,
        tokenHash,
        familyId: tokenFamily,
        expiresAt,
        deviceInfo,
        ipAddress,
      },
    });

    return {
      accessToken,
      refreshToken,
      expiresIn: Math.floor(accessTtlMs / 1000),
    };
  }

  private memoryOtpStore = new Map<string, StoredOtpData>();
  private memoryCooldownStore = new Map<string, number>();
  private memoryCountStore = new Map<string, { count: number; resetAt: number }>();

  private otpStorageUnavailable(cause?: Error): AppError {
    return new AppError({
      code: 'OTP_STORAGE_UNAVAILABLE',
      message: 'OTP verification is temporarily unavailable. Please try again shortly.',
      statusCode: 503,
      cause,
    });
  }

  private requireSharedOtpStorage(): void {
    if (isProduction && !isRedisAvailable()) {
      throw this.otpStorageUnavailable();
    }
  }

  private hashOtp(phone: string, otp: string): string {
    return crypto
      .createHmac('sha256', env.JWT_ACCESS_SECRET)
      .update(`${phone}:${otp}`)
      .digest('hex');
  }

  private verifyHash(expectedHash: string, providedHash: string): boolean {
    try {
      const a = Buffer.from(expectedHash, 'hex');
      const b = Buffer.from(providedHash, 'hex');
      if (a.length !== b.length) return false;
      return crypto.timingSafeEqual(a, b);
    } catch {
      return false;
    }
  }

  private generateNumericOtp(length: number): string {
    const min = Math.pow(10, length - 1);
    const max = Math.pow(10, length);
    return crypto.randomInt(min, max).toString();
  }

  private async getOtpRecord(phone: string): Promise<StoredOtpData | null> {
    if (isRedisAvailable()) {
      try {
        const redis = getRedisClient();
        const raw = await redis.get(`otp:${phone}`);
        if (!raw) return null;
        return JSON.parse(raw) as StoredOtpData;
      } catch (error) {
        if (isProduction) {
          throw this.otpStorageUnavailable(error instanceof Error ? error : undefined);
        }
      }
    }
    if (isProduction) throw this.otpStorageUnavailable();
    const mem = this.memoryOtpStore.get(phone);
    if (!mem) return null;
    if (Date.now() > mem.expiresAt) {
      this.memoryOtpStore.delete(phone);
      return null;
    }
    return mem;
  }

  private async saveOtpRecord(phone: string, record: StoredOtpData, ttlSeconds: number): Promise<void> {
    if (isRedisAvailable()) {
      try {
        const redis = getRedisClient();
        await redis.set(`otp:${phone}`, JSON.stringify(record), 'EX', ttlSeconds);
        return;
      } catch (error) {
        if (isProduction) {
          throw this.otpStorageUnavailable(error instanceof Error ? error : undefined);
        }
      }
    }
    if (isProduction) throw this.otpStorageUnavailable();
    this.memoryOtpStore.set(phone, record);
  }

  private async deleteOtpRecord(phone: string): Promise<void> {
    if (isRedisAvailable()) {
      try {
        const redis = getRedisClient();
        await redis.del(`otp:${phone}`);
        return;
      } catch (error) {
        if (isProduction) {
          throw this.otpStorageUnavailable(error instanceof Error ? error : undefined);
        }
      }
    }
    if (isProduction) throw this.otpStorageUnavailable();
    this.memoryOtpStore.delete(phone);
  }

  private async incrementOtpAttempts(phone: string, currentRecord: StoredOtpData): Promise<number> {
    if (isRedisAvailable()) {
      try {
        const redis = getRedisClient();
        const key = `otp:${phone}`;
        const lua = `
          local raw = redis.call("GET", KEYS[1])
          if not raw then return -1 end
          local rec = cjson.decode(raw)
          local attempts = (rec.attempts or 0) + 1
          rec.attempts = attempts
          local ttl = redis.call("TTL", KEYS[1])
          if attempts >= 5 then
            redis.call("DEL", KEYS[1])
          elseif ttl > 0 then
            redis.call("SET", KEYS[1], cjson.encode(rec), "EX", ttl)
          else
            redis.call("SET", KEYS[1], cjson.encode(rec), "EX", tonumber(ARGV[1]))
          end
          return attempts
        `;
        const ttlFallback = Math.max(1, Math.floor((currentRecord.expiresAt - Date.now()) / 1000));
        const res = Number(await redis.eval(lua, 1, key, String(ttlFallback)));
        if (res >= 0) return res;
        return 5;
      } catch (error) {
        if (isProduction) {
          throw this.otpStorageUnavailable(error instanceof Error ? error : undefined);
        }
      }
    }
    if (isProduction) throw this.otpStorageUnavailable();
    const updatedAttempts = currentRecord.attempts + 1;
    currentRecord.attempts = updatedAttempts;
    if (updatedAttempts >= 5) {
      this.memoryOtpStore.delete(phone);
    } else {
      this.memoryOtpStore.set(phone, currentRecord);
    }
    return updatedAttempts;
  }

  /**
   * Fast onboarding: Request OTP for a phone number
   */
  public async sendOtp(
    input: SendOtpInput,
    ipAddress?: string
  ): Promise<{
    phone: string;
    otpLength: number;
    expiresInSeconds: number;
    resendCooldownSeconds: number;
    debugOtp?: string;
  }> {
    this.requireSharedOtpStorage();
    const cleanPhone = input.phone.replace(/\D/g, '').slice(-10);

    // 1. Atomically reserve resend cooldown (prevents parallel SMS flooding)
    if (isRedisAvailable()) {
      try {
        const redis = getRedisClient();
        const cooldownKey = `otp:cooldown:${cleanPhone}`;
        const reserved = await redis.set(
          cooldownKey,
          '1',
          'EX',
          env.OTP_RESEND_COOLDOWN_SECONDS,
          'NX',
        );
        if (reserved !== 'OK') {
          const ttl = await redis.ttl(cooldownKey);
          throw new AppError({
            code: 'OTP_COOLDOWN',
            message: `Please wait ${ttl > 0 ? ttl : env.OTP_RESEND_COOLDOWN_SECONDS} seconds before requesting a new OTP`,
            statusCode: 429,
          });
        }
      } catch (err: any) {
        if (err instanceof AppError) throw err;
        if (isProduction) {
          throw this.otpStorageUnavailable(err instanceof Error ? err : undefined);
        }
      }
    } else {
      const cooldownUntil = this.memoryCooldownStore.get(cleanPhone);
      if (cooldownUntil && cooldownUntil > Date.now()) {
        const waitSec = Math.ceil((cooldownUntil - Date.now()) / 1000);
        throw new AppError({
          code: 'OTP_COOLDOWN',
          message: `Please wait ${waitSec} seconds before requesting a new OTP`,
          statusCode: 429,
        });
      }
      this.memoryCooldownStore.set(cleanPhone, Date.now() + env.OTP_RESEND_COOLDOWN_SECONDS * 1000);
    }

    // 2. Atomic rate limit: Max 5 OTP requests per hour per phone (INCR + EXPIRE in one Lua script)
    if (isRedisAvailable()) {
      try {
        const redis = getRedisClient();
        const hourlyKey = `otp:hourly:${cleanPhone}`;
        const count = Number(
          await redis.eval(
            `local c = redis.call("INCR", KEYS[1]); if c == 1 or redis.call("TTL", KEYS[1]) < 0 then redis.call("EXPIRE", KEYS[1], 3600) end; return c`,
            1,
            hourlyKey,
          ),
        );
        if (count > 5) {
          throw new AppError({
            code: 'OTP_RATE_LIMIT_EXCEEDED',
            message: 'Maximum OTP requests reached for this hour. Please try again later.',
            statusCode: 429,
          });
        }
      } catch (err: any) {
        if (err instanceof AppError) throw err;
        if (isProduction) {
          throw this.otpStorageUnavailable(err instanceof Error ? err : undefined);
        }
      }
    } else {
      const now = Date.now();
      const current = this.memoryCountStore.get(cleanPhone);
      if (!current || now > current.resetAt) {
        this.memoryCountStore.set(cleanPhone, { count: 1, resetAt: now + 3600 * 1000 });
      } else {
        if (current.count >= 5) {
          throw new AppError({
            code: 'OTP_RATE_LIMIT_EXCEEDED',
            message: 'Maximum OTP requests reached for this hour. Please try again later.',
            statusCode: 429,
          });
        }
        current.count += 1;
      }
    }

    // 3. Generate Cryptographically Secure Numeric OTP
    const otp = this.generateNumericOtp(env.OTP_LENGTH);
    const hash = this.hashOtp(cleanPhone, otp);
    const now = Date.now();
    const expiresAt = now + env.OTP_EXPIRY_SECONDS * 1000;

    const record: StoredOtpData = {
      hash,
      attempts: 0,
      createdAt: now,
      expiresAt,
    };

    // 4. Save to Redis / Fallback Store
    await this.saveOtpRecord(cleanPhone, record, env.OTP_EXPIRY_SECONDS);

    // 5. Dispatch SMS via Dreamz Provider
    try {
      await dreamzSmsProvider.sendOtp({
        to: cleanPhone,
        otp,
        appHash: input.appHash,
      });
    } catch (err) {
      // Release cooldown if SMS gateway failed so user can retry immediately
      if (isRedisAvailable()) {
        await getRedisClient().del(`otp:cooldown:${cleanPhone}`).catch(() => {});
      } else {
        this.memoryCooldownStore.delete(cleanPhone);
      }
      throw err;
    }

    return {
      phone: cleanPhone,
      otpLength: env.OTP_LENGTH,
      expiresInSeconds: env.OTP_EXPIRY_SECONDS,
      resendCooldownSeconds: env.OTP_RESEND_COOLDOWN_SECONDS,
      ...(isTest ? { debugOtp: otp } : {}),
    };
  }

  /**
   * Fast onboarding: Verify OTP and log in / auto-register user
   */
  public async verifyOtp(
    input: VerifyOtpInput,
    deviceInfo?: string,
    ipAddress?: string
  ): Promise<{ user: any; tokens: AuthTokens; isNewUser: boolean }> {
    this.requireSharedOtpStorage();
    const cleanPhone = input.phone.replace(/\D/g, '').slice(-10);

    // 1. Fetch OTP record
    const record = await this.getOtpRecord(cleanPhone);
    if (!record || Date.now() > record.expiresAt) {
      throw new AuthenticationError('OTP has expired or was not requested. Please request a new OTP.');
    }

    // 2. Check maximum verification attempts (max 5)
    if (record.attempts >= 5) {
      await this.deleteOtpRecord(cleanPhone);
      throw new AuthenticationError('Maximum verification attempts exceeded. Please request a new OTP.');
    }

    // 3. Verify OTP hash
    const computedHash = this.hashOtp(cleanPhone, input.otp.trim());
    const isValid = this.verifyHash(record.hash, computedHash);

    if (!isValid) {
      const updatedAttempts = await this.incrementOtpAttempts(cleanPhone, record);
      const remaining = Math.max(0, 5 - updatedAttempts);
      throw new AuthenticationError(
        `Invalid verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
      );
    }

    // 4. Invalidate OTP immediately upon successful verification
    await this.deleteOtpRecord(cleanPhone);

    const prisma = getPrismaClient();

    // 5. Lookup user by phone
    let user = await prisma.user.findFirst({
      where: { phone: cleanPhone },
    });
    let isNewUser = false;

    if (!user) {
      // Check if synthetic phone email already exists
      const syntheticEmail = `${cleanPhone}@mobile.aibus.app`;
      const existingEmailUser = await prisma.user.findUnique({
        where: { email: syntheticEmail },
      });

      if (existingEmailUser) {
        user = await prisma.user.update({
          where: { id: existingEmailUser.id },
          data: {
            phone: cleanPhone,
            phoneVerified: true,
            status: UserStatus.ACTIVE,
          },
        });
      } else {
        isNewUser = true;
        const randomPassword = crypto.randomBytes(32).toString('hex');
        const passwordHash = await bcrypt.hash(randomPassword, env.BCRYPT_ROUNDS);

        user = await prisma.user.create({
          data: {
            email: syntheticEmail,
            passwordHash,
            firstName: input.firstName || 'Traveler',
            lastName: input.lastName || cleanPhone.slice(-4),
            phone: cleanPhone,
            phoneVerified: true,
            role: UserRole.CUSTOMER,
            status: UserStatus.ACTIVE,
          },
        });
      }
    } else {
      if (user.status !== UserStatus.ACTIVE) {
        throw new AuthenticationError('Your account is suspended or inactive');
      }

      if (!user.phoneVerified) {
        user = await prisma.user.update({
          where: { id: user.id },
          data: { phoneVerified: true },
        });
      }
    }

    // 6. Generate session JWT token pair
    const tokens = await this.generateTokenPair(user.id, user.role, undefined, deviceInfo, ipAddress);

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        phone: user.phone,
        role: user.role,
        status: user.status,
        walletBalance: user.walletBalance,
        emailVerified: user.emailVerified,
        phoneVerified: user.phoneVerified,
        createdAt: user.createdAt,
      },
      tokens,
      isNewUser,
    };
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }
}
