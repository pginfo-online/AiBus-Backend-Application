import { Request, Response, NextFunction } from 'express';
export declare class UsersController {
    private usersService;
    constructor();
    getProfile: (req: Request, res: Response, next: NextFunction) => Promise<void>;
    updateProfile: (req: Request, res: Response, next: NextFunction) => Promise<void>;
    getWallet: (req: Request, res: Response, next: NextFunction) => Promise<void>;
    createWalletTopupIntent: (req: Request, res: Response, next: NextFunction) => Promise<void>;
    verifyWalletTopup: (req: Request, res: Response, next: NextFunction) => Promise<void>;
}
//# sourceMappingURL=users.controller.d.ts.map