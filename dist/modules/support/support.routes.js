"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.supportRouter = void 0;
const express_1 = require("express");
const zod_1 = require("zod");
const node_crypto_1 = __importDefault(require("node:crypto"));
const middleware_1 = require("../../app/middleware");
const database_1 = require("../../infrastructure/database");
const response_1 = require("../../shared/utils/response");
const errors_1 = require("../../shared/errors");
const supportRouter = (0, express_1.Router)();
exports.supportRouter = supportRouter;
const createSupportTicketSchema = zod_1.z.object({
    subject: zod_1.z.string().trim().min(4).max(160),
    description: zod_1.z.string().trim().min(10).max(2000),
    category: zod_1.z.enum(['BOOKING', 'PAYMENT', 'REFUND', 'CANCELLATION', 'BUS_QUALITY', 'ACCOUNT', 'OTHER']).default('OTHER'),
    bookingNumber: zod_1.z.string().trim().max(80).optional(),
    contactEmail: zod_1.z.string().trim().email().max(254).optional(),
    contactPhone: zod_1.z.string().trim().min(10).max(20).optional(),
});
const replySchema = zod_1.z.object({
    message: zod_1.z.string().trim().min(2).max(2000),
});
const ticketParamsSchema = zod_1.z.object({
    id: zod_1.z.string().uuid(),
});
supportRouter.post('/tickets', middleware_1.optionalAuth, (0, middleware_1.validate)({ body: createSupportTicketSchema }), async (req, res, next) => {
    try {
        const prisma = (0, database_1.getPrismaClient)();
        const userId = req.user?.sub ?? null;
        const body = req.body;
        let bookingId = null;
        if (body.bookingNumber) {
            const booking = await prisma.booking.findFirst({
                where: {
                    OR: [
                        { bookingNumber: { equals: body.bookingNumber, mode: 'insensitive' } },
                        { providerTicketNo: { equals: body.bookingNumber, mode: 'insensitive' } },
                        { providerPnrNo: { equals: body.bookingNumber, mode: 'insensitive' } },
                    ],
                    ...(userId ? { userId } : {}),
                },
                select: { id: true },
            });
            if (!booking && userId) {
                throw new errors_1.ValidationError('No matching booking found on your account for that reference');
            }
            bookingId = booking?.id ?? null;
        }
        const contactMeta = !userId && (body.contactEmail || body.contactPhone)
            ? `\n\n[Guest Contact: ${body.contactEmail || ''} ${body.contactPhone || ''}]`.trim()
            : '';
        const ticketNumber = `SUP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${node_crypto_1.default.randomBytes(3).toString('hex').toUpperCase()}`;
        const ticket = await prisma.supportTicket.create({
            data: {
                ticketNumber,
                userId,
                bookingId,
                subject: body.subject,
                description: `${body.description}${contactMeta ? `\n${contactMeta}` : ''}`,
                category: body.category,
                status: 'OPEN',
                priority: body.category === 'PAYMENT' || body.category === 'REFUND' ? 'HIGH' : 'MEDIUM',
            },
        });
        response_1.ApiResponse.created(res, ticket, 'Support ticket created successfully');
    }
    catch (error) {
        next(error);
    }
});
supportRouter.get('/tickets', middleware_1.authenticate, async (req, res, next) => {
    try {
        const prisma = (0, database_1.getPrismaClient)();
        const tickets = await prisma.supportTicket.findMany({
            where: { userId: req.user.sub },
            orderBy: { createdAt: 'desc' },
            take: 50,
            include: {
                _count: { select: { replies: { where: { isInternal: false } } } },
            },
        });
        response_1.ApiResponse.success(res, tickets);
    }
    catch (error) {
        next(error);
    }
});
supportRouter.get('/tickets/:id', middleware_1.authenticate, (0, middleware_1.validate)({ params: ticketParamsSchema }), async (req, res, next) => {
    try {
        const prisma = (0, database_1.getPrismaClient)();
        const id = String(req.params.id);
        const ticket = await prisma.supportTicket.findFirst({
            where: { id, userId: req.user.sub },
            include: {
                replies: {
                    where: { isInternal: false },
                    orderBy: { createdAt: 'asc' },
                },
            },
        });
        if (!ticket)
            throw new errors_1.NotFoundError('Support ticket not found');
        response_1.ApiResponse.success(res, ticket);
    }
    catch (error) {
        next(error);
    }
});
supportRouter.post('/tickets/:id/reply', middleware_1.authenticate, (0, middleware_1.validate)({ params: ticketParamsSchema, body: replySchema }), async (req, res, next) => {
    try {
        const prisma = (0, database_1.getPrismaClient)();
        const id = String(req.params.id);
        const userId = req.user.sub;
        const ticket = await prisma.supportTicket.findFirst({
            where: { id, userId },
            select: { id: true, status: true },
        });
        if (!ticket)
            throw new errors_1.NotFoundError('Support ticket not found');
        if (ticket.status === 'CLOSED') {
            throw new errors_1.ValidationError('Closed support tickets cannot accept new replies');
        }
        const reply = await prisma.$transaction(async (tx) => {
            const created = await tx.supportTicketReply.create({
                data: {
                    ticketId: ticket.id,
                    authorId: userId,
                    authorType: 'CUSTOMER',
                    message: req.body.message,
                    isInternal: false,
                },
            });
            await tx.supportTicket.update({
                where: { id: ticket.id },
                data: { status: 'OPEN' },
            });
            return created;
        });
        response_1.ApiResponse.created(res, reply, 'Reply submitted');
    }
    catch (error) {
        next(error);
    }
});
exports.default = supportRouter;
//# sourceMappingURL=support.routes.js.map