import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import crypto from 'node:crypto';
import { authenticate, optionalAuth, validate } from '../../app/middleware';
import { getPrismaClient } from '../../infrastructure/database';
import { ApiResponse } from '../../shared/utils/response';
import { NotFoundError, ValidationError } from '../../shared/errors';

const supportRouter = Router();

const createSupportTicketSchema = z.object({
  subject: z.string().trim().min(4).max(160),
  description: z.string().trim().min(10).max(2000),
  category: z.enum(['BOOKING', 'PAYMENT', 'REFUND', 'CANCELLATION', 'BUS_QUALITY', 'ACCOUNT', 'OTHER']).default('OTHER'),
  bookingNumber: z.string().trim().max(80).optional(),
  contactEmail: z.string().trim().email().max(254).optional(),
  contactPhone: z.string().trim().min(10).max(20).optional(),
});

const replySchema = z.object({
  message: z.string().trim().min(2).max(2000),
});

const ticketParamsSchema = z.object({
  id: z.string().uuid(),
});

supportRouter.post(
  '/tickets',
  optionalAuth,
  validate({ body: createSupportTicketSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const prisma = getPrismaClient();
      const userId = req.user?.sub ?? null;
      const body = req.body as z.infer<typeof createSupportTicketSchema>;

      let bookingId: string | null = null;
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
          throw new ValidationError('No matching booking found on your account for that reference');
        }
        bookingId = booking?.id ?? null;
      }

      const contactMeta =
        !userId && (body.contactEmail || body.contactPhone)
          ? `\n\n[Guest Contact: ${body.contactEmail || ''} ${body.contactPhone || ''}]`.trim()
          : '';
      const ticketNumber = `SUP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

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

      ApiResponse.created(res, ticket, 'Support ticket created successfully');
    } catch (error) {
      next(error);
    }
  }
);

supportRouter.get(
  '/tickets',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const prisma = getPrismaClient();
      const tickets = await prisma.supportTicket.findMany({
        where: { userId: req.user!.sub },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: {
          _count: { select: { replies: { where: { isInternal: false } } } },
        },
      });
      ApiResponse.success(res, tickets);
    } catch (error) {
      next(error);
    }
  }
);

supportRouter.get(
  '/tickets/:id',
  authenticate,
  validate({ params: ticketParamsSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const prisma = getPrismaClient();
      const id = String(req.params.id);
      const ticket = await prisma.supportTicket.findFirst({
        where: { id, userId: req.user!.sub },
        include: {
          replies: {
            where: { isInternal: false },
            orderBy: { createdAt: 'asc' },
          },
        },
      });
      if (!ticket) throw new NotFoundError('Support ticket not found');
      ApiResponse.success(res, ticket);
    } catch (error) {
      next(error);
    }
  }
);

supportRouter.post(
  '/tickets/:id/reply',
  authenticate,
  validate({ params: ticketParamsSchema, body: replySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const prisma = getPrismaClient();
      const id = String(req.params.id);
      const userId = req.user!.sub;
      const ticket = await prisma.supportTicket.findFirst({
        where: { id, userId },
        select: { id: true, status: true },
      });
      if (!ticket) throw new NotFoundError('Support ticket not found');
      if (ticket.status === 'CLOSED') {
        throw new ValidationError('Closed support tickets cannot accept new replies');
      }

      const reply = await prisma.$transaction(async (tx) => {
        const created = await tx.supportTicketReply.create({
          data: {
            ticketId: ticket.id,
            authorId: userId,
            authorType: 'CUSTOMER',
            message: (req.body as z.infer<typeof replySchema>).message,
            isInternal: false,
          },
        });
        await tx.supportTicket.update({
          where: { id: ticket.id },
          data: { status: 'OPEN' },
        });
        return created;
      });

      ApiResponse.created(res, reply, 'Reply submitted');
    } catch (error) {
      next(error);
    }
  }
);

export { supportRouter };
export default supportRouter;
