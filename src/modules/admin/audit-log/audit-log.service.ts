// ---------------------------------------------------------------------------
// Admin Audit Log — Service
// Security audit log queries, detail views, and compliance export generation
// ---------------------------------------------------------------------------

import { getPrismaClient } from '../../../infrastructure/database';
import { logger } from '../../../infrastructure/logger';
import { NotFoundError } from '../../../shared/errors';
import { buildPagination, buildPaginationMeta, buildDateFilter, PaginatedResult } from '../admin.utils';
import { ListAuditLogsQuery, ExportAuditLogsQuery } from './audit-log.validation';

export class AuditLogService {
  private static instance: AuditLogService;
  private readonly logger = logger.child({ module: 'admin-audit-log' });

  public static getInstance(): AuditLogService {
    if (!AuditLogService.instance) {
      AuditLogService.instance = new AuditLogService();
    }
    return AuditLogService.instance;
  }

  /**
   * List admin activity logs with filters and pagination
   */
  public async listAuditLogs(query: ListAuditLogsQuery): Promise<PaginatedResult<any>> {
    const prisma = getPrismaClient();
    const pagination = buildPagination(query);
    const { skip, take } = pagination;

    const where: any = {};

    if (query.adminId) {
      where.adminId = query.adminId;
    }

    if (query.module) {
      where.module = query.module;
    }

    if (query.action) {
      where.action = { contains: query.action, mode: 'insensitive' };
    }

    if (query.resourceType) {
      where.resourceType = query.resourceType;
    }

    if (query.resourceId) {
      where.resourceId = query.resourceId;
    }

    if (query.search) {
      const term = query.search.trim();
      where.OR = [
        { action: { contains: term, mode: 'insensitive' } },
        { module: { contains: term, mode: 'insensitive' } },
        { resourceType: { contains: term, mode: 'insensitive' } },
        { resourceId: { contains: term, mode: 'insensitive' } },
        { ipAddress: { contains: term, mode: 'insensitive' } },
      ];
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

    const [total, logs] = await Promise.all([
      prisma.adminActivityLog.count({ where }),
      prisma.adminActivityLog.findMany({
        where,
        skip,
        take,
        orderBy,
      }),
    ]);

    const adminIds = Array.from(new Set(logs.map((l) => l.adminId).filter(Boolean)));
    const admins = adminIds.length
      ? await prisma.user.findMany({
          where: { id: { in: adminIds } },
          select: { id: true, email: true, firstName: true, lastName: true, role: true },
        })
      : [];
    const adminMap = new Map(admins.map((a) => [a.id, a]));

    const enriched = logs.map((l) => {
      const admin = adminMap.get(l.adminId);
      return {
        ...l,
        admin: admin
          ? {
              email: admin.email,
              fullName: `${admin.firstName || ''} ${admin.lastName || ''}`.trim() || admin.email,
              role: admin.role,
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
   * Get single audit log entry by ID
   */
  public async getAuditLogById(id: string): Promise<any> {
    const prisma = getPrismaClient();

    const log = await prisma.adminActivityLog.findUnique({
      where: { id },
    });

    if (!log) {
      throw new NotFoundError(`Audit log with ID '${id}' not found`);
    }

    const admin = log.adminId
      ? await prisma.user.findUnique({
          where: { id: log.adminId },
          select: { id: true, email: true, firstName: true, lastName: true, role: true },
        })
      : null;

    return {
      ...log,
      admin: admin
        ? {
            email: admin.email,
            fullName: `${admin.firstName || ''} ${admin.lastName || ''}`.trim() || admin.email,
            role: admin.role,
          }
        : undefined,
    };
  }

  /**
   * Fetch audit logs formatted for export (CSV or JSON)
   */
  public async getLogsForExport(query: ExportAuditLogsQuery): Promise<any[]> {
    const prisma = getPrismaClient();

    const where: any = {};

    if (query.adminId) {
      where.adminId = query.adminId;
    }

    if (query.module) {
      where.module = query.module;
    }

    if (query.action) {
      where.action = { contains: query.action, mode: 'insensitive' };
    }

    const dateFilter = buildDateFilter(query.startDate, query.endDate, 'createdAt');
    if (dateFilter) {
      Object.assign(where, dateFilter);
    }

    const logs = await prisma.adminActivityLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });

    return logs.map((log) => ({
      id: log.id,
      adminId: log.adminId,
      action: log.action,
      module: log.module,
      resourceType: log.resourceType,
      resourceId: log.resourceId || '',
      ipAddress: log.ipAddress || '',
      userAgent: log.userAgent || '',
      requestId: log.requestId || '',
      createdAt: log.createdAt.toISOString(),
      details: log.details ? JSON.stringify(log.details) : '',
    }));
  }
}
