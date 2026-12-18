"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CouponsService = void 0;
const client_1 = require("@prisma/client");
const database_1 = require("../../infrastructure/database");
const logger_1 = require("../../infrastructure/logger");
const errors_1 = require("../../shared/errors");
class CouponsService {
    static instance;
    couponLogger = logger_1.logger.child({ module: 'coupons-service' });
    static getInstance() {
        if (!CouponsService.instance) {
            CouponsService.instance = new CouponsService();
        }
        return CouponsService.instance;
    }
    /**
     * Format terms and conditions string into a structured array of points
     */
    parseTermsAndConditions(rawTerms, coupon) {
        if (rawTerms && rawTerms.trim()) {
            return rawTerms
                .split('\n')
                .map((line) => line.replace(/^[0-9]+[.)]\s*/, '').trim())
                .filter(Boolean);
        }
        // Default terms based on coupon attributes (matching redBus ref-4 standard)
        const terms = [];
        const code = coupon?.code || 'COUPON';
        const val = coupon?.value ? Number(coupon.value) : 10;
        const isPct = coupon?.type === client_1.CouponType.PERCENTAGE;
        const maxD = coupon?.maxDiscount ? Number(coupon.maxDiscount) : null;
        const minOrder = coupon?.minOrderValue ? Number(coupon.minOrderValue) : 0;
        if (isPct) {
            terms.push(`Use code ${code} to get ${val}% ${maxD ? `upto ₹${maxD} ` : ''}discount on bus bookings.`);
        }
        else {
            terms.push(`Use code ${code} to get flat ₹${val} discount on bus bookings.`);
        }
        if (minOrder)
            terms.push(`Offer applicable for minimum ticket value of Rs ${minOrder}.`);
        terms.push('Offer valid only for bus ticket bookings on AiBus mobile app and website.');
        if (coupon?.usageLimitPerUser)
            terms.push(`Sign in to use this code. Limit of ${coupon.usageLimitPerUser} per account.`);
        return terms;
    }
    /**
     * Helper to format a coupon record for consistent mobile client consumption
     */
    formatCoupon(c) {
        const val = Number(c.value);
        const isPct = c.type === client_1.CouponType.PERCENTAGE;
        const maxD = c.maxDiscount ? Number(c.maxDiscount) : null;
        let discountBadge = isPct ? `${val}% OFF` : `₹${val} OFF`;
        if (isPct && maxD) {
            discountBadge = `UPTO ₹${maxD} OFF`;
        }
        const title = c.description || (isPct ? `Save ${val}% on bus tickets` : `Save flat Rs ${val} on bus tickets`);
        const subtitle = c.minOrderValue ? `Min. booking amount ₹${Number(c.minOrderValue)}` : 'No minimum booking amount';
        const expiryDate = new Date(c.validUntil);
        const formattedExpiry = 'Valid till ' + expiryDate.toLocaleDateString('en-IN', {
            day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
        });
        return {
            id: c.id,
            code: c.code.toUpperCase(),
            category: 'Bus',
            title,
            subtitle,
            type: c.type,
            value: val,
            maxDiscount: maxD,
            minOrderValue: c.minOrderValue ? Number(c.minOrderValue) : null,
            discountBadge,
            validUntil: c.validUntil.toISOString(),
            formattedExpiry,
            description: c.description || title,
            termsAndConditions: this.parseTermsAndConditions(c.termsAndConditions, c),
        };
    }
    /**
     * List all active, valid coupons for mobile display
     */
    async listActiveCoupons(query) {
        const prisma = (0, database_1.getPrismaClient)();
        const now = new Date();
        const where = {
            status: client_1.CouponStatus.ACTIVE,
            OR: [{ usageLimit: null }, { usedCount: { lt: prisma.coupon.fields.usageLimit } }],
            validFrom: { lte: now },
            validUntil: { gte: now },
        };
        if (query.type) {
            where.type = query.type;
        }
        const skip = (query.page - 1) * query.limit;
        const take = query.limit;
        const [total, coupons] = await Promise.all([
            prisma.coupon.count({ where }),
            prisma.coupon.findMany({
                where,
                skip,
                take,
                orderBy: [{ type: 'asc' }, { value: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
            }),
        ]);
        return {
            items: coupons.map((c) => this.formatCoupon(c)),
            total,
        };
    }
    /**
     * Get single coupon details by code
     */
    async getCouponByCode(code) {
        const prisma = (0, database_1.getPrismaClient)();
        const normalizedCode = code.trim().toUpperCase();
        const coupon = await prisma.coupon.findUnique({
            where: { code: normalizedCode },
        });
        const now = new Date();
        if (!coupon || coupon.status !== client_1.CouponStatus.ACTIVE || coupon.validFrom > now || coupon.validUntil < now ||
            (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit)) {
            throw new errors_1.NotFoundError('Coupon');
        }
        return this.formatCoupon(coupon);
    }
    /**
     * Authoritative coupon validation and discount calculation
     */
    async validateCoupon(input) {
        const prisma = (0, database_1.getPrismaClient)();
        const normalizedCode = input.code.trim().toUpperCase();
        const totalFare = Number(input.totalFare);
        if (isNaN(totalFare) || totalFare <= 0) {
            throw new errors_1.ValidationError('Invalid total fare for coupon validation');
        }
        const coupon = await prisma.coupon.findUnique({
            where: { code: normalizedCode },
        });
        if (!coupon) {
            throw new errors_1.ValidationError(`Coupon '${normalizedCode}' is invalid or does not exist`);
        }
        // 1. Check status
        if (coupon.status !== client_1.CouponStatus.ACTIVE) {
            throw new errors_1.ValidationError(`Coupon '${normalizedCode}' is no longer active`);
        }
        // 2. Check validity dates
        const now = new Date();
        if (now < new Date(coupon.validFrom)) {
            throw new errors_1.ValidationError(`Coupon '${normalizedCode}' is not active yet`);
        }
        if (now > new Date(coupon.validUntil)) {
            throw new errors_1.ValidationError(`Coupon '${normalizedCode}' has expired`);
        }
        // 3. Check overall usage limit
        if (coupon.usageLimit !== null && coupon.usageLimit !== undefined && coupon.usedCount >= coupon.usageLimit) {
            throw new errors_1.ValidationError(`Coupon '${normalizedCode}' maximum usage limit has been reached`);
        }
        // 4. Check minimum order value
        if (coupon.minOrderValue !== null && coupon.minOrderValue !== undefined) {
            const minVal = Number(coupon.minOrderValue);
            if (totalFare < minVal) {
                throw new errors_1.ValidationError(`Coupon '${normalizedCode}' requires a minimum booking amount of ₹${minVal}. Current fare: ₹${totalFare}`);
            }
        }
        // 5. Check per-user usage limit if user is authenticated
        if (coupon.usageLimitPerUser) {
            if (!input.userId)
                throw new errors_1.ValidationError('Sign in to apply this coupon');
            const userUsageCount = await prisma.couponUsage.count({
                where: {
                    couponId: coupon.id,
                    userId: input.userId,
                },
            });
            if (userUsageCount >= coupon.usageLimitPerUser) {
                throw new errors_1.ValidationError(`You have already used coupon '${normalizedCode}' the maximum permitted number of times (${coupon.usageLimitPerUser})`);
            }
        }
        // 6. Check applicable routes (if configured)
        if (coupon.applicableRoutes) {
            const routes = coupon.applicableRoutes;
            if (Array.isArray(routes) && routes.length > 0) {
                const routeMatch = routes.some((r) => Number(r.fromCityId) === input.fromCityId && Number(r.toCityId) === input.toCityId);
                if (!routeMatch) {
                    throw new errors_1.ValidationError(`Coupon '${normalizedCode}' is not applicable on this route`);
                }
            }
        }
        // 7. Check applicable operators (if configured)
        if (coupon.applicableOperators) {
            const ops = coupon.applicableOperators;
            if (Array.isArray(ops) && ops.length > 0) {
                const opMatch = ops.some((op) => input.operatorName?.trim().toLowerCase() === String(op).trim().toLowerCase());
                if (!opMatch) {
                    throw new errors_1.ValidationError(`Coupon '${normalizedCode}' is only valid for selected operators: ${ops.join(', ')}`);
                }
            }
        }
        // 8. Calculate Authoritative Discount
        let calculatedDiscount = 0;
        const couponVal = Number(coupon.value);
        if (coupon.type === client_1.CouponType.FLAT) {
            calculatedDiscount = Math.min(couponVal, totalFare);
        }
        else if (coupon.type === client_1.CouponType.PERCENTAGE) {
            const rawPctDiscount = (totalFare * couponVal) / 100;
            if (coupon.maxDiscount !== null && coupon.maxDiscount !== undefined) {
                const maxD = Number(coupon.maxDiscount);
                calculatedDiscount = Math.min(rawPctDiscount, maxD);
            }
            else {
                calculatedDiscount = rawPctDiscount;
            }
            calculatedDiscount = Math.min(calculatedDiscount, totalFare);
        }
        // Round to 2 decimal places
        const discountAmount = Math.round(calculatedDiscount * 100) / 100;
        const finalPayableAmount = Math.round(Math.max(0, totalFare - discountAmount) * 100) / 100;
        if (finalPayableAmount < 1)
            throw new errors_1.ValidationError("This offer requires a payable fare of at least INR 1");
        this.couponLogger.info({
            code: normalizedCode,
            totalFare,
            discountAmount,
            finalPayableAmount,
            userId: input.userId,
        }, 'Coupon validated successfully');
        return {
            valid: true,
            coupon: this.formatCoupon(coupon),
            discountAmount,
            originalFare: totalFare,
            finalPayableAmount,
        };
    }
    async releaseCheckoutCoupon(bookingId, tx) {
        const usages = await tx.couponUsage.findMany({ where: { bookingId } });
        for (const usage of usages) {
            await tx.$queryRaw `SELECT id FROM coupons WHERE id = ${usage.couponId}::uuid FOR UPDATE`;
            const removed = await tx.couponUsage.deleteMany({ where: { id: usage.id } });
            if (removed.count)
                await tx.coupon.update({ where: { id: usage.couponId }, data: { usedCount: { decrement: 1 } } });
        }
    }
    /**
     * Record coupon usage upon successful booking confirmation / payment
     */
    async recordCouponUsage(couponId, userId, bookingId, discount, txClient) {
        const record = async (tx) => {
            // Lock the coupon row before checking the usage entry so concurrent confirmations serialize.
            await tx.$queryRaw `SELECT id FROM coupons WHERE id = ${couponId}::uuid FOR UPDATE`;
            const existing = await tx.couponUsage.findFirst({ where: { couponId, bookingId }, select: { id: true } });
            if (existing)
                return;
            const coupon = await tx.coupon.findUniqueOrThrow({ where: { id: couponId } });
            if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit)
                throw new errors_1.ValidationError('Coupon usage limit reached');
            if (coupon.usageLimitPerUser && await tx.couponUsage.count({ where: { couponId, userId } }) >= coupon.usageLimitPerUser)
                throw new errors_1.ValidationError('Coupon usage limit reached for this account');
            await tx.couponUsage.create({ data: { couponId, userId, bookingId, discount } });
            await tx.coupon.update({ where: { id: couponId }, data: { usedCount: { increment: 1 } } });
        };
        try {
            if (txClient)
                await record(txClient);
            else
                await (0, database_1.getPrismaClient)().$transaction(record);
            this.couponLogger.info({ couponId, userId, bookingId, discount }, 'Recorded coupon usage successfully');
        }
        catch (err) {
            this.couponLogger.error({ err: err.message, couponId, bookingId }, 'Failed to record coupon usage');
            if (txClient)
                throw err;
        }
    }
}
exports.CouponsService = CouponsService;
//# sourceMappingURL=coupons.service.js.map