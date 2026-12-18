"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ResendEmailService = void 0;
const axios_1 = __importDefault(require("axios"));
const env_1 = require("../../config/env");
const database_1 = require("../../infrastructure/database");
const logger_1 = require("../../infrastructure/logger");
const tickets_service_1 = require("../../modules/tickets/tickets.service");
const client_1 = require("@prisma/client");
const dateTime_1 = require("../../shared/utils/dateTime");
const emailLogger = logger_1.logger.child({ module: 'resend-email' });
function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
function isDeliverableEmail(email) {
    if (!email)
        return false;
    const trimmed = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed))
        return false;
    // Synthetic placeholder emails for phone-only logins are not real mailboxes
    if (trimmed.endsWith('@mobile.aibus.app'))
        return false;
    return true;
}
class ResendEmailService {
    static instance;
    constructor() { }
    static getInstance() {
        if (!ResendEmailService.instance) {
            ResendEmailService.instance = new ResendEmailService();
        }
        return ResendEmailService.instance;
    }
    async sendEmail(params) {
        if (!env_1.env.RESEND_API_KEY) {
            emailLogger.warn('RESEND_API_KEY is not configured; skipping email delivery');
            return { skipped: true, reason: 'RESEND_API_KEY_MISSING' };
        }
        if (!isDeliverableEmail(params.to)) {
            emailLogger.info({ to: params.to }, 'Skipping email delivery for non-deliverable or synthetic address');
            return { skipped: true, reason: 'NON_DELIVERABLE_ADDRESS' };
        }
        const payload = {
            from: `AiBus Tickets <${env_1.env.RESEND_FROM_EMAIL}>`,
            to: [params.to.trim()],
            subject: params.subject,
            html: params.html,
            ...(params.attachments?.length ? { attachments: params.attachments } : {}),
        };
        let lastError = null;
        for (let attempt = 1; attempt <= 3; attempt++) {
            try {
                const response = await axios_1.default.post('https://api.resend.com/emails', payload, {
                    headers: {
                        Authorization: `Bearer ${env_1.env.RESEND_API_KEY}`,
                        'Content-Type': 'application/json',
                    },
                    timeout: 15000,
                });
                return { id: response.data?.id };
            }
            catch (err) {
                lastError = err;
                const status = err?.response?.status;
                const retriable = status === 429 || (status >= 500 && status < 600) || !status;
                emailLogger.warn({
                    attempt,
                    status,
                    err: err?.response?.data || err?.message,
                    to: params.to,
                }, 'Resend email request failed');
                if (!retriable || attempt === 3)
                    break;
                await new Promise((r) => setTimeout(r, 500 * attempt));
            }
        }
        throw lastError || new Error('Failed to send email via Resend');
    }
    async sendBookingConfirmationEmail(bookingId, overrideRecipient, options) {
        const prisma = (0, database_1.getPrismaClient)();
        const booking = await prisma.booking.findUnique({
            where: { id: bookingId },
            include: {
                seats: true,
                passengers: true,
                ticket: true,
            },
        });
        if (!booking) {
            emailLogger.warn({ bookingId }, 'Booking not found for confirmation email');
            return { sent: false, skipped: true };
        }
        const recipient = (overrideRecipient || booking.contactEmail || '').trim();
        if (!isDeliverableEmail(recipient)) {
            return { sent: false, skipped: true };
        }
        // Idempotency: ensure we do not send duplicate confirmation emails for the same booking unless forced
        if (!options?.force) {
            const alreadySent = await prisma.notification.findFirst({
                where: {
                    bookingId: booking.id,
                    channel: client_1.NotificationChannel.EMAIL,
                    type: client_1.NotificationType.BOOKING_CONFIRMATION,
                    status: client_1.NotificationStatus.SENT,
                },
            });
            if (alreadySent) {
                emailLogger.info({ bookingId }, 'Confirmation email already sent (idempotent)');
                return { sent: true, skipped: true };
            }
        }
        const ticketNo = booking.providerTicketNo || booking.ticket?.ticketNumber || booking.bookingNumber;
        const pnrNo = booking.providerPnrNo || booking.ticket?.pnrNumber || booking.bookingNumber;
        // Create/fetch pending notification log row
        const notification = await prisma.notification.create({
            data: {
                userId: booking.userId,
                bookingId: booking.id,
                channel: client_1.NotificationChannel.EMAIL,
                type: client_1.NotificationType.BOOKING_CONFIRMATION,
                status: client_1.NotificationStatus.PENDING,
                recipient,
                payload: {
                    bookingNumber: booking.bookingNumber,
                    ticketNumber: ticketNo,
                    pnrNumber: pnrNo,
                },
            },
        });
        try {
            // Generate official PDF ticket attachment
            let attachments = [];
            try {
                const pdfResult = await tickets_service_1.TicketsService.getInstance().generateTicketPdfBuffer(booking.id, booking.userId ?? undefined);
                attachments = [
                    {
                        filename: pdfResult.fileName,
                        content: pdfResult.buffer.toString('base64'),
                    },
                ];
            }
            catch (pdfErr) {
                emailLogger.warn({ bookingId, err: pdfErr?.message }, 'Could not attach PDF to confirmation email; sending HTML ticket');
            }
            const contextJourney = booking.passengerContext?.journey || {};
            const pickupSnap = booking.pickupSnapshot || {};
            const dropoffSnap = booking.dropoffSnapshot || {};
            const depParts = (0, dateTime_1.parseGdsWallClock)(pickupSnap.departureDateTime || contextJourney.departureTime || booking.pickupTime, booking.journeyDate);
            const arrParts = (0, dateTime_1.parseGdsWallClock)(dropoffSnap.arrivalDateTime || contextJourney.arrivalTime || booking.dropoffTime, booking.journeyDate);
            const depTime = depParts?.time || '—';
            const arrTime = arrParts?.time || '—';
            const depDateStr = (0, dateTime_1.formatIstDate)(depParts?.date || booking.journeyDate, true);
            const arrDateStr = (0, dateTime_1.formatIstDate)(arrParts?.date || booking.journeyDate, true);
            const duration = (0, dateTime_1.computeDurationLabel)(depParts?.isoIst || booking.pickupTime, arrParts?.isoIst || booking.dropoffTime, contextJourney.duration);
            const bookedAtStr = (0, dateTime_1.formatUtcInstantInIst)(booking.confirmedAt || booking.createdAt);
            const amenities = Array.isArray(contextJourney.amenities) && contextJourney.amenities.length > 0
                ? contextJourney.amenities
                : ['Live GPS Tracking', 'Charging Point', 'Emergency Exit', 'Reading Light'];
            const policyRows = Array.isArray(booking.cancellationPolicy) ? booking.cancellationPolicy : [];
            const policyHtml = policyRows.length > 0
                ? policyRows
                    .map((rule) => {
                    const mins = Number(rule.Mins || 0);
                    const pct = Number(rule.Pct ?? 100);
                    const refundPct = Math.max(0, 100 - pct);
                    const label = mins === 0
                        ? 'After departure / Last minute'
                        : mins >= 1440
                            ? `More than ${Math.round(mins / 1440)} day(s) before departure`
                            : `${Math.round(mins / 60)} hrs before departure`;
                    return `<tr><td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;color:#374151;">${escapeHtml(label)}</td><td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;font-weight:600;color:#111827;text-align:right;">${refundPct}% Refund</td></tr>`;
                })
                    .join('')
                : '<tr><td style="padding:8px 10px;color:#374151;" colspan="2">Standard operator cancellation rules apply.</td></tr>';
            const passengersHtml = booking.passengers
                .map((p) => `<tr>
              <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;font-weight:600;color:#111827;">${escapeHtml(p.name)}</td>
              <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;color:#4b5563;">${p.gender === 'F' ? 'Female' : 'Male'}, ${p.age} yrs</td>
              <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:right;"><span style="background:#111827;color:#ffffff;padding:3px 8px;border-radius:6px;font-weight:700;font-size:12px;">${escapeHtml(p.seatNo)}</span></td>
            </tr>`)
                .join('');
            const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1.0" /></head>
<body style="margin:0;padding:0;background:#f4f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f4f6;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb;">
          <tr>
            <td style="background:#d84e55;padding:20px 24px;color:#ffffff;">
              <div style="font-size:22px;font-weight:800;letter-spacing:-0.5px;">AiBus</div>
              <div style="font-size:14px;opacity:0.95;margin-top:4px;">Your bus ticket is confirmed!</div>
            </td>
          </tr>
          <tr>
            <td style="background:#1f2937;padding:20px 24px;color:#ffffff;">
              <table width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <div style="font-size:18px;font-weight:700;">${escapeHtml(booking.fromCityName)} &rarr; ${escapeHtml(booking.toCityName)}</div>
                    <div style="font-size:13px;color:#d1d5db;margin-top:4px;">${escapeHtml(booking.operatorName)} &bull; ${escapeHtml(booking.busType)}</div>
                  </td>
                  <td align="right" style="vertical-align:top;">
                    <div style="font-size:11px;color:#9ca3af;text-transform:uppercase;">Ticket #</div>
                    <div style="font-size:14px;font-weight:700;">${escapeHtml(ticketNo)}</div>
                  </td>
                </tr>
              </table>
              <table width="100%" cellspacing="0" cellpadding="0" style="margin-top:16px;border-top:1px solid #374151;padding-top:14px;">
                <tr>
                  <td width="40%">
                    <div style="font-size:20px;font-weight:700;">${escapeHtml(depTime)}</div>
                    <div style="font-size:12px;color:#d1d5db;">${escapeHtml(depDateStr)}</div>
                    <div style="font-size:12px;color:#9ca3af;margin-top:2px;">${escapeHtml(booking.pickupLocation)}</div>
                  </td>
                  <td width="20%" align="center" style="font-size:12px;color:#9ca3af;">${escapeHtml(duration)}</td>
                  <td width="40%" align="right">
                    <div style="font-size:20px;font-weight:700;">${escapeHtml(arrTime)}</div>
                    <div style="font-size:12px;color:#d1d5db;">${escapeHtml(arrDateStr)}</div>
                    <div style="font-size:12px;color:#9ca3af;margin-top:2px;">${escapeHtml(booking.dropoffLocation)}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 24px;">
              <table width="100%" cellspacing="0" cellpadding="0" style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;padding:12px 14px;margin-bottom:18px;">
                <tr>
                  <td style="font-size:12px;color:#6b7280;">Booking ID: <strong style="color:#111827;">${escapeHtml(booking.bookingNumber)}</strong></td>
                  <td align="right" style="font-size:12px;color:#6b7280;">PNR: <strong style="color:#111827;">${escapeHtml(pnrNo)}</strong></td>
                </tr>
                <tr>
                  <td colspan="2" style="font-size:11px;color:#6b7280;padding-top:6px;">Booked on ${escapeHtml(bookedAtStr)} IST</td>
                </tr>
              </table>

              <h3 style="margin:0 0 8px;font-size:14px;color:#111827;">Passenger Details</h3>
              <table width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e5e7eb;border-radius:8px;border-collapse:collapse;margin-bottom:18px;font-size:13px;">
                <thead>
                  <tr style="background:#f3f4f6;text-align:left;">
                    <th style="padding:8px 10px;color:#4b5563;">Name</th>
                    <th style="padding:8px 10px;color:#4b5563;">Details</th>
                    <th style="padding:8px 10px;color:#4b5563;text-align:right;">Seat</th>
                  </tr>
                </thead>
                <tbody>${passengersHtml}</tbody>
              </table>

              <h3 style="margin:0 0 8px;font-size:14px;color:#111827;">Fare Summary</h3>
              <table width="100%" cellspacing="0" cellpadding="0" style="font-size:13px;margin-bottom:18px;">
                <tr><td style="padding:4px 0;color:#4b5563;">Base Fare</td><td align="right" style="color:#111827;">&#8377;${Number(booking.baseFare).toFixed(2)}</td></tr>
                <tr><td style="padding:4px 0;color:#4b5563;">Taxes &amp; Charges</td><td align="right" style="color:#111827;">&#8377;${Number(booking.serviceTax).toFixed(2)}</td></tr>
                ${Number(booking.discountAmount) > 0 ? `<tr><td style="padding:4px 0;color:#15803d;">Coupon Discount</td><td align="right" style="color:#15803d;">-&#8377;${Number(booking.discountAmount).toFixed(2)}</td></tr>` : ''}
                ${Number(booking.walletAmount) > 0 ? `<tr><td style="padding:4px 0;color:#15803d;">AiBus Wallet</td><td align="right" style="color:#15803d;">-&#8377;${Number(booking.walletAmount).toFixed(2)}</td></tr>` : ''}
                <tr><td style="padding:8px 0 0;border-top:1px solid #e5e7eb;font-weight:700;color:#111827;">Total Paid</td><td align="right" style="padding:8px 0 0;border-top:1px solid #e5e7eb;font-weight:700;color:#d84e55;font-size:15px;">&#8377;${Number(booking.totalFare).toFixed(2)}</td></tr>
              </table>

              <h3 style="margin:0 0 8px;font-size:14px;color:#111827;">Amenities &amp; Facilities</h3>
              <p style="margin:0 0 18px;font-size:12px;color:#4b5563;line-height:1.6;">${escapeHtml(amenities.join(' • '))}</p>

              <h3 style="margin:0 0 8px;font-size:14px;color:#111827;">Cancellation Policy</h3>
              <table width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e5e7eb;border-radius:8px;border-collapse:collapse;font-size:12px;">
                <tbody>${policyHtml}</tbody>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background:#f9fafb;padding:14px 24px;border-top:1px solid #e5e7eb;font-size:11px;color:#6b7280;text-align:center;">
              Your official PDF e-ticket is attached to this email. Please carry a valid government photo ID during boarding.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
            const result = await this.sendEmail({
                to: recipient,
                subject: `AiBus Ticket Confirmed: ${booking.fromCityName} to ${booking.toCityName} (PNR: ${pnrNo})`,
                html,
                attachments,
            });
            await prisma.notification.update({
                where: { id: notification.id },
                data: {
                    status: result.skipped ? client_1.NotificationStatus.PENDING : client_1.NotificationStatus.SENT,
                    sentAt: result.skipped ? null : new Date(),
                    payload: {
                        bookingNumber: booking.bookingNumber,
                        ticketNumber: ticketNo,
                        pnrNumber: pnrNo,
                        resendId: result.id ?? null,
                    },
                },
            });
            emailLogger.info({ bookingId, recipient, resendId: result.id }, 'Booking confirmation email processed');
            return { sent: !result.skipped, id: result.id, skipped: result.skipped };
        }
        catch (err) {
            await prisma.notification.update({
                where: { id: notification.id },
                data: {
                    status: client_1.NotificationStatus.FAILED,
                    retryCount: { increment: 1 },
                },
            });
            emailLogger.error({ bookingId, recipient, err: err?.message }, 'Failed to send booking confirmation email');
            throw err;
        }
    }
}
exports.ResendEmailService = ResendEmailService;
//# sourceMappingURL=resendEmailService.js.map