"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TERMINAL_BOOKING_STATUSES = void 0;
exports.emitBookingStatus = emitBookingStatus;
exports.subscribeBookingStatus = subscribeBookingStatus;
const node_events_1 = require("node:events");
const logger_1 = require("../../infrastructure/logger");
const emitter = new node_events_1.EventEmitter();
emitter.setMaxListeners(500);
const channelFor = (bookingId) => `booking:${bookingId.toLowerCase()}`;
/**
 * Publishes a real-time booking status update to in-process SSE listeners.
 * Designed as a low-latency notification hint; clients always treat DB state as authoritative.
 */
function emitBookingStatus(event) {
    const payload = {
        ...event,
        updatedAt: event.updatedAt ?? new Date().toISOString(),
    };
    try {
        emitter.emit(channelFor(payload.bookingId), payload);
    }
    catch (err) {
        logger_1.logger.warn({ err, bookingId: payload.bookingId }, 'Failed to emit booking status event');
    }
}
/**
 * Subscribes to status updates for a specific booking.
 * Returns an unsubscribe function that must be called when the stream closes.
 */
function subscribeBookingStatus(bookingId, listener) {
    const channel = channelFor(bookingId);
    emitter.on(channel, listener);
    return () => {
        emitter.off(channel, listener);
    };
}
exports.TERMINAL_BOOKING_STATUSES = new Set([
    'HOLD_EXPIRED',
    'HOLD_FAILED',
    'CONFIRMED',
    'BOOKING_FAILED',
    'CANCELLED',
    'REFUNDED',
]);
//# sourceMappingURL=bookingEvents.js.map