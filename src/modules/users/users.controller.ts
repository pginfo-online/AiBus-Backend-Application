import { Request, Response, NextFunction } from 'express';
import { UsersService } from './users.service';
import { ApiResponse } from '../../shared/utils/response';

export class UsersController {
  private usersService: UsersService;

  constructor() {
    this.usersService = UsersService.getInstance();
  }

  public getProfile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user.sub;
      const profile = await this.usersService.getProfile(userId);
      ApiResponse.success(res, profile, 'Profile retrieved');
    } catch (error) {
      next(error);
    }
  };

  public updateProfile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user.sub;
      const updated = await this.usersService.updateProfile(userId, req.body);
      ApiResponse.success(res, updated, 'Profile updated');
    } catch (error) {
      next(error);
    }
  };

  public getWallet = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user.sub;
      const wallet = await this.usersService.getWallet(userId);
      ApiResponse.success(res, wallet, 'Wallet details retrieved');
    } catch (error) {
      next(error);
    }
  };

  public createWalletTopupIntent = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user.sub;
      const intent = await this.usersService.createWalletTopupIntent(userId, req.body);
      ApiResponse.created(res, intent, 'Wallet top-up intent created');
    } catch (error) {
      next(error);
    }
  };

  public verifyWalletTopup = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user.sub;
      const wallet = await this.usersService.verifyWalletTopup(userId, req.body);
      ApiResponse.success(res, wallet, 'Wallet credited successfully');
    } catch (error) {
      next(error);
    }
  };
}
