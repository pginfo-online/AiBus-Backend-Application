import { EventEmitter } from 'node:events';
import { logger } from '../../infrastructure/logger';

export interface BookingStatusEvent {
  bookingId: string;
  status: string;
  paymentStatus?: string;
  ticketNumber?: string | null;
  pnrNumber?: string | null;
  reason?: string;
  updatedAt: string;
}

const emitter = new EventEmitter();
emitter.setMaxListeners(500);

const channelFor = (bookingId: string) => `booking:${bookingId.toLowerCase()}`;

/**
 * Publishes a real-time booking status update to in-process SSE listeners.
 * Designed as a low-latency notification hint; clients always treat DB state as authoritative.
 */
export function emitBookingStatus(event: Omit<BookingStatusEvent, 'updatedAt'> & { updatedAt?: string }): void {
  const payload: BookingStatusEvent = {
    ...event,
    updatedAt: event.updatedAt ?? new Date().toISOString(),
  };
  try {
    emitter.emit(channelFor(payload.bookingId), payload);
  } catch (err) {
    logger.warn({ err, bookingId: payload.bookingId }, 'Failed to emit booking status event');
  }
}

/**
 * Subscribes to status updates for a specific booking.
 * Returns an unsubscribe function that must be called when the stream closes.
 */
export function subscribeBookingStatus(
  bookingId: string,
  listener: (event: BookingStatusEvent) => void,
): () => void {
  const channel = channelFor(bookingId);
  emitter.on(channel, listener);
  return () => {
    emitter.off(channel, listener);
  };
}

export const TERMINAL_BOOKING_STATUSES = new Set([
  'HOLD_EXPIRED',
  'HOLD_FAILED',
  'CONFIRMED',
  'BOOKING_FAILED',
  'CANCELLED',
  'REFUNDED',
]);
