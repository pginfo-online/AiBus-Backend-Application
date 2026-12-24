"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifyOtpSchema = exports.sendOtpSchema = exports.changePasswordSchema = exports.refreshTokenSchema = exports.loginSchema = exports.registerSchema = void 0;
const zod_1 = require("zod");
exports.registerSchema = zod_1.z.object({
    email: zod_1.z.string().trim().email().toLowerCase().refine(v => !v.endsWith('@mobile.aibus.app')),
    password: zod_1.z
        .string()
        .min(8, 'Password must be at least 8 characters')
        .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
        .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
        .regex(/[0-9]/, 'Password must contain at least one number'),
    firstName: zod_1.z.string().min(2, 'First name is required').trim(),
    lastName: zod_1.z.string().min(1, 'Last name is required').trim(),
    phone: zod_1.z.string().regex(/^\+?[1-9]\d{7,14}$/, 'Invalid phone number format').optional(),
});
exports.loginSchema = zod_1.z.object({
    email: zod_1.z.string().trim().email().toLowerCase().refine(v => !v.endsWith('@mobile.aibus.app')),
    password: zod_1.z.string().min(1, 'Password is required'),
});
exports.refreshTokenSchema = zod_1.z.object({
    refreshToken: zod_1.z.string().min(1, 'Refresh token is required'),
});
exports.changePasswordSchema = zod_1.z.object({
    currentPassword: zod_1.z.string().min(1, 'Current password is required'),
    newPassword: zod_1.z
        .string()
        .min(8, 'New password must be at least 8 characters')
        .regex(/[A-Z]/, 'Password must contain uppercase letter')
        .regex(/[0-9]/, 'Password must contain a number'),
});
exports.sendOtpSchema = zod_1.z.object({
    phone: zod_1.z
        .string()
        .trim()
        .transform((val) => val.replace(/\D/g, '').slice(-10))
        .refine((val) => /^[6-9]\d{9}$/.test(val), {
        message: 'Please enter a valid 10-digit Indian mobile number',
    }),
    appHash: zod_1.z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9+/=]{11}$/, 'Invalid SMS Retriever appHash')
        .optional(),
});
exports.verifyOtpSchema = zod_1.z.object({
    phone: zod_1.z
        .string()
        .trim()
        .transform((val) => val.replace(/\D/g, '').slice(-10))
        .refine((val) => /^[6-9]\d{9}$/.test(val), {
        message: 'Please enter a valid 10-digit Indian mobile number',
    }),
    otp: zod_1.z
        .string()
        .trim()
        .regex(/^\d{4,6}$/, 'OTP must be 4 to 6 digits'),
    firstName: zod_1.z.string().trim().min(1).max(50).optional(),
    lastName: zod_1.z.string().trim().max(50).optional(),
});
//# sourceMappingURL=auth.validation.js.map