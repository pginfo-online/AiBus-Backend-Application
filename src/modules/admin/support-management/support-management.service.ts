// ---------------------------------------------------------------------------
// Admin Support Management — Service
// Support ticket lifecycle, status management, agent assignments, ticket replies
// ---------------------------------------------------------------------------

import { SupportTicketStatus, SupportTicketPriority } from '@prisma/client';
import { getPrismaClient } from '../../../infrastructure/database';
import { logger } from '../../../infrastructure/logger';
import { NotFoundError } from '../../../shared/errors';
import {
  buildDateFilter,
  buildPagination,
  buildPaginationMeta,
  generateTicketNumber,
  PaginatedResult,
} from '../admin.utils';
import {
  ListTicketsQuery,
  CreateTicketInput,
  UpdateTicketInput,
  CreateTicketReplyInput,
} from './support-management.validation';

export class SupportManagementService {
  private static instance: SupportManagementService;
  private readonly logger = logger.child({ module: 'admin-support-management' });

  public static getInstance(): SupportManagementService {
    if (!SupportManagementService.instance) {
      SupportManagementService.instance = new SupportManagementService();
    }
    return SupportManagementService.instance;
  }

  /**
   * List support tickets with filters, date range, and pagination
   */
  public async listTickets(query: ListTicketsQuery): Promise<PaginatedResult<any>> {
    const prisma = getPrismaClient();
    const pagination = buildPagination(query);
    const { skip, take } = pagination;

    const where: any = {};

    if (query.search) {
      where.OR = [
        { ticketNumber: { contains: query.search, mode: 'insensitive' } },
        { subject: { contains: query.search, mode: 'insensitive' } },
        { description: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    if (query.status) {
      where.status = query.status as SupportTicketStatus;
    }

    if (query.priority) {
      where.priority = query.priority as SupportTicketPriority;
    }

    if (query.category) {
      where.category = query.category;
    }

    if (query.assignedTo) {
      where.assignedTo = query.assignedTo;
    }

    if (query.userId) {
      where.userId = query.userId;
    }

    const dateFilter = buildDateFilter(query.startDate, query.endDate, 'createdAt');
    if (dateFilter) {
      Object.assign(where, dateFilter);
    }

    const orderBy: any = {};
    if (query.sortBy) {
      orderBy[query.sortBy] = query.sortOrder || 'desc';
    } else {
      orderBy.createdAt = 'desc';
    }

    const [total, tickets] = await Promise.all([
      prisma.supportTicket.count({ where }),
      prisma.supportTicket.findMany({
        where,
        skip,
        take,
        orderBy,
        include: {
          _count: {
            select: { replies: true },
          },
        },
      }),
    ]);

    const userIds = Array.from(
      new Set(
        tickets
          .flatMap((t) => [t.userId, t.assignedTo])
          .filter((v): v is string => Boolean(v))
      )
    );
    const bookingIds = Array.from(
      new Set(tickets.map((t) => t.bookingId).filter((v): v is string => Boolean(v)))
    );

    const [users, bookings] = await Promise.all([
      userIds.length
        ? prisma.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, email: true, firstName: true, lastName: true, phone: true },
          })
        : Promise.resolve([]),
      bookingIds.length
        ? prisma.booking.findMany({
            where: { id: { in: bookingIds } },
            select: { id: true, bookingNumber: true, operatorName: true },
          })
        : Promise.resolve([]),
    ]);

    const userMap = new Map(users.map((u) => [u.id, u]));
    const bookingMap = new Map(bookings.map((b) => [b.id, b]));

    const enriched = tickets.map((t) => {
      const user = t.userId ? userMap.get(t.userId) : undefined;
      const agent = t.assignedTo ? userMap.get(t.assignedTo) : undefined;
      const booking = t.bookingId ? bookingMap.get(t.bookingId) : undefined;
      return {
        ...t,
        user: user
          ? {
              email: user.email,
              phone: user.phone,
              fullName: `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email,
            }
          : undefined,
        assignedAgent: agent
          ? {
              email: agent.email,
              fullName: `${agent.firstName || ''} ${agent.lastName || ''}`.trim() || agent.email,
            }
          : undefined,
        booking: booking
          ? {
              bookingNumber: booking.bookingNumber,
              operatorName: booking.operatorName,
            }
          : undefined,
      };
    });

    return {
      items: enriched,
      pagination: buildPaginationMeta(total, pagination),
    };
  }

  /**
   * Get single ticket by ID with full reply history and resolved user/booking metadata
   */
  public async getTicketById(id: string): Promise<any> {
    const prisma = getPrismaClient();

    const ticket = await prisma.supportTicket.findUnique({
      where: { id },
      include: {
        replies: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!ticket) {
      throw new NotFoundError(`Support ticket with ID '${id}' not found`);
    }

    const userIds = Array.from(
      new Set(
        [
          ticket.userId,
          ticket.assignedTo,
          ...ticket.replies.map((r) => r.authorId),
        ].filter((v): v is string => Boolean(v))
      )
    );

    const [users, booking] = await Promise.all([
      userIds.length
        ? prisma.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, email: true, firstName: true, lastName: true, phone: true },
          })
        : Promise.resolve([]),
      ticket.bookingId
        ? prisma.booking.findUnique({
            where: { id: ticket.bookingId },
            select: { id: true, bookingNumber: true, operatorName: true },
          })
        : Promise.resolve(null),
    ]);

    const userMap = new Map(users.map((u) => [u.id, u]));
    const customer = ticket.userId ? userMap.get(ticket.userId) : undefined;
    const assigned = ticket.assignedTo ? userMap.get(ticket.assignedTo) : undefined;

    return {
      ...ticket,
      user: customer
        ? {
            email: customer.email,
            phone: customer.phone,
            fullName: `${customer.firstName || ''} ${customer.lastName || ''}`.trim() || customer.email,
          }
        : undefined,
      assignedAgent: assigned
        ? {
            email: assigned.email,
            fullName: `${assigned.firstName || ''} ${assigned.lastName || ''}`.trim() || assigned.email,
          }
        : undefined,
      booking: booking
        ? {
            bookingNumber: booking.bookingNumber,
            operatorName: booking.operatorName,
          }
        : undefined,
      replies: ticket.replies.map((r) => {
        const sender = userMap.get(r.authorId);
        return {
          ...r,
          senderId: r.authorId,
          senderRole: r.authorType,
          sender: sender
            ? {
                email: sender.email,
                fullName: `${sender.firstName || ''} ${sender.lastName || ''}`.trim() || sender.email,
              }
            : undefined,
        };
      }),
    };
  }

  /**
   * Create a support ticket (admin-initiated)
   */
  public async createTicket(input: CreateTicketInput, adminId: string): Promise<any> {
    const prisma = getPrismaClient();
    const ticketNumber = generateTicketNumber();

    const ticket = await prisma.supportTicket.create({
      data: {
        ticketNumber,
        userId: input.userId,
        bookingId: input.bookingId,
        subject: input.subject,
        description: input.description,
        category: input.category,
        priority: (input.priority as SupportTicketPriority) || SupportTicketPriority.MEDIUM,
        assignedTo: input.assignedTo,
        status: SupportTicketStatus.OPEN,
      },
    });

    await prisma.adminActivityLog.create({
      data: {
        adminId,
        action: 'CREATE_SUPPORT_TICKET',
        module: 'support-management',
        resourceType: 'support_ticket',
        resourceId: ticket.id,
        details: { ticketNumber, category: input.category },
      },
    });

    this.logger.info({ ticketId: ticket.id, ticketNumber, adminId }, 'Support ticket created');
    return ticket;
  }

  /**
   * Update support ticket status, priority, or assignment
   */
  public async updateTicket(id: string, input: UpdateTicketInput, adminId: string): Promise<any> {
    const prisma = getPrismaClient();

    const existing = await prisma.supportTicket.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError(`Support ticket with ID '${id}' not found`);
    }

    const data: any = {
      ...(input.status !== undefined && { status: input.status as SupportTicketStatus }),
      ...(input.priority !== undefined && { priority: input.priority as SupportTicketPriority }),
      ...(input.category !== undefined && { category: input.category }),
      ...(input.assignedTo !== undefined && { assignedTo: input.assignedTo }),
    };

    if (input.status === 'RESOLVED' && existing.status !== 'RESOLVED') {
      data.resolvedAt = new Date();
    }

    if (input.status === 'CLOSED' && existing.status !== 'CLOSED') {
      data.closedAt = new Date();
    }

    const updated = await prisma.supportTicket.update({
      where: { id },
      data,
    });

    await prisma.adminActivityLog.create({
      data: {
        adminId,
        action: 'UPDATE_SUPPORT_TICKET',
        module: 'support-management',
        resourceType: 'support_ticket',
        resourceId: id,
        details: { changes: input },
      },
    });

    this.logger.info({ ticketId: id, adminId }, 'Support ticket updated');
    return updated;
  }

  /**
   * Add reply or internal note to a support ticket
   */
  public async replyToTicket(
    ticketId: string,
    input: CreateTicketReplyInput,
    authorId: string,
    authorType: string
  ): Promise<any> {
    const prisma = getPrismaClient();

    const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
    if (!ticket) {
      throw new NotFoundError(`Support ticket with ID '${ticketId}' not found`);
    }

    const reply = await prisma.$transaction(async (tx) => {
      const createdReply = await tx.supportTicketReply.create({
        data: {
          ticketId,
          authorId,
          authorType,
          message: input.message,
          isInternal: input.isInternal ?? false,
        },
      });

      if (!input.isInternal && ticket.status === SupportTicketStatus.OPEN) {
        await tx.supportTicket.update({
          where: { id: ticketId },
          data: { status: SupportTicketStatus.IN_PROGRESS },
        });
      }

      await tx.adminActivityLog.create({
        data: {
          adminId: authorId,
          action: input.isInternal ? 'ADD_TICKET_INTERNAL_NOTE' : 'REPLY_SUPPORT_TICKET',
          module: 'support-management',
          resourceType: 'support_ticket',
          resourceId: ticketId,
          details: { replyId: createdReply.id, isInternal: input.isInternal },
        },
      });

      return createdReply;
    });

    this.logger.info({ ticketId, replyId: reply.id, authorId }, 'Support ticket reply added');
    return reply;
  }
}
