import { z } from 'zod';
export declare const listAgentsQuerySchema: z.ZodObject<{
    page: z.ZodDefault<z.ZodCoercedNumber<unknown>>;
    limit: z.ZodDefault<z.ZodCoercedNumber<unknown>>;
    status: z.ZodOptional<z.ZodEnum<{
        APPROVED: "APPROVED";
        REJECTED: "REJECTED";
        SUSPENDED: "SUSPENDED";
        PENDING_KYC: "PENDING_KYC";
        KYC_SUBMITTED: "KYC_SUBMITTED";
        UNDER_REVIEW: "UNDER_REVIEW";
    }>>;
    city: z.ZodOptional<z.ZodString>;
    search: z.ZodOptional<z.ZodString>;
    startDate: z.ZodOptional<z.ZodString>;
    endDate: z.ZodOptional<z.ZodString>;
    sortBy: z.ZodDefault<z.ZodOptional<z.ZodEnum<{
        status: "status";
        createdAt: "createdAt";
        city: "city";
        businessName: "businessName";
    }>>>;
    sortOrder: z.ZodDefault<z.ZodOptional<z.ZodEnum<{
        asc: "asc";
        desc: "desc";
    }>>>;
}, z.core.$strip>;
export type ListAgentsQuery = z.infer<typeof listAgentsQuerySchema>;
export declare const agentIdParamsSchema: z.ZodObject<{
    agentId: z.ZodString;
}, z.core.$strip>;
export type AgentIdParams = z.infer<typeof agentIdParamsSchema>;
export declare const kycDocParamsSchema: z.ZodObject<{
    agentId: z.ZodString;
    docId: z.ZodString;
}, z.core.$strip>;
export declare const kycReviewBodySchema: z.ZodObject<{
    action: z.ZodEnum<{
        APPROVE: "APPROVE";
        REJECT: "REJECT";
    }>;
    rejectionReason: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export type KycReviewBody = z.infer<typeof kycReviewBodySchema>;
export declare const suspendAgentBodySchema: z.ZodObject<{
    reason: z.ZodString;
}, z.core.$strip>;
export type SuspendAgentBody = z.infer<typeof suspendAgentBodySchema>;
export declare const updateCreditLimitBodySchema: z.ZodObject<{
    creditLimit: z.ZodNumber;
}, z.core.$strip>;
export type UpdateCreditLimitBody = z.infer<typeof updateCreditLimitBodySchema>;
export declare const onboardAgentBodySchema: z.ZodObject<{
    businessName: z.ZodString;
    contactPersonName: z.ZodString;
    email: z.ZodString;
    phone: z.ZodString;
    password: z.ZodString;
    businessAddress: z.ZodString;
    city: z.ZodString;
    state: z.ZodString;
    pincode: z.ZodOptional<z.ZodString>;
    gstNumber: z.ZodOptional<z.ZodString>;
    panNumber: z.ZodOptional<z.ZodString>;
    initialCreditLimit: z.ZodDefault<z.ZodOptional<z.ZodCoercedNumber<unknown>>>;
    autoApproveKyc: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
}, z.core.$strip>;
export type OnboardAgentBody = z.infer<typeof onboardAgentBodySchema>;
export declare const listAgentTopupsQuerySchema: z.ZodObject<{
    page: z.ZodDefault<z.ZodCoercedNumber<unknown>>;
    limit: z.ZodDefault<z.ZodCoercedNumber<unknown>>;
    agentId: z.ZodOptional<z.ZodString>;
    status: z.ZodOptional<z.ZodEnum<{
        PAYMENT_PENDING: "PAYMENT_PENDING";
        INITIATED: "INITIATED";
        FAILED: "FAILED";
        COMPLETED: "COMPLETED";
        EXPIRED: "EXPIRED";
    }>>;
    search: z.ZodOptional<z.ZodString>;
    startDate: z.ZodOptional<z.ZodString>;
    endDate: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export type ListAgentTopupsQuery = z.infer<typeof listAgentTopupsQuerySchema>;
export declare const listAgentBookingsQuerySchema: z.ZodObject<{
    page: z.ZodDefault<z.ZodCoercedNumber<unknown>>;
    limit: z.ZodDefault<z.ZodCoercedNumber<unknown>>;
    status: z.ZodOptional<z.ZodString>;
    startDate: z.ZodOptional<z.ZodString>;
    endDate: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export type ListAgentBookingsQuery = z.infer<typeof listAgentBookingsQuerySchema>;
//# sourceMappingURL=agent-management.validation.d.ts.map