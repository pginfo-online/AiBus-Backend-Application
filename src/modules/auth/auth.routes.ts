import { Router } from 'express';
import { AuthController } from './auth.controller';
import { validate, authRateLimiter, apiRateLimiter } from '../../app/middleware';
import { registerSchema, loginSchema, refreshTokenSchema, sendOtpSchema, verifyOtpSchema } from './auth.validation';

const authRouter = Router();
const controller = new AuthController();

// Fast onboarding endpoints (Mobile OTP based) — protected by strict auth rate limiter
authRouter.post('/otp/send', authRateLimiter, validate({ body: sendOtpSchema }), controller.sendOtp);
authRouter.post('/otp/verify', authRateLimiter, validate({ body: verifyOtpSchema }), controller.verifyOtp);

// Traditional email/password endpoints — protected by strict auth rate limiter
authRouter.post('/register', authRateLimiter, validate({ body: registerSchema }), controller.register);
authRouter.post('/login', authRateLimiter, validate({ body: loginSchema }), controller.login);

// Session lifecycle endpoints — use general API rate limiter so active sessions are never throttled on refresh/logout
authRouter.post('/refresh', apiRateLimiter, controller.refreshToken);
authRouter.post('/logout', apiRateLimiter, controller.logout);

export { authRouter };
export default authRouter;
