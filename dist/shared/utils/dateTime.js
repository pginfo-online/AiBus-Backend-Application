"use strict";
/**
 * Canonical IST (Asia/Kolkata) date/time parsing & formatting utilities.
 *
 * Mantis GDS returns schedule & point timestamps as IST wall-clock strings
 * (e.g. "2026-12-17 12:16:00" or legacy "2026-12-17T12:16:00.000Z" where the
 * clock digits are already local Indian time). True system timestamps such as
 * createdAt / confirmedAt are UTC Date instants and are converted to IST.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.IST_TIMEZONE = void 0;
exports.getTodayIst = getTodayIst;
exports.parseGdsWallClock = parseGdsWallClock;
exports.formatIstDate = formatIstDate;
exports.formatUtcInstantInIst = formatUtcInstantInIst;
exports.computeReportingTime = computeReportingTime;
exports.computeDurationLabel = computeDurationLabel;
exports.isShowTillExpired = isShowTillExpired;
exports.IST_TIMEZONE = 'Asia/Kolkata';
/**
 * Returns today's date in Asia/Kolkata as YYYY-MM-DD.
 */
function getTodayIst() {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: exports.IST_TIMEZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
}
/**
 * Parses a GDS wall-clock datetime or time string into canonical IST parts.
 * Accepts "2026-12-17 12:16:00", "2026-12-17T12:16:00.000Z", "2026-12-17", or "12:16".
 */
function parseGdsWallClock(value, fallbackDate) {
    if (!value)
        return null;
    if (value instanceof Date) {
        if (isNaN(value.getTime()))
            return null;
        const date = new Intl.DateTimeFormat('en-CA', {
            timeZone: exports.IST_TIMEZONE,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(value);
        const fullTime = new Intl.DateTimeFormat('en-GB', {
            timeZone: exports.IST_TIMEZONE,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
        }).format(value);
        const time = fullTime.slice(0, 5);
        return {
            date,
            time,
            fullTime,
            isoIst: `${date}T${fullTime}+05:30`,
            epochMs: value.getTime(),
        };
    }
    const raw = String(value).trim();
    if (!raw || raw.toLowerCase().includes('invalid'))
        return null;
    // Case 1: Full datetime "YYYY-MM-DD HH:MM[:SS]" or "YYYY-MM-DDTHH:MM[:SS][.sssZ]"
    const dtMatch = raw.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (dtMatch) {
        const date = dtMatch[1];
        const hh = dtMatch[2].padStart(2, '0');
        const mm = dtMatch[3].padStart(2, '0');
        const ss = (dtMatch[4] || '00').padStart(2, '0');
        const fullTime = `${hh}:${mm}:${ss}`;
        const time = `${hh}:${mm}`;
        const isoIst = `${date}T${fullTime}+05:30`;
        const epochMs = Date.parse(isoIst);
        return { date, time, fullTime, isoIst, epochMs: Number.isNaN(epochMs) ? 0 : epochMs };
    }
    // Case 2: Date only "YYYY-MM-DD"
    const dMatch = raw.match(/^(\d{4}-\d{2}-\d{2})$/);
    if (dMatch) {
        const date = dMatch[1];
        const isoIst = `${date}T00:00:00+05:30`;
        return {
            date,
            time: '00:00',
            fullTime: '00:00:00',
            isoIst,
            epochMs: Date.parse(isoIst),
        };
    }
    // Case 3: Time only "HH:MM[:SS]" (optionally AM/PM)
    const tMatch = raw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
    if (tMatch) {
        let h = Number(tMatch[1]);
        const m = tMatch[2].padStart(2, '0');
        const s = (tMatch[3] || '00').padStart(2, '0');
        const ampm = tMatch[4]?.toUpperCase();
        if (ampm === 'PM' && h < 12)
            h += 12;
        if (ampm === 'AM' && h === 12)
            h = 0;
        const hh = String(h).padStart(2, '0');
        const date = (fallbackDate && /^\d{4}-\d{2}-\d{2}$/.test(fallbackDate))
            ? fallbackDate
            : getTodayIst();
        const fullTime = `${hh}:${m}:${s}`;
        const time = `${hh}:${m}`;
        const isoIst = `${date}T${fullTime}+05:30`;
        return { date, time, fullTime, isoIst, epochMs: Date.parse(isoIst) };
    }
    return null;
}
/**
 * Formats a YYYY-MM-DD or wall-clock datetime as "17 Dec 2026" or "Thu, 17 Dec 2026".
 */
function formatIstDate(value, includeWeekday = false) {
    const parts = parseGdsWallClock(value);
    if (!parts)
        return '—';
    const d = new Date(`${parts.date}T12:00:00+05:30`);
    if (isNaN(d.getTime()))
        return parts.date;
    return d.toLocaleDateString('en-IN', {
        timeZone: exports.IST_TIMEZONE,
        ...(includeWeekday ? { weekday: 'short' } : {}),
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
}
/**
 * Formats a true UTC Date/ISO timestamp (e.g. confirmedAt, createdAt) into IST "14 Dec 2026, 09:15".
 */
function formatUtcInstantInIst(value) {
    const d = value ? new Date(value) : new Date();
    const safe = isNaN(d.getTime()) ? new Date() : d;
    const datePart = safe.toLocaleDateString('en-IN', {
        timeZone: exports.IST_TIMEZONE,
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
    const timePart = safe.toLocaleTimeString('en-IN', {
        timeZone: exports.IST_TIMEZONE,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    });
    return `${datePart}, ${timePart}`;
}
/**
 * Computes reporting time (default 15 minutes before boarding time) safely from any time/datetime string.
 */
function computeReportingTime(pickupTime, minutesBefore = 15) {
    const parts = parseGdsWallClock(pickupTime);
    if (!parts)
        return '—';
    const [h, m] = parts.time.split(':').map(Number);
    let totalMins = h * 60 + m - minutesBefore;
    while (totalMins < 0)
        totalMins += 24 * 60;
    const repH = String(Math.floor(totalMins / 60) % 24).padStart(2, '0');
    const repM = String(totalMins % 60).padStart(2, '0');
    return `${repH}:${repM}`;
}
/**
 * Computes duration label "12h 05m" from departure & arrival wall-clock strings.
 */
function computeDurationLabel(departure, arrival, fallbackDuration) {
    if (fallbackDuration && typeof fallbackDuration === 'string') {
        const clean = fallbackDuration.trim();
        const hm = clean.match(/^(\d{1,2}):(\d{1,2})$/);
        if (hm) {
            return `${Number(hm[1])}h ${hm[2].padStart(2, '0')}m`;
        }
        if (/^\d+\s*h/i.test(clean))
            return clean;
    }
    const dep = parseGdsWallClock(departure);
    const arr = parseGdsWallClock(arrival);
    if (!dep || !arr)
        return '—';
    let diffMins = Math.round((arr.epochMs - dep.epochMs) / 60000);
    if (diffMins < 0)
        diffMins += 24 * 60;
    const hours = Math.floor(diffMins / 60);
    const mins = diffMins % 60;
    return `${hours}h ${String(mins).padStart(2, '0')}m`;
}
/**
 * Checks whether a GDS "showTill" (Booking Valid Till) timestamp has passed in IST.
 */
function isShowTillExpired(showTill) {
    const parts = parseGdsWallClock(showTill);
    if (!parts || !parts.epochMs)
        return false;
    return Date.now() > parts.epochMs;
}
//# sourceMappingURL=dateTime.js.map