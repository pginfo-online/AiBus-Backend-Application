import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getPrismaClient: vi.fn(),
  getRedisClient: vi.fn(),
  isRedisAvailable: vi.fn(),
}));

vi.mock('../../src/config/env', () => ({
  env: {},
  isProduction: true,
  isTest: false,
}));
vi.mock('../../src/infrastructure/database', () => ({
  getPrismaClient: mocks.getPrismaClient,
}));
vi.mock('../../src/infrastructure/redis', () => ({
  getRedisClient: mocks.getRedisClient,
  isRedisAvailable: mocks.isRedisAvailable,
}));
vi.mock('../../src/providers/sms', () => ({
  dreamzSmsProvider: { sendOtp: vi.fn() },
}));

import { AuthService } from '../../src/modules/auth/auth.service';

beforeEach(() => {
  vi.resetAllMocks();
  mocks.isRedisAvailable.mockReturnValue(false);
});

describe('OTP storage availability', () => {
  it('fails closed on OTP issue and verification when Redis is unavailable in production', async () => {
    const authService = AuthService.getInstance();

    await expect(
      authService.sendOtp({ phone: '9876543210' })
    ).rejects.toMatchObject({
      code: 'OTP_STORAGE_UNAVAILABLE',
      statusCode: 503,
    });

    await expect(
      authService.verifyOtp({
        phone: '9876543210',
        otp: '123456',
      })
    ).rejects.toMatchObject({
      code: 'OTP_STORAGE_UNAVAILABLE',
      statusCode: 503,
    });

    expect(mocks.getPrismaClient).not.toHaveBeenCalled();
  });
});
