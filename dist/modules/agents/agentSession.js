"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const node_crypto_1 = require("node:crypto");
const express_1 = require("express");
const zod_1 = require("zod");
const middleware_1 = require("../../app/middleware");
const env_1 = require("../../config/env");
const errors_1 = require("../../shared/errors");
const auth_service_1 = require("../auth/auth.service");
const auth_validation_1 = require("../auth/auth.validation");
const agents_validation_1 = require("./agents.validation");
const agents_service_1 = require("./agents.service");
// Keep retail and mobile token contracts independent from the agency browser.
const session = (0, express_1.Router)();
const handle = zod_1.z.object({ sessionId: zod_1.z.uuid() });
const trustedOrigins = new Set(env_1.env.CORS_ORIGINS.split(",").map((value) => value.trim()));
session.use((req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    const origin = req.get("origin");
    if (!req.is("application/json") || !origin || !trustedOrigins.has(origin)) {
        return next(new errors_1.AuthorizationError("Expected a trusted agency browser request"));
    }
    next();
});
function cookieOptions(req) {
    return {
        path: `/api/${env_1.env.API_VERSION}/agents/session`,
        sameSite: "strict",
        httpOnly: true,
        secure: env_1.isProduction || req.secure,
    };
}
// Each sign-in has its own handle, so signing into another agency in a second
// tab cannot silently switch the first tab to a different account on refresh.
function issue(req, res, pair, sessionId = (0, node_crypto_1.randomUUID)()) {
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
session.post("/login", middleware_1.authRateLimiter, (0, middleware_1.validate)({ body: auth_validation_1.loginSchema }), async (req, res) => {
    const auth = auth_service_1.AuthService.getInstance();
    const { user, tokens } = await auth.login(req.body, req.get("user-agent"), req.ip);
    try {
        const agent = await agents_service_1.AgentsService.getInstance().getAgentForUser(user.id);
        if (agent.status === "SUSPENDED")
            throw new errors_1.AuthorizationError("Agency suspended");
        res.json({
            success: true,
            data: { user, agent, tokens: issue(req, res, tokens) },
        });
    }
    catch (error) {
        await auth.logout(tokens.refreshToken);
        throw error;
    }
});
session.post("/register", middleware_1.authRateLimiter, (0, middleware_1.validate)({ body: agents_validation_1.registerAgentSchema }), async (req, res) => {
    const { user, agent, tokens } = await agents_service_1.AgentsService.getInstance().registerAgent(req.body);
    res
        .status(201)
        .json({
        success: true,
        data: { user, agent, tokens: issue(req, res, tokens) },
    });
});
session.post("/refresh", (0, middleware_1.validate)({ body: handle }), async (req, res) => {
    const { sessionId } = req.body;
    const refresh = req.cookies["aibus_" + sessionId];
    if (!refresh)
        throw new errors_1.AuthenticationError("Please sign in again");
    const pair = await auth_service_1.AuthService.getInstance().refreshTokens(refresh, req.get("user-agent"), req.ip);
    res.json({ success: true, data: issue(req, res, pair, sessionId) });
});
session.post("/logout", (0, middleware_1.validate)({ body: handle }), async (req, res) => {
    const name = "aibus_" + req.body.sessionId;
    res.clearCookie(name, cookieOptions(req));
    if (req.cookies[name])
        await auth_service_1.AuthService.getInstance().logout(req.cookies[name]);
    res.status(204).end();
});
exports.default = session;
//# sourceMappingURL=agentSession.js.map