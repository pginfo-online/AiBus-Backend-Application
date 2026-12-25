import type { Prisma } from "@prisma/client";
export declare function expireUnpaidCheckout(bookingId: string, graceMs?: number): Promise<void>;
/**
 * Releases a newly held booking immediately when payment initiation fails due to
 * hold expiry or the supplier hold-cutoff window, returning any split-wallet deduction right away.
 */
export declare function releaseCutoffCheckout(bookingId: string): Promise<void>;
export declare function releaseExpiredReservation(tx: Prisma.TransactionClient, bookingId: string, graceMs: number): Promise<void>;
//# sourceMappingURL=expireCheckout.d.ts.map