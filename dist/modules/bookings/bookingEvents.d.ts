export interface BookingStatusEvent {
    bookingId: string;
    status: string;
    paymentStatus?: string;
    ticketNumber?: string | null;
    pnrNumber?: string | null;
    reason?: string;
    updatedAt: string;
}
/**
 * Publishes a real-time booking status update to in-process SSE listeners and
 * broadcasts across replicas when Redis Pub/Sub is available.
 * Clients always treat database state as authoritative.
 */
export declare function emitBookingStatus(event: Omit<BookingStatusEvent, 'updatedAt'> & {
    updatedAt?: string;
}): void;
/**
 * Subscribes to status updates for a specific booking.
 * Returns an unsubscribe function that must be called when the stream closes.
 */
export declare function subscribeBookingStatus(bookingId: string, listener: (event: BookingStatusEvent) => void): () => void;
export declare const TERMINAL_BOOKING_STATUSES: Set<string>;
//# sourceMappingURL=bookingEvents.d.ts.map