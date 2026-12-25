import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import type Redis from 'ioredis';
import { env } from '../../config/env';
import { logger } from '../../infrastructure/logger';
import { getRedisClient, isRedisAvailable } from '../../infrastructure/redis';

export interface BookingStatusEvent {
  bookingId: string;
  status: string;
  paymentStatus?: string;
  ticketNumber?: string | null;
  pnrNumber?: string | null;
  reason?: string;
  updatedAt: string;
}

interface RedisEventEnvelope {
  origin: string;
  event: BookingStatusEvent;
}

const INSTANCE_ID = randomUUID();
const PUBSUB_CHANNEL = `${env.REDIS_KEY_PREFIX}booking-status-events`;

const emitter = new EventEmitter();
emitter.setMaxListeners(500);

let subscriber: Redis | null = null;
let subscriberInitPromise: Promise<void> | null = null;
let activeListeners = 0;

const channelFor = (bookingId: string) => `booking:${bookingId.toLowerCase()}`;

function ensureRedisSubscriber(): void {
  if (subscriber || subscriberInitPromise || !isRedisAvailable()) {
    return;
  }
  const baseClient = getRedisClient();
  if (typeof baseClient.duplicate !== 'function') {
    return;
  }

  subscriberInitPromise = (async () => {
    try {
      const sub = baseClient.duplicate({ lazyConnect: true });
      sub.on('error', err => {
        logger.debug({ err: err.message }, 'Booking events Redis subscriber error');
      });
      sub.on('message', (channel, raw) => {
        if (channel !== PUBSUB_CHANNEL) return;
        try {
          const parsed = JSON.parse(raw) as RedisEventEnvelope;
          if (!parsed?.event?.bookingId || parsed.origin === INSTANCE_ID) return;
          emitter.emit(channelFor(parsed.event.bookingId), parsed.event);
        } catch {
          // Ignore malformed pubsub frames
        }
      });
      await sub.connect();
      await sub.subscribe(PUBSUB_CHANNEL);
      subscriber = sub;
      if (activeListeners === 0) {
        await cleanupRedisSubscriber();
      }
    } catch (err: any) {
      logger.debug({ err: err?.message }, 'Booking events Redis pubsub inactive; using local emitter');
    } finally {
      subscriberInitPromise = null;
    }
  })();
}

async function cleanupRedisSubscriber(): Promise<void> {
  const sub = subscriber;
  subscriber = null;
  if (!sub) return;
  try {
    sub.removeAllListeners();
    await sub.quit();
  } catch {
    try {
      sub.disconnect();
    } catch {}
  }
}

/**
 * Publishes a real-time booking status update to in-process SSE listeners and
 * broadcasts across replicas when Redis Pub/Sub is available.
 * Clients always treat database state as authoritative.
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

  if (isRedisAvailable()) {
    try {
      const envelope: RedisEventEnvelope = { origin: INSTANCE_ID, event: payload };
      void getRedisClient().publish(PUBSUB_CHANNEL, JSON.stringify(envelope)).catch(() => {});
    } catch {
      // Non-fatal: SSE polling fallback catches up if Redis publish fails
    }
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

export const TERMINAL_BOOKING_STATUSES = new Set([
  'HOLD_EXPIRED',
  'HOLD_FAILED',
  'CONFIRMED',
  'BOOKING_FAILED',
  'CANCELLED',
  'REFUNDED',
]);
