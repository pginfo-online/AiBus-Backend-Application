"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TERMINAL_BOOKING_STATUSES = void 0;
exports.emitBookingStatus = emitBookingStatus;
exports.subscribeBookingStatus = subscribeBookingStatus;
const node_events_1 = require("node:events");
const node_crypto_1 = require("node:crypto");
const env_1 = require("../../config/env");
const logger_1 = require("../../infrastructure/logger");
const redis_1 = require("../../infrastructure/redis");
const INSTANCE_ID = (0, node_crypto_1.randomUUID)();
const PUBSUB_CHANNEL = `${env_1.env.REDIS_KEY_PREFIX}booking-status-events`;
const emitter = new node_events_1.EventEmitter();
emitter.setMaxListeners(500);
let subscriber = null;
let subscriberInitPromise = null;
let activeListeners = 0;
const channelFor = (bookingId) => `booking:${bookingId.toLowerCase()}`;
function ensureRedisSubscriber() {
    if (subscriber || subscriberInitPromise || !(0, redis_1.isRedisAvailable)()) {
        return;
    }
    const baseClient = (0, redis_1.getRedisClient)();
    if (typeof baseClient.duplicate !== 'function') {
        return;
    }
    subscriberInitPromise = (async () => {
        try {
            const sub = baseClient.duplicate({ lazyConnect: true });
            sub.on('error', err => {
                logger_1.logger.debug({ err: err.message }, 'Booking events Redis subscriber error');
            });
            sub.on('message', (channel, raw) => {
                if (channel !== PUBSUB_CHANNEL)
                    return;
                try {
                    const parsed = JSON.parse(raw);
                    if (!parsed?.event?.bookingId || parsed.origin === INSTANCE_ID)
                        return;
                    emitter.emit(channelFor(parsed.event.bookingId), parsed.event);
                }
                catch {
                    // Ignore malformed pubsub frames
                }
            });
            await sub.connect();
            await sub.subscribe(PUBSUB_CHANNEL);
            subscriber = sub;
            if (activeListeners === 0) {
                await cleanupRedisSubscriber();
            }
        }
        catch (err) {
            logger_1.logger.debug({ err: err?.message }, 'Booking events Redis pubsub inactive; using local emitter');
        }
        finally {
            subscriberInitPromise = null;
        }
    })();
}
async function cleanupRedisSubscriber() {
    const sub = subscriber;
    subscriber = null;
    if (!sub)
        return;
    try {
        sub.removeAllListeners();
        await sub.quit();
    }
    catch {
        try {
            sub.disconnect();
        }
        catch { }
    }
}
/**
 * Publishes a real-time booking status update to in-process SSE listeners and
 * broadcasts across replicas when Redis Pub/Sub is available.
 * Clients always treat database state as authoritative.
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
    if ((0, redis_1.isRedisAvailable)()) {
        try {
            const envelope = { origin: INSTANCE_ID, event: payload };
            void (0, redis_1.getRedisClient)().publish(PUBSUB_CHANNEL, JSON.stringify(envelope)).catch(() => { });
        }
        catch {
            // Non-fatal: SSE polling fallback catches up if Redis publish fails
        }
    }
}
/**
 * Subscribes to status updates for a specific booking.
 * Returns an unsubscribe function that must be called when the stream closes.
 */
function subscribeBookingStatus(bookingId, listener) {
    const channel = channelFor(bookingId);
    activeListeners += 1;
    emitter.on(channel, listener);
    ensureRedisSubscriber();
    return () => {
        emitter.off(channel, listener);
        activeListeners = Math.max(0, activeListeners - 1);
        if (activeListeners === 0 && subscriber) {
            void cleanupRedisSubscriber();
        }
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