import agentSession from './agentSession';
import { BookingsController } from '../bookings/bookings.controller';
import { createBookingSchema } from '../bookings/bookings.validation';
import { validate, idempotencyMiddleware } from '../../app/middleware';
import { Router } from 'express';
import { AgentsController } from './agents.controller';
import { authenticate } from '../../app/middleware/auth';
import {
  requireAgentContext, requireAgentKycApproved,
  requireAgentRoles,
} from './agents.middleware';
import { z } from 'zod';
import { AgentStaffRole, BookingStatus } from '@prisma/client';

const router = Router();
const controller = AgentsController.getInstance();

// ---------------------------------------------------------------------------
// Public Endpoints
// ---------------------------------------------------------------------------
router.use('/session', agentSession);
router.post('/register', controller.register);


// ---------------------------------------------------------------------------
// Protected Endpoints — Context Resolved via JWT
// ---------------------------------------------------------------------------
router.use(authenticate);
router.use(requireAgentContext);
router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  next();
});
const reportQuery = z.object({
  page: z.coerce.number().int().min(1).max(1000000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  status: z.enum(BookingStatus).optional(),
  fromDate: z.union([z.iso.date(), z.iso.datetime({offset:true})]).optional(),
  toDate: z.union([z.iso.date(), z.iso.datetime({offset:true})]).optional(),
}).refine(q => !q.fromDate || !q.toDate || Date.parse(q.fromDate) <= Date.parse(q.toDate), 'Invalid date range');
router.use(['/reports', '/wallet/statement'], validate({ query: reportQuery }));
router.post('/bookings', requireAgentKycApproved,
  requireAgentRoles(AgentStaffRole.OWNER, AgentStaffRole.MANAGER, AgentStaffRole.BOOKING_AGENT), idempotencyMiddleware(),
  validate({ body: createBookingSchema }), new BookingsController().createBooking);
router.post('/wallet/topup/confirm', controller.confirmTopup);
router.post('/wallet/topup/:merchantTxnId/confirm', controller.confirmTopup);

// Profile
router.get('/profile', controller.getProfile);
router.put(
  '/profile',
  requireAgentRoles(AgentStaffRole.OWNER, AgentStaffRole.MANAGER),
  controller.updateProfile
);

// KYC
router.post(
  '/kyc/documents',
  requireAgentRoles(AgentStaffRole.OWNER, AgentStaffRole.MANAGER),
  controller.submitKycDocument
);
router.get('/kyc/status', controller.getKycStatus);

// Bank Accounts
router.post(
  '/bank-accounts',
  requireAgentRoles(AgentStaffRole.OWNER, AgentStaffRole.MANAGER),
  controller.addBankAccount
);
router.get('/bank-accounts', controller.listBankAccounts);

// Staff Management
router.post(
  '/staff/invite',
  requireAgentRoles(AgentStaffRole.OWNER, AgentStaffRole.MANAGER),
  controller.inviteStaff
);
router.get('/staff', controller.listStaff);
router.patch(
  '/staff/:staffId/role',
  requireAgentRoles(AgentStaffRole.OWNER),
  controller.updateStaffRole
);
router.delete(
  '/staff/:staffId',
  requireAgentRoles(AgentStaffRole.OWNER),
  controller.removeStaff
);

// Wallet & Financials
router.get('/wallet', controller.getWallet);
router.post(
  '/wallet/topup',
  requireAgentRoles(AgentStaffRole.OWNER, AgentStaffRole.MANAGER),
  controller.initiateTopup
);
router.get(
  '/wallet/statement',
  requireAgentRoles(
    AgentStaffRole.OWNER,
    AgentStaffRole.MANAGER,
    AgentStaffRole.ACCOUNTANT
  ),
  controller.getStatement
);

// Reports & Analytics
router.get('/reports/bookings', controller.getBookings);
router.get(
  '/reports/commissions',
  requireAgentRoles(
    AgentStaffRole.OWNER,
    AgentStaffRole.MANAGER,
    AgentStaffRole.ACCOUNTANT
  ),
  controller.getCommissions
);
router.get(
  '/reports/export',
  requireAgentRoles(
    AgentStaffRole.OWNER,
    AgentStaffRole.MANAGER,
    AgentStaffRole.ACCOUNTANT
  ),
  controller.exportReport
);

export default router;
