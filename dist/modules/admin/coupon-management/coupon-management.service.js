"use strict";
// ---------------------------------------------------------------------------
// Admin Coupon Management — Service
// Coupon creation, updates, lifecycle control, and usage analytics
// ---------------------------------------------------------------------------
Object.defineProperty(exports, "__esModule", { value: true });
exports.CouponManagementService = void 0;
const client_1 = require("@prisma/client");
const database_1 = require("../../../infrastructure/database");
const logger_1 = require("../../../infrastructure/logger");
const errors_1 = require("../../../shared/errors");
const admin_utils_1 = require("../admin.utils");
class CouponManagementService {
    static instance;
    logger = logger_1.logger.child({ module: 'admin-coupon-management' });
    static getInstance() {
        if (!CouponManagementService.instance) {
            CouponManagementService.instance = new CouponManagementService();
        }
        return CouponManagementService.instance;
    }
    /**
     * List coupons with pagination and filtering
     */
    async listCoupons(query) {
        const prisma = (0, database_1.getPrismaClient)();
        const pagination = (0, admin_utils_1.buildPagination)(query);
        const { skip, take } = pagination;
        const where = {};
        if (query.search) {
            where.OR = [
                { code: { contains: query.search, mode: 'insensitive' } },
                { description: { contains: query.search, mode: 'insensitive' } },
            ];
        }
        if (query.type) {
            where.type = query.type;
        }
        if (query.status) {
            where.status = query.status;
        }
        const dateFilter = (0, admin_utils_1.buildDateFilter)(query.startDate, query.endDate, 'createdAt');
        if (dateFilter) {
            Object.assign(where, dateFilter);
        }
        const orderBy = {};
        if (query.sortBy) {
            orderBy[query.sortBy] = query.sortOrder || 'desc';
        }
        else {
            orderBy.createdAt = 'desc';
        }
        const [total, coupons] = await Promise.all([
            prisma.coupon.count({ where }),
            prisma.coupon.findMany({
                where,
                skip,
                take,
                orderBy,
                include: {
                    _count: {
                        select: { usages: true },
                    },
                },
            }),
        ]);
        return {
            items: coupons,
            pagination: (0, admin_utils_1.buildPaginationMeta)(total, pagination),
        };
    }
    /**
     * Get single coupon details
     */
    async getCouponById(id) {
        const prisma = (0, database_1.getPrismaClient)();
        const coupon = await prisma.coupon.findUnique({
            where: { id },
            include: {
                _count: {
                    select: { usages: true },
                },
            },
        });
        if (!coupon) {
            throw new errors_1.NotFoundError(`Coupon with ID '${id}' not found`);
        }
        return coupon;
    }
    /**
     * Create a new coupon
     */
    async createCoupon(input, adminId) {
        const prisma = (0, database_1.getPrismaClient)();
        const existing = await prisma.coupon.findUnique({
            where: { code: input.code },
        });
        if (existing) {
            throw new errors_1.ConflictError(`Coupon with code '${input.code}' already exists`);
        }
        const coupon = await prisma.coupon.create({
            data: {
                code: input.code,
                type: input.type,
                value: input.value,
                maxDiscount: input.maxDiscount,
                minOrderValue: input.minOrderValue,
                status: input.status || client_1.CouponStatus.ACTIVE,
                description: input.description,
                termsAndConditions: input.termsAndConditions,
                usageLimit: input.usageLimit,
                usageLimitPerUser: input.usageLimitPerUser ?? 1,
                applicableRoutes: input.applicableRoutes ? input.applicableRoutes : undefined,
                applicableOperators: input.applicableOperators ? input.applicableOperators : undefined,
                validFrom: new Date(input.validFrom),
                validUntil: new Date(input.validUntil),
                createdBy: adminId,
            },
        });
        await prisma.adminActivityLog.create({
            data: {
                adminId,
                action: 'CREATE_COUPON',
                module: 'coupon-management',
                resourceType: 'coupon',
                resourceId: coupon.id,
                details: { code: coupon.code, type: coupon.type, value: input.value },
            },
        });
        this.logger.info({ couponId: coupon.id, adminId, code: coupon.code }, 'Coupon created');
        return coupon;
    }
    /**
     * Update coupon configuration
     */
    async updateCoupon(id, input, adminId) {
        const prisma = (0, database_1.getPrismaClient)();
        const existing = await prisma.coupon.findUnique({ where: { id } });
        if (!existing) {
            throw new errors_1.NotFoundError(`Coupon with ID '${id}' not found`);
        }
        if (input.code && input.code !== existing.code) {
            const codeConflict = await prisma.coupon.findUnique({ where: { code: input.code } });
            if (codeConflict) {
                throw new errors_1.ConflictError(`Coupon code '${input.code}' already exists`);
            }
        }
        const updated = await prisma.coupon.update({
            where: { id },
            data: {
                ...(input.code !== undefined && { code: input.code }),
                ...(input.type !== undefined && { type: input.type }),
                ...(input.value !== undefined && { value: input.value }),
                ...(input.maxDiscount !== undefined && { maxDiscount: input.maxDiscount }),
                ...(input.minOrderValue !== undefined && { minOrderValue: input.minOrderValue }),
                ...(input.status !== undefined && { status: input.status }),
                ...(input.description !== undefined && { description: input.description }),
                ...(input.termsAndConditions !== undefined && { termsAndConditions: input.termsAndConditions }),
                ...(input.usageLimit !== undefined && { usageLimit: input.usageLimit }),
                ...(input.usageLimitPerUser !== undefined && { usageLimitPerUser: input.usageLimitPerUser }),
                ...(input.applicableRoutes !== undefined && { applicableRoutes: input.applicableRoutes }),
                ...(input.applicableOperators !== undefined && { applicableOperators: input.applicableOperators }),
                ...(input.validFrom !== undefined && { validFrom: new Date(input.validFrom) }),
                ...(input.validUntil !== undefined && { validUntil: new Date(input.validUntil) }),
            },
        });
        await prisma.adminActivityLog.create({
            data: {
                adminId,
                action: 'UPDATE_COUPON',
                module: 'coupon-management',
                resourceType: 'coupon',
                resourceId: id,
                details: { changes: input },
            },
        });
        this.logger.info({ couponId: id, adminId }, 'Coupon updated');
        return updated;
    }
    /**
     * Deactivate a coupon
     */
    async deactivateCoupon(id, adminId) {
        const prisma = (0, database_1.getPrismaClient)();
        const existing = await prisma.coupon.findUnique({ where: { id } });
        if (!existing) {
            throw new errors_1.NotFoundError(`Coupon with ID '${id}' not found`);
        }
        const updated = await prisma.coupon.update({
            where: { id },
            data: { status: client_1.CouponStatus.DISABLED },
        });
        await prisma.adminActivityLog.create({
            data: {
                adminId,
                action: 'DEACTIVATE_COUPON',
                module: 'coupon-management',
                resourceType: 'coupon',
                resourceId: id,
            },
        });
        this.logger.info({ couponId: id, adminId }, 'Coupon deactivated');
        return updated;
    }
    /**
     * Get usage history for a coupon
     */
    async getCouponUsage(couponId, query) {
        const prisma = (0, database_1.getPrismaClient)();
        const coupon = await prisma.coupon.findUnique({ where: { id: couponId } });
        if (!coupon) {
            throw new errors_1.NotFoundError(`Coupon with ID '${couponId}' not found`);
        }
        const pagination = (0, admin_utils_1.buildPagination)(query);
        const { skip, take } = pagination;
        const [total, usages] = await Promise.all([
            prisma.couponUsage.count({ where: { couponId } }),
            prisma.couponUsage.findMany({
                where: { couponId },
                skip,
                take,
                orderBy: { appliedAt: 'desc' },
            }),
        ]);
        const userIds = Array.from(new Set(usages.map((u) => u.userId).filter(Boolean)));
        const bookingIds = Array.from(new Set(usages.map((u) => u.bookingId).filter((v) => Boolean(v))));
        const [users, bookings] = await Promise.all([
            userIds.length
                ? prisma.user.findMany({
                    where: { id: { in: userIds } },
                    select: { id: true, email: true, firstName: true, lastName: true },
                })
                : Promise.resolve([]),
            bookingIds.length
                ? prisma.booking.findMany({
                    where: { id: { in: bookingIds } },
                    select: { id: true, bookingNumber: true, totalFare: true, status: true },
                })
                : Promise.resolve([]),
        ]);
        const userMap = new Map(users.map((u) => [u.id, u]));
        const bookingMap = new Map(bookings.map((b) => [b.id, b]));
        const enriched = usages.map((u) => {
            const user = userMap.get(u.userId);
            const booking = u.bookingId ? bookingMap.get(u.bookingId) : undefined;
            return {
                ...u,
                discountAmount: Number(u.discount),
                usedAt: u.appliedAt,
                user: user
                    ? {
                        email: user.email,
                        fullName: `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email,
                    }
                    : undefined,
                booking: booking
                    ? {
                        bookingNumber: booking.bookingNumber,
                        totalFare: Number(booking.totalFare),
                        status: booking.status,
                    }
                    : undefined,
            };
        });
        return {
            items: enriched,
            pagination: (0, admin_utils_1.buildPaginationMeta)(total, pagination),
        };
    }
}
exports.CouponManagementService = CouponManagementService;
//# sourceMappingURL=coupon-management.service.js.map