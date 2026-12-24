import { beforeEach, describe, expect, it, vi } from "vitest";
import axios from "axios";

const envMock = vi.hoisted(() => ({
  NODE_ENV: "production",
  APP_NAME: "aibus-backend",
  LOG_LEVEL: "silent",
  SMS_SIMULATE: false,
  SMS_ALLOW_INSECURE_HTTP: false,
  SMS_GATEWAY_URL: "http://trans.dreamztechnolgy.org/smsstatuswithid.aspx",
  SMS_GATEWAY_MOBILE: "9923400506",
  SMS_GATEWAY_PASSWORD: "secret",
  SMS_GATEWAY_APIKEY: "apikey",
  SMS_GATEWAY_PEID: "1701176380063580392",
  SMS_GATEWAY_TEMPLATE_ID: "1777179197804384361",
  SMS_GATEWAY_SENDER_ID: "PGINF",
  SMS_DEFAULT_APP_HASH: "AbCdEfGhIjK",
}));

vi.mock("../../src/config/env", () => ({
  env: envMock,
  isTest: false,
  isProduction: true,
  isDevelopment: false,
}));

vi.mock("axios", () => ({
  default: {
    get: vi.fn(),
  },
}));

import { DreamzSmsProvider } from "../../src/providers/sms/dreamzSms.provider";

describe("DreamzSmsProvider", () => {
  const provider = DreamzSmsProvider.getInstance();

  beforeEach(() => {
    vi.clearAllMocks();
    envMock.NODE_ENV = "production";
    envMock.SMS_SIMULATE = false;
    envMock.SMS_ALLOW_INSECURE_HTTP = false;
    envMock.SMS_GATEWAY_URL =
      "http://trans.dreamztechnolgy.org/smsstatuswithid.aspx";
  });

  it("blocks HTTP SMS gateway in production unless SMS_ALLOW_INSECURE_HTTP is enabled", async () => {
    await expect(
      provider.sendOtp({ to: "8010097706", otp: "123456" }),
    ).rejects.toMatchObject({
      code: "SMS_NOT_CONFIGURED",
      statusCode: 503,
    });
    expect(axios.get).not.toHaveBeenCalled();
  });

  it("dispatches OTP over HTTP when SMS_ALLOW_INSECURE_HTTP is true and throws on gateway rejection", async () => {
    envMock.SMS_ALLOW_INSECURE_HTTP = true;
    vi.mocked(axios.get).mockResolvedValueOnce({
      data: { status: "000", statusdesc: "success", messageid: "msg-123" },
    });

    const ok = await provider.sendOtp({ to: "8010097706", otp: "123456" });
    expect(ok).toEqual({
      success: true,
      messageId: "msg-123",
      statusDesc: "success",
    });

    vi.mocked(axios.get).mockResolvedValueOnce({
      data: { status: "001", statusdesc: "invalid username or password" },
    });

    await expect(
      provider.sendOtp({ to: "8010097706", otp: "123456" }),
    ).rejects.toMatchObject({
      code: "SMS_GATEWAY_REJECTED",
      statusCode: 502,
    });
  });
});
