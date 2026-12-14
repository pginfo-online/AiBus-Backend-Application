/**
 * Canonical IST (Asia/Kolkata) date/time parsing & formatting utilities.
 *
 * Mantis GDS returns schedule & point timestamps as IST wall-clock strings
 * (e.g. "2026-12-17 12:16:00" or legacy "2026-12-17T12:16:00.000Z" where the
 * clock digits are already local Indian time). True system timestamps such as
 * createdAt / confirmedAt are UTC Date instants and are converted to IST.
 */
export declare const IST_TIMEZONE = "Asia/Kolkata";
export interface WallClockParts {
    date: string;
    time: string;
    fullTime: string;
    isoIst: string;
    epochMs: number;
}
/**
 * Returns today's date in Asia/Kolkata as YYYY-MM-DD.
 */
export declare function getTodayIst(): string;
/**
 * Parses a GDS wall-clock datetime or time string into canonical IST parts.
 * Accepts "2026-12-17 12:16:00", "2026-12-17T12:16:00.000Z", "2026-12-17", or "12:16".
 */
export declare function parseGdsWallClock(value?: string | Date | null, fallbackDate?: string): WallClockParts | null;
/**
 * Formats a YYYY-MM-DD or wall-clock datetime as "17 Dec 2026" or "Thu, 17 Dec 2026".
 */
export declare function formatIstDate(value?: string | Date | null, includeWeekday?: boolean): string;
/**
 * Formats a true UTC Date/ISO timestamp (e.g. confirmedAt, createdAt) into IST "14 Dec 2026, 09:15".
 */
export declare function formatUtcInstantInIst(value?: string | Date | null): string;
/**
 * Computes reporting time (default 15 minutes before boarding time) safely from any time/datetime string.
 */
export declare function computeReportingTime(pickupTime?: string | null, minutesBefore?: number): string;
/**
 * Computes duration label "12h 05m" from departure & arrival wall-clock strings.
 */
export declare function computeDurationLabel(departure?: string | null, arrival?: string | null, fallbackDuration?: string | null): string;
/**
 * Checks whether a GDS "showTill" (Booking Valid Till) timestamp has passed in IST.
 */
export declare function isShowTillExpired(showTill?: string | null): boolean;
//# sourceMappingURL=dateTime.d.ts.map