"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.listAgentBookingsQuerySchema = exports.listAgentTopupsQuerySchema = exports.onboardAgentBodySchema = exports.updateCreditLimitBodySchema = exports.suspendAgentBodySchema = exports.kycReviewBodySchema = exports.kycDocParamsSchema = exports.agentIdParamsSchema = exports.listAgentsQuerySchema = void 0;
const zod_1 = require("zod");
exports.listAgentsQuerySchema = zod_1.z.object({
    page: zod_1.z.coerce.number().int().min(1).default(1),
    limit: zod_1.z.coerce.number().int().min(1).max(100).default(20),
    status: zod_1.z
        .enum([
        'PENDING_KYC',
        'KYC_SUBMITTED',
        'UNDER_REVIEW',
        'APPROVED',
        'REJECTED',
        'SUSPENDED',
    ])
        .optional(),
    city: zod_1.z.string().trim().optional(),
    search: zod_1.z.string().trim().optional(),
    startDate: zod_1.z.string().optional(),
    endDate: zod_1.z.string().optional(),
    sortBy: zod_1.z.enum(['createdAt', 'businessName', 'status', 'city']).optional().default('createdAt'),
    sortOrder: zod_1.z.enum(['asc', 'desc']).optional().default('desc'),
});
exports.agentIdParamsSchema = zod_1.z.object({
    agentId: zod_1.z.string().uuid(),
});
exports.kycDocParamsSchema = zod_1.z.object({
    agentId: zod_1.z.string().uuid(),
    docId: zod_1.z.string().uuid(),
});
exports.kycReviewBodySchema = zod_1.z.object({
    action: zod_1.z.enum(['APPROVE', 'REJECT']),
    rejectionReason: zod_1.z.string().min(3).max(500).optional(),
});
exports.suspendAgentBodySchema = zod_1.z.object({
    reason: zod_1.z.string().min(5).max(500),
});
exports.updateCreditLimitBodySchema = zod_1.z.object({
    creditLimit: zod_1.z.number().min(0).max(10000000), // Max 1 crore INR
});
exports.onboardAgentBodySchema = zod_1.z.object({
    businessName: zod_1.z.string().min(2).max(200).trim(),
    contactPersonName: zod_1.z.string().min(2).max(100).trim(),
    email: zod_1.z.string().trim().email().toLowerCase(),
    phone: zod_1.z.string().regex(/^\+?[0-9]{10,15}$/, 'Invalid phone number'),
    password: zod_1.z.string().min(8).max(64),
    businessAddress: zod_1.z.string().min(5).max(500).trim(),
    city: zod_1.z.string().min(2).max(100).trim(),
    state: zod_1.z.string().min(2).max(100).trim(),
    pincode: zod_1.z.string().regex(/^\d{6}$/, 'Pincode must be 6 digits').optional(),
    gstNumber: zod_1.z
        .string()
        .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/, 'Invalid GST number')
        .optional(),
    panNumber: zod_1.z
        .string()
        .regex(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/, 'Invalid PAN number')
        .optional(),
    initialCreditLimit: zod_1.z.coerce.number().min(0).max(10000000).optional().default(0),
    autoApproveKyc: zod_1.z.boolean().optional().default(false),
});
exports.listAgentTopupsQuerySchema = zod_1.z.object({
    page: zod_1.z.coerce.number().int().min(1).default(1),
    limit: zod_1.z.coerce.number().int().min(1).max(100).default(20),
    agentId: zod_1.z.string().uuid().optional(),
    status: zod_1.z.enum(['INITIATED', 'PAYMENT_PENDING', 'COMPLETED', 'FAILED', 'EXPIRED']).optional(),
    search: zod_1.z.string().trim().optional(),
    startDate: zod_1.z.string().optional(),
    endDate: zod_1.z.string().optional(),
});
exports.listAgentBookingsQuerySchema = zod_1.z.object({
    page: zod_1.z.coerce.number().int().min(1).default(1),
    limit: zod_1.z.coerce.number().int().min(1).max(100).default(20),
    status: zod_1.z.string().optional(),
    startDate: zod_1.z.string().optional(),
    endDate: zod_1.z.string().optional(),
});
//# sourceMappingURL=agent-management.validation.js.map