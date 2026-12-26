import { Prisma } from '@prisma/client';
import { CouponType } from '@prisma/client';
import { ListCouponsQuery, ValidateCouponInput } from './coupons.validation';
export interface CouponRouteRule {
    fromCityId: number;
    toCityId: number;
}
export interface FormattedCoupon {
    id: string;
    code: string;
    category: string;
    title: string;
    subtitle: string;
    type: CouponType;
    value: number;
    maxDiscount?: number | null;
    minOrderValue?: number | null;
    usageLimitPerUser?: number | null;
    applicableRoutes?: CouponRouteRule[] | null;
    applicableOperators?: string[] | null;
    isExpiringSoon: boolean;
    userUsedCount?: number;
    userRemainingUses?: number | null;
    discountBadge: string;
    validUntil: string;
    formattedExpiry: string;
    description: string;
    termsAndConditions: string[];
}
export interface UserSavingsSummary {
    totalCouponSavings: number;
    totalTripsWithSavings: number;
    walletBalance: number;
    usedCouponCodes: string[];
}
export declare class CouponsService {
    private static instance;
    private readonly couponLogger;
    static getInstance(): CouponsService;
    /**
     * Format terms and conditions string into a structured array of points
     */
    parseTermsAndConditions(rawTerms?: string | null, coupon?: any): string[];
    /**
     * Helper to format a coupon record for consistent mobile client consumption
     */
    formatCoupon(c: any, userUsedCount?: number): FormattedCoupon;
    /**
     * List all active, valid coupons for mobile display
     */
    listActiveCoupons(query: ListCouponsQuery, userId?: string): Promise<{
        items: FormattedCoupon[];
        total: number;
    }>;
    /**
     * Get single coupon details by code
     */
    getCouponByCode(code: string, userId?: string): Promise<FormattedCoupon>;
    /**
     * Real customer coupon savings summary for Offers hub
     */
    getUserSavingsSummary(userId?: string): Promise<UserSavingsSummary>;
    /**
     * Authoritative coupon validation and discount calculation
     */
    validateCoupon(input: ValidateCouponInput): Promise<{
        valid: boolean;
        coupon: FormattedCoupon;
        discountAmount: number;
        originalFare: number;
        finalPayableAmount: number;
    }>;
    releaseCheckoutCoupon(bookingId: string, tx: Prisma.TransactionClient): Promise<void>;
    /**
     * Record coupon usage upon successful booking confirmation / payment
     */
    recordCouponUsage(couponId: string, userId: string, bookingId: string, discount: number, txClient?: Prisma.TransactionClient): Promise<void>;
}
//# sourceMappingURL=coupons.service.d.ts.map