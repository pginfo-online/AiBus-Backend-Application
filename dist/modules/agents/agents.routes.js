"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const agentSession_1 = __importDefault(require("./agentSession"));
const bookings_controller_1 = require("../bookings/bookings.controller");
const bookings_validation_1 = require("../bookings/bookings.validation");
const middleware_1 = require("../../app/middleware");
const express_1 = require("express");
const agents_controller_1 = require("./agents.controller");
const auth_1 = require("../../app/middleware/auth");
const agents_middleware_1 = require("./agents.middleware");
const zod_1 = require("zod");
const client_1 = require("@prisma/client");
const router = (0, express_1.Router)();
const controller = agents_controller_1.AgentsController.getInstance();
// ---------------------------------------------------------------------------
// Public Endpoints
// ---------------------------------------------------------------------------
router.use('/session', agentSession_1.default);
router.post('/register', controller.register);
// ---------------------------------------------------------------------------
// Protected Endpoints — Context Resolved via JWT
// ---------------------------------------------------------------------------
router.use(auth_1.authenticate);
router.use(agents_middleware_1.requireAgentContext);
router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    next();
});
const reportQuery = zod_1.z.object({
    page: zod_1.z.coerce.number().int().min(1).max(1000000).optional(),
    limit: zod_1.z.coerce.number().int().min(1).max(100).optional(),
    status: zod_1.z.enum(client_1.BookingStatus).optional(),
    fromDate: zod_1.z.union([zod_1.z.iso.date(), zod_1.z.iso.datetime({ offset: true })]).optional(),
    toDate: zod_1.z.union([zod_1.z.iso.date(), zod_1.z.iso.datetime({ offset: true })]).optional(),
}).refine(q => !q.fromDate || !q.toDate || Date.parse(q.fromDate) <= Date.parse(q.toDate), 'Invalid date range');
router.use(['/reports', '/wallet/statement'], (0, middleware_1.validate)({ query: reportQuery }));
router.post('/bookings', agents_middleware_1.requireAgentKycApproved, (0, agents_middleware_1.requireAgentRoles)(client_1.AgentStaffRole.OWNER, client_1.AgentStaffRole.MANAGER, client_1.AgentStaffRole.BOOKING_AGENT), (0, middleware_1.idempotencyMiddleware)(), (0, middleware_1.validate)({ body: bookings_validation_1.createBookingSchema }), new bookings_controller_1.BookingsController().createBooking);
router.post('/wallet/topup/confirm', controller.confirmTopup);
router.post('/wallet/topup/:merchantTxnId/confirm', controller.confirmTopup);
// Profile
router.get('/profile', controller.getProfile);
router.put('/profile', (0, agents_middleware_1.requireAgentRoles)(client_1.AgentStaffRole.OWNER, client_1.AgentStaffRole.MANAGER), controller.updateProfile);
// KYC
router.post('/kyc/documents', (0, agents_middleware_1.requireAgentRoles)(client_1.AgentStaffRole.OWNER, client_1.AgentStaffRole.MANAGER), controller.submitKycDocument);
router.get('/kyc/status', controller.getKycStatus);
// Bank Accounts
router.post('/bank-accounts', (0, agents_middleware_1.requireAgentRoles)(client_1.AgentStaffRole.OWNER, client_1.AgentStaffRole.MANAGER), controller.addBankAccount);
router.get('/bank-accounts', controller.listBankAccounts);
// Staff Management
router.post('/staff/invite', (0, agents_middleware_1.requireAgentRoles)(client_1.AgentStaffRole.OWNER, client_1.AgentStaffRole.MANAGER), controller.inviteStaff);
router.get('/staff', controller.listStaff);
router.patch('/staff/:staffId/role', (0, agents_middleware_1.requireAgentRoles)(client_1.AgentStaffRole.OWNER), controller.updateStaffRole);
router.delete('/staff/:staffId', (0, agents_middleware_1.requireAgentRoles)(client_1.AgentStaffRole.OWNER), controller.removeStaff);
// Wallet & Financials
router.get('/wallet', controller.getWallet);
router.post('/wallet/topup', (0, agents_middleware_1.requireAgentRoles)(client_1.AgentStaffRole.OWNER, client_1.AgentStaffRole.MANAGER), controller.initiateTopup);
router.get('/wallet/statement', (0, agents_middleware_1.requireAgentRoles)(client_1.AgentStaffRole.OWNER, client_1.AgentStaffRole.MANAGER, client_1.AgentStaffRole.ACCOUNTANT), controller.getStatement);
// Reports & Analytics
router.get('/reports/bookings', controller.getBookings);
router.get('/reports/commissions', (0, agents_middleware_1.requireAgentRoles)(client_1.AgentStaffRole.OWNER, client_1.AgentStaffRole.MANAGER, client_1.AgentStaffRole.ACCOUNTANT), controller.getCommissions);
router.get('/reports/export', (0, agents_middleware_1.requireAgentRoles)(client_1.AgentStaffRole.OWNER, client_1.AgentStaffRole.MANAGER, client_1.AgentStaffRole.ACCOUNTANT), controller.exportReport);
exports.default = router;
//# sourceMappingURL=agents.routes.js.map