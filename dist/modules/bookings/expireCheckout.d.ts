import type { Prisma } from "@prisma/client";
export declare function expireUnpaidCheckout(bookingId: string): Promise<void>;
export declare function releaseExpiredReservation(tx: Prisma.TransactionClient, bookingId: string, graceMs: number): Promise<void>;
//# sourceMappingURL=expireCheckout.d.ts.map