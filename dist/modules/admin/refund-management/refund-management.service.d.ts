import { PaginatedResult } from '../admin.utils';
import { ListRefundsQuery, RefundStatsQuery, ProcessRefundBody, ManualRefundBody } from './refund-management.validation';
export declare class RefundManagementService {
    private static instance;
    private readonly logger;
    static getInstance(): RefundManagementService;
    /**
     * List refunds with pagination, search, status/destination, amount, and date range filters
     */
    listRefunds(query: ListRefundsQuery): Promise<PaginatedResult<any>>;
    /**
     * Lookup a booking and its refundable balances for Manual Refund creation
     */
    lookupBookingForRefund(queryText: string): Promise<any>;
    /**
     * Get refund details by ID with complete relations
     */
    getRefundById(id: string): Promise<any>;
    /**
     * Process a pending/failed refund via Cashfree gateway OR settle manually with bank UTR
     */
    processRefund(id: string, adminId: string, bodyOrNotes?: ProcessRefundBody | string): Promise<any>;
    /**
     * Create a manual refund for a booking (Wallet instant credit OR Cashfree/Manual Bank settlement)
     */
    createManualRefund(input: ManualRefundBody, adminId: string): Promise<any>;
    /**
     * Reverse/cancel a PENDING or FAILED refund record with audit reason
     */
    reverseRefund(id: string, adminId: string, reason: string): Promise<any>;
    /**
     * Retry a failed refund via the background refund queue
     */
    retryRefund(id: string, adminId: string): Promise<any>;
    /**
     * Aggregate refund statistics (supports optional date & destination filter)
     */
    getRefundStats(query?: RefundStatsQuery): Promise<any>;
}
//# sourceMappingURL=refund-management.service.d.ts.map