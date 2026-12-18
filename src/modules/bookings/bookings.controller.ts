import { Request, Response, NextFunction } from 'express';
import { BookingsService } from './bookings.service';
import { ApiResponse } from '../../shared/utils/response';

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

  public getUserBookings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user.sub;
      const bookings = await this.bookingsService.getUserBookings(userId, req.query.limit || req.query.cursor || req.query.filter ? {
        limit: Number(req.query.limit || 20), cursor: req.query.cursor as string | undefined, filter: req.query.filter as string | undefined,
      } : undefined);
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
