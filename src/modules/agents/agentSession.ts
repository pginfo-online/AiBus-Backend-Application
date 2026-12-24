import { randomUUID } from "node:crypto";
import { Router, Request, Response } from "express";
import { z } from "zod";
import { authRateLimiter, validate } from "../../app/middleware";
import { env, isProduction } from "../../config/env";
import { AuthenticationError, AuthorizationError } from "../../shared/errors";
import { AuthService } from "../auth/auth.service";
import { loginSchema } from "../auth/auth.validation";
import { registerAgentSchema } from "./agents.validation";
import { AgentsService } from "./agents.service";

// Keep retail and mobile token contracts independent from the agency browser.
const session = Router();
const handle = z.object({ sessionId: z.uuid() });
const trustedOrigins = new Set(
  env.CORS_ORIGINS.split(",").map((value) => value.trim()),
);

session.use((req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  const origin = req.get("origin");
  if (!req.is("application/json") || !origin || !trustedOrigins.has(origin)) {
    return next(
      new AuthorizationError("Expected a trusted agency browser request"),
    );
  }
  next();
});

function cookieOptions(req: Request) {
  return {
    path: `/api/${env.API_VERSION}/agents/session`,
    sameSite: "strict" as const,
    httpOnly: true,
    secure: isProduction || req.secure,
  };
}

// Each sign-in has its own handle, so signing into another agency in a second
// tab cannot silently switch the first tab to a different account on refresh.
function issue(
  req: Request,
  res: Response,
  pair: { accessToken: string; refreshToken: string; expiresIn: number },
  sessionId: string = randomUUID(),
) {
  res.cookie("aibus_" + sessionId, pair.refreshToken, {
    ...cookieOptions(req),
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  return {
    sessionId,
    accessToken: pair.accessToken,
    expiresIn: pair.expiresIn,
  };
}

session.post(
  "/login",
  authRateLimiter,
  validate({ body: loginSchema }),
  async (req, res) => {
    const auth = AuthService.getInstance();
    const { user, tokens } = await auth.login(
      req.body,
      req.get("user-agent"),
      req.ip,
    );
    try {
      const agent = await AgentsService.getInstance().getAgentForUser(user.id);
      if (agent.status === "SUSPENDED")
        throw new AuthorizationError("Agency suspended");
      res.json({
        success: true,
        data: { user, agent, tokens: issue(req, res, tokens) },
      });
    } catch (error) {
      await auth.logout(tokens.refreshToken);
      throw error;
    }
  },
);

session.post(
  "/register",
  authRateLimiter,
  validate({ body: registerAgentSchema }),
  async (req, res) => {
    const { user, agent, tokens } =
      await AgentsService.getInstance().registerAgent(req.body);
    res
      .status(201)
      .json({
        success: true,
        data: { user, agent, tokens: issue(req, res, tokens) },
      });
  },
);

session.post("/refresh", validate({ body: handle }), async (req, res) => {
  const { sessionId } = req.body;
  const refresh = req.cookies["aibus_" + sessionId];
  if (!refresh) throw new AuthenticationError("Please sign in again");
  const pair = await AuthService.getInstance().refreshTokens(
    refresh,
    req.get("user-agent"),
    req.ip,
  );
  res.json({ success: true, data: issue(req, res, pair, sessionId) });
});

session.post("/logout", validate({ body: handle }), async (req, res) => {
  const name = "aibus_" + req.body.sessionId;
  res.clearCookie(name, cookieOptions(req));
  if (req.cookies[name])
    await AuthService.getInstance().logout(req.cookies[name]);
  res.status(204).end();
});

export default session;
