// ---------------------------------------------------------------------------
// Admin Refund Management — Controller
// ---------------------------------------------------------------------------

import { Request, Response, NextFunction } from 'express';
import { RefundManagementService } from './refund-management.service';
import { ApiResponse } from '../../../shared/utils';

export class RefundManagementController {
  private readonly service = RefundManagementService.getInstance();

  public listRefunds = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.listRefunds(req.query as any);
      ApiResponse.paginated(res, result.items, result.pagination, 'Refunds retrieved successfully');
    } catch (error) {
      next(error);
    }
  };

  public getRefundById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = req.params.id as string;
      const refund = await this.service.getRefundById(id);
      ApiResponse.success(res, refund, 'Refund details retrieved successfully');
    } catch (error) {
      next(error);
    }
  };

  public lookupBookingForRefund = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const query = String(req.query.query || '');
      const result = await this.service.lookupBookingForRefund(query);
      ApiResponse.success(res, result, 'Booking refund eligibility retrieved');
    } catch (error) {
      next(error);
    }
  };

  public createManualRefund = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const adminId = req.user!.sub;
      const result = await this.service.createManualRefund(req.body, adminId);
      ApiResponse.created(res, result, 'Manual refund created successfully');
    } catch (error) {
      next(error);
    }
  };

  public processRefund = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const adminId = req.user!.sub;
      const id = req.params.id as string;
      const result = await this.service.processRefund(id, adminId, req.body);
      ApiResponse.success(
        res,
        result,
        req.body?.mode === 'MANUAL_SETTLEMENT'
          ? 'Refund marked as manually settled'
          : 'Refund scheduled for gateway processing'
      );
    } catch (error) {
      next(error);
    }
  };

  public reverseRefund = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const adminId = req.user!.sub;
      const id = req.params.id as string;
      const result = await this.service.reverseRefund(id, adminId, req.body.reason);
      ApiResponse.success(res, result, 'Refund reversed successfully');
    } catch (error) {
      next(error);
    }
  };

  public retryRefund = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const adminId = req.user!.sub;
      const id = req.params.id as string;
      const result = await this.service.retryRefund(id, adminId);
      ApiResponse.success(res, result, 'Refund retry scheduled successfully');
    } catch (error) {
      next(error);
    }
  };

  public getRefundStats = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const stats = await this.service.getRefundStats(req.query as any);
      ApiResponse.success(res, stats, 'Refund statistics retrieved successfully');
    } catch (error) {
      next(error);
    }
  };
}
