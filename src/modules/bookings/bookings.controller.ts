import { env } from '../../config/env';
import { ConflictError } from '../../shared/errors';
import { Request, Response, NextFunction } from 'express';
import { BookingsService } from './bookings.service';
import { ApiResponse } from '../../shared/utils/response';
import { subscribeBookingStatus, TERMINAL_BOOKING_STATUSES } from './bookingEvents';

export class BookingsController {
  private bookingsService: BookingsService;

  constructor() {
    this.bookingsService = BookingsService.getInstance();
  }

  public createBooking = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.sub;
      const agentId = (req as any).agentId;
      const booking = await this.bookingsService.createBooking(req.body, userId, agentId);
      ApiResponse.created(res, booking, 'Booking initiated successfully');
    } catch (error) {
      next(error);
    }
  };

  public createCheckoutSession = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.sub;
      const agentId = (req as any).agentId;
      res.setHeader('Cache-Control', 'no-store');
      const expected = req.get('X-Cashfree-Environment');
      const actual = env.CASHFREE_URL === 'https://api.cashfree.com' ? 'production' : 'sandbox';
      if (expected && expected !== actual)
        throw new ConflictError('Payment environment mismatch. Use the sandbox server for test builds or install the store release.');
      const session = await this.bookingsService.createCheckoutSession(req.body, userId, agentId);
      ApiResponse.created(res, session, 'Checkout session created successfully');
    } catch (error) {
      next(error);
    }
  };

  public getBooking = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const booking = await this.bookingsService.getBooking(id, req.user?.sub);
      ApiResponse.success(res, booking);
    } catch (error) {
      next(error);
    }
  };

  public streamBookingEvents = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const booking = await this.bookingsService.getStreamSnapshot(id, req.user?.sub);
      if (res.destroyed) return;

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      if (typeof res.flushHeaders === 'function') res.flushHeaders();

      const send = (payload: unknown) => {
        if (res.writableEnded) return;
        res.write(`event: status\ndata: ${JSON.stringify(payload)}\n\n`);
      };

      const latestPayment = Array.isArray(booking.payments) ? booking.payments[0] : undefined;
      send({
        bookingId: booking.id,
        status: booking.status,
        paymentStatus: latestPayment?.status,
        ticketNumber: booking.providerTicketNo || booking.ticket?.ticketNumber || null,
        pnrNumber: booking.providerPnrNo || booking.ticket?.pnrNumber || null,
        updatedAt: new Date(booking.updatedAt).toISOString(),
      });

      if (TERMINAL_BOOKING_STATUSES.has(booking.status)) {
        res.end();
        return;
      }

      let closed = false;
      const cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(keepalive);
        clearTimeout(maxLife);
        unsubscribe();
        if (!res.writableEnded) res.end();
      };

      const unsubscribe = subscribeBookingStatus(booking.id, (event) => {
        send(event);
        if (TERMINAL_BOOKING_STATUSES.has(event.status)) {
          cleanup();
        }
      });

      const keepalive = setInterval(() => {
        if (!res.writableEnded) res.write(': keepalive\n\n');
      }, 15_000);

      // Cap SSE stream lifetime to avoid dangling sockets behind proxies.
      const maxLife = setTimeout(cleanup, 5 * 60_000);

      req.on('close', cleanup);
      res.on('close', cleanup);
    } catch (error) {
      next(error);
    }
  };

  public getUserBookings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user.sub;
      const bookings = await this.bookingsService.getUserBookings(
        userId,
        req.query.limit || req.query.cursor || req.query.filter || req.query.q
          ? {
              limit: Number(req.query.limit || 20),
              cursor: req.query.cursor as string | undefined,
              filter: req.query.filter as string | undefined,
              q: req.query.q ? String(req.query.q) : undefined,
            }
          : undefined,
      );
      ApiResponse.success(res, bookings);
    } catch (error) {
      next(error);
    }
  };

  public checkBookingStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const holdId = req.params.holdId || req.body?.holdId || req.body?.HoldId || (req.query?.holdId as string);
      const bookingId = req.params.id || req.body?.bookingId || (req.query?.bookingId as string);
      const bookingNumber = req.body?.bookingNumber || (req.query?.bookingNumber as string);

      const status = await this.bookingsService.checkBookingStatus({
        holdId,
        bookingId,
        bookingNumber,
      }, req.user?.sub);

      ApiResponse.success(res, status, status.Message || 'Booking status retrieved');
    } catch (error) {
      next(error);
    }
  };

  public lookupBooking = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { identifier, contact } = req.body as { identifier: string; contact: string };
      const booking = await this.bookingsService.lookupBooking(identifier, contact);
      ApiResponse.success(res, booking);
    } catch (error) {
      next(error);
    }
  };
}
