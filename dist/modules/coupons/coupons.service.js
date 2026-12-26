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
            terms.push(`Use code ${code} to get ${val}% ${maxD ? `up to ₹${maxD} ` : ''}discount on bus bookings.`);
        }
        else {
            terms.push(`Use code ${code} to get flat ₹${val} discount on bus bookings.`);
        }
        if (minOrder)
            terms.push(`Offer applicable for minimum ticket value of ₹${minOrder}.`);
        terms.push('Offer valid only for bus ticket bookings on AiBus mobile app and website.');
        if (coupon?.usageLimitPerUser)
            terms.push(`Sign in to use this code. Limit of ${coupon.usageLimitPerUser} per account.`);
        return terms;
    }
    /**
     * Helper to format a coupon record for consistent mobile client consumption
     */
    formatCoupon(c, userUsedCount) {
        const val = Number(c.value);
        const isPct = c.type === client_1.CouponType.PERCENTAGE;
        const maxD = c.maxDiscount ? Number(c.maxDiscount) : null;
        const minOrder = c.minOrderValue ? Number(c.minOrderValue) : null;
        const perUserLimit = c.usageLimitPerUser ? Number(c.usageLimitPerUser) : null;
        let discountBadge = isPct ? `${val}% OFF` : `₹${val} OFF`;
        if (isPct && maxD) {
            discountBadge = `UPTO ₹${maxD} OFF`;
        }
        const title = c.description || (isPct ? `Save ${val}% on bus tickets` : `Save flat ₹${val} on bus tickets`);
        const subtitle = minOrder ? `Min. booking amount ₹${minOrder}` : 'No minimum booking amount';
        const expiryDate = new Date(c.validUntil);
        const formattedExpiry = 'Valid till ' + expiryDate.toLocaleDateString('en-IN', {
            day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
        });
        const hoursRemaining = (expiryDate.getTime() - Date.now()) / (1000 * 60 * 60);
        const isExpiringSoon = hoursRemaining > 0 && hoursRemaining <= 72;
        const rawRoutes = Array.isArray(c.applicableRoutes)
            ? c.applicableRoutes
                .map((r) => ({
                fromCityId: Number(r?.fromCityId),
                toCityId: Number(r?.toCityId),
            }))
                .filter((r) => Number.isFinite(r.fromCityId) && Number.isFinite(r.toCityId))
            : null;
        const rawOperators = Array.isArray(c.applicableOperators)
            ? c.applicableOperators.map((op) => String(op).trim()).filter(Boolean)
            : null;
        const userRemainingUses = userUsedCount !== undefined && perUserLimit !== null
            ? Math.max(0, perUserLimit - userUsedCount)
            : null;
        return {
            id: c.id,
            code: c.code.toUpperCase(),
            category: 'Bus',
            title,
            subtitle,
            type: c.type,
            value: val,
            maxDiscount: maxD,
            minOrderValue: minOrder,
            usageLimitPerUser: perUserLimit,
            applicableRoutes: rawRoutes && rawRoutes.length > 0 ? rawRoutes : null,
            applicableOperators: rawOperators && rawOperators.length > 0 ? rawOperators : null,
            isExpiringSoon,
            ...(userUsedCount !== undefined ? { userUsedCount, userRemainingUses } : {}),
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
    async listActiveCoupons(query, userId) {
        const normalizedCategory = query.category?.trim().toLowerCase();
        if (normalizedCategory && normalizedCategory !== 'all' && normalizedCategory !== 'bus') {
            return { items: [], total: 0 };
        }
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
        if (query.q && query.q.trim()) {
            const term = query.q.trim();
            where.AND = [
                {
                    OR: [
                        { code: { contains: term, mode: 'insensitive' } },
                        { description: { contains: term, mode: 'insensitive' } },
                    ],
                },
            ];
        }
        const orderBy = query.sort === 'EXPIRING_SOON'
            ? [{ validUntil: 'asc' }, { value: 'desc' }, { id: 'asc' }]
            : query.sort === 'NEWEST'
                ? [{ createdAt: 'desc' }, { id: 'asc' }]
                : [{ type: 'asc' }, { value: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }];
        const skip = (query.page - 1) * query.limit;
        const take = query.limit;
        const [total, coupons] = await Promise.all([
            prisma.coupon.count({ where }),
            prisma.coupon.findMany({
                where,
                skip,
                take,
                orderBy,
            }),
        ]);
        const usageByCouponId = new Map();
        if (userId && coupons.length > 0) {
            const usages = await prisma.couponUsage.groupBy({
                by: ['couponId'],
                where: {
                    userId,
                    couponId: { in: coupons.map((c) => c.id) },
                },
                _count: { _all: true },
            });
            for (const row of usages) {
                usageByCouponId.set(row.couponId, row._count._all);
            }
        }
        return {
            items: coupons.map((c) => this.formatCoupon(c, userId ? (usageByCouponId.get(c.id) ?? 0) : undefined)),
            total,
        };
    }
    /**
     * Get single coupon details by code
     */
    async getCouponByCode(code, userId) {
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
        const userUsedCount = userId
            ? await prisma.couponUsage.count({ where: { couponId: coupon.id, userId } })
            : undefined;
        return this.formatCoupon(coupon, userUsedCount);
    }
    /**
     * Real customer coupon savings summary for Offers hub
     */
    async getUserSavingsSummary(userId) {
        if (!userId) {
            return {
                totalCouponSavings: 0,
                totalTripsWithSavings: 0,
                walletBalance: 0,
                usedCouponCodes: [],
            };
        }
        const prisma = (0, database_1.getPrismaClient)();
        const [user, savingsAgg, usages] = await Promise.all([
            prisma.user.findUnique({
                where: { id: userId },
                select: { walletBalance: true },
            }),
            prisma.booking.aggregate({
                where: {
                    userId,
                    cancelledAt: null,
                    status: 'CONFIRMED',
                    discountAmount: { gt: 0 },
                },
                _sum: { discountAmount: true },
                _count: { _all: true },
            }),
            prisma.couponUsage.findMany({
                where: { userId },
                select: { coupon: { select: { code: true } } },
                orderBy: { appliedAt: 'desc' },
                take: 25,
            }),
        ]);
        const usedCouponCodes = Array.from(new Set(usages.map((u) => u.coupon.code.toUpperCase()).filter(Boolean)));
        return {
            totalCouponSavings: Math.round(Number(savingsAgg._sum.discountAmount ?? 0) * 100) / 100,
            totalTripsWithSavings: savingsAgg._count._all,
            walletBalance: Math.round(Number(user?.walletBalance ?? 0) * 100) / 100,
            usedCouponCodes,
        };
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