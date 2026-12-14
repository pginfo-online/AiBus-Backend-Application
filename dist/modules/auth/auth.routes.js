"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.authRouter = void 0;
const express_1 = require("express");
const auth_controller_1 = require("./auth.controller");
const middleware_1 = require("../../app/middleware");
const auth_validation_1 = require("./auth.validation");
const authRouter = (0, express_1.Router)();
exports.authRouter = authRouter;
const controller = new auth_controller_1.AuthController();
// Fast onboarding endpoints (Mobile OTP based) — protected by strict auth rate limiter
authRouter.post('/otp/send', middleware_1.authRateLimiter, (0, middleware_1.validate)({ body: auth_validation_1.sendOtpSchema }), controller.sendOtp);
authRouter.post('/otp/verify', middleware_1.authRateLimiter, (0, middleware_1.validate)({ body: auth_validation_1.verifyOtpSchema }), controller.verifyOtp);
// Traditional email/password endpoints — protected by strict auth rate limiter
authRouter.post('/register', middleware_1.authRateLimiter, (0, middleware_1.validate)({ body: auth_validation_1.registerSchema }), controller.register);
authRouter.post('/login', middleware_1.authRateLimiter, (0, middleware_1.validate)({ body: auth_validation_1.loginSchema }), controller.login);
// Session lifecycle endpoints — use general API rate limiter so active sessions are never throttled on refresh/logout
authRouter.post('/refresh', middleware_1.apiRateLimiter, controller.refreshToken);
authRouter.post('/logout', middleware_1.apiRateLimiter, controller.logout);
exports.default = authRouter;
//# sourceMappingURL=auth.routes.js.map