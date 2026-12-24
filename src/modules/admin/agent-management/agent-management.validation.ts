import { z } from 'zod';

export const listAgentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z
    .enum([
      'PENDING_KYC',
      'KYC_SUBMITTED',
      'UNDER_REVIEW',
      'APPROVED',
      'REJECTED',
      'SUSPENDED',
    ])
    .optional(),
  city: z.string().trim().optional(),
  search: z.string().trim().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  sortBy: z.enum(['createdAt', 'businessName', 'status', 'city']).optional().default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
});

export type ListAgentsQuery = z.infer<typeof listAgentsQuerySchema>;

export const agentIdParamsSchema = z.object({
  agentId: z.string().uuid(),
});

export type AgentIdParams = z.infer<typeof agentIdParamsSchema>;

export const kycDocParamsSchema = z.object({
  agentId: z.string().uuid(),
  docId: z.string().uuid(),
});

export const kycReviewBodySchema = z.object({
  action: z.enum(['APPROVE', 'REJECT']),
  rejectionReason: z.string().min(3).max(500).optional(),
});

export type KycReviewBody = z.infer<typeof kycReviewBodySchema>;

export const suspendAgentBodySchema = z.object({
  reason: z.string().min(5).max(500),
});

export type SuspendAgentBody = z.infer<typeof suspendAgentBodySchema>;

export const updateCreditLimitBodySchema = z.object({
  creditLimit: z.number().min(0).max(10000000), // Max 1 crore INR
});

export type UpdateCreditLimitBody = z.infer<typeof updateCreditLimitBodySchema>;

export const onboardAgentBodySchema = z.object({
  businessName: z.string().min(2).max(200).trim(),
  contactPersonName: z.string().min(2).max(100).trim(),
  email: z.string().trim().email().toLowerCase(),
  phone: z.string().regex(/^\+?[0-9]{10,15}$/, 'Invalid phone number'),
  password: z.string().min(8).max(64),
  businessAddress: z.string().min(5).max(500).trim(),
  city: z.string().min(2).max(100).trim(),
  state: z.string().min(2).max(100).trim(),
  pincode: z.string().regex(/^\d{6}$/, 'Pincode must be 6 digits').optional(),
  gstNumber: z
    .string()
    .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/, 'Invalid GST number')
    .optional(),
  panNumber: z
    .string()
    .regex(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/, 'Invalid PAN number')
    .optional(),
  initialCreditLimit: z.coerce.number().min(0).max(10000000).optional().default(0),
  autoApproveKyc: z.boolean().optional().default(false),
});

export type OnboardAgentBody = z.infer<typeof onboardAgentBodySchema>;

export const listAgentTopupsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  agentId: z.string().uuid().optional(),
  status: z.enum(['INITIATED', 'PAYMENT_PENDING', 'COMPLETED', 'FAILED', 'EXPIRED']).optional(),
  search: z.string().trim().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export type ListAgentTopupsQuery = z.infer<typeof listAgentTopupsQuerySchema>;

export const listAgentBookingsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export type ListAgentBookingsQuery = z.infer<typeof listAgentBookingsQuerySchema>;
