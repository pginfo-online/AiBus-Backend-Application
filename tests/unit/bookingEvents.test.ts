import { describe, expect, it, vi } from 'vitest';
import {
  emitBookingStatus,
  subscribeBookingStatus,
  TERMINAL_BOOKING_STATUSES,
} from '../../src/modules/bookings/bookingEvents';

describe('bookingEvents real-time pub/sub', () => {
  it('delivers booking status updates case-insensitively and unsubscribes cleanly', () => {
    const id = '11111111-2222-4333-8444-555555555555';
    const listener = vi.fn();
    const unsubscribe = subscribeBookingStatus(id, listener);

    emitBookingStatus({
      bookingId: id.toUpperCase(),
      status: 'PAYMENT_SUCCESS',
      paymentStatus: 'SUCCESS',
    });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0]).toMatchObject({
      bookingId: id.toUpperCase(),
      status: 'PAYMENT_SUCCESS',
      paymentStatus: 'SUCCESS',
    });
    expect(typeof listener.mock.calls[0][0].updatedAt).toBe('string');

    unsubscribe();
    emitBookingStatus({ bookingId: id, status: 'CONFIRMED' });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('marks expected terminal statuses so SSE streams close cleanly', () => {
    for (const status of ['HOLD_FAILED', 'HOLD_EXPIRED', 'CONFIRMED', 'BOOKING_FAILED', 'CANCELLED', 'REFUNDED']) {
      expect(TERMINAL_BOOKING_STATUSES.has(status)).toBe(true);
    }
    for (const status of ['HELD', 'PAYMENT_FAILED', 'PAYMENT_PENDING', 'PAYMENT_SUCCESS', 'BOOKING_REQUESTED', 'BOOKING_UNKNOWN']) {
      expect(TERMINAL_BOOKING_STATUSES.has(status)).toBe(false);
    }
  });
});
