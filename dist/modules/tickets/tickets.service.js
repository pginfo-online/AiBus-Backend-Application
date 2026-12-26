"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.TicketsService = void 0;
const database_1 = require("../../infrastructure/database");
const errors_1 = require("../../shared/errors");
const gdsAdapter_1 = require("../../providers/gds/gdsAdapter");
const ticketPdfGenerator_1 = require("../../infrastructure/pdf/ticketPdfGenerator");
class TicketsService {
    static instance;
    static getInstance() {
        return (this.instance ??= new TicketsService());
    }
    async getGdsBookingDetails(pnr, ticketNo, userId) {
        const booking = await (0, database_1.getPrismaClient)().booking.findFirst({
            where: {
                providerPnrNo: pnr, providerTicketNo: ticketNo,
            },
            select: { id: true, userId: true },
        });
        if (!booking || (booking.userId && booking.userId !== userId)) {
            throw new errors_1.NotFoundError("Booking");
        }
        return gdsAdapter_1.GdsAdapter.getInstance().getBookingDetails(pnr, ticketNo);
    }
    async refreshProviderDetails(bookingId) {
        const db = (0, database_1.getPrismaClient)();
        const booking = await db.booking.findUniqueOrThrow({
            where: { id: bookingId },
        });
        if (!booking.providerTicketNo ||
            !booking.providerPnrNo ||
            booking.status !== "CONFIRMED")
            return;
        const details = await gdsAdapter_1.GdsAdapter.getInstance().getBookingDetails(booking.providerPnrNo, booking.providerTicketNo);
        if (details.TicketNo &&
            String(details.TicketNo) !== booking.providerTicketNo)
            return;
        const pickup = booking.pickupSnapshot || {};
        const dropoff = booking.dropoffSnapshot || {};
        await db.booking.updateMany({
            where: { id: bookingId, version: booking.version, status: "CONFIRMED" },
            data: {
                ticketEnrichedAt: new Date(),
                operatorName: details.CompanyName || booking.operatorName,
                busType: details.BusTypeName || booking.busType,
                fromCityName: details.FromCityName || booking.fromCityName,
                toCityName: details.ToCityName || booking.toCityName,
                pickupLocation: details.PickupInfo?.PickupName || booking.pickupLocation,
                pickupSnapshot: {
                    ...pickup,
                    address: details.PickupInfo?.Address ?? pickup.address ?? null,
                    landmark: details.PickupInfo?.Landmark ?? pickup.landmark ?? null,
                    contact: details.PickupInfo?.Phone ?? pickup.contact ?? null,
                    departureDateTime: details.DepartureDateTime ?? pickup.departureDateTime ?? null,
                },
                dropoffSnapshot: {
                    ...dropoff,
                    arrivalDateTime: details.ArrivalDateTime ?? dropoff.arrivalDateTime ?? null,
                },
                ...(!booking.cancellationPolicy && Array.isArray(details.Cancellations)
                    ? { cancellationPolicy: details.Cancellations }
                    : {}),
            },
        });
    }
    async getTicketByBookingId(identifier, forceRefresh = false, userId) {
        const db = (0, database_1.getPrismaClient)();
        const where = /^[0-9a-f-]{36}$/i.test(identifier)
            ? { id: identifier }
            : { bookingNumber: identifier };
        const booking = await db.booking.findFirst({
            where: {
                ...where,
                ...(userId ? { OR: [{ userId }, ...("id" in where ? [{ userId: null }] : [])] } : { userId: null }),
            },
            include: {
                seats: true,
                passengers: true,
                ticket: {
                    select: {
                        id: true,
                        ticketNumber: true,
                        pnrNumber: true,
                        status: true,
                        pdfUrl: true,
                        generatedAt: true,
                    },
                },
                payments: {
                    select: {
                        id: true,
                        status: true,
                        amount: true,
                        gateway: true,
                        merchantTxnId: true,
                    },
                },
                cancellations: {
                    select: {
                        id: true,
                        status: true,
                        seatNos: true,
                        refundAmount: true,
                        chargeAmt: true,
                        createdAt: true,
                        lastError: true,
                    },
                },
                refunds: {
                    select: {
                        id: true,
                        amount: true,
                        status: true,
                        destination: true,
                        completedAt: true,
                    },
                },
            },
        });
        if (!booking || (!booking.userId && booking.id.toLowerCase() !== identifier.toLowerCase()))
            throw new errors_1.NotFoundError("Booking");
        // Read paths never issue tickets or manufacture operator identifiers.
        const issued = [
            "CONFIRMED",
            "CANCELLATION_REQUESTED",
            "CANCELLED",
            "REFUNDED",
        ].includes(booking.status);
        const rawDropoff = booking.dropoffSnapshot;
        const bookingWithCoupon = {
            ...booking,
            couponCode: rawDropoff?.couponMetadata?.code?.trim()?.toUpperCase() || null,
        };
        return {
            id: booking.ticket?.id || booking.id,
            bookingId: booking.id,
            ticketNumber: issued
                ? booking.providerTicketNo || booking.ticket?.ticketNumber || null
                : null,
            pnrNumber: issued
                ? booking.providerPnrNo || booking.ticket?.pnrNumber || null
                : null,
            status: booking.status,
            pdfUrl: booking.ticket?.pdfUrl || null,
            generatedAt: booking.ticket?.generatedAt || booking.confirmedAt || booking.createdAt,
            booking: bookingWithCoupon,
        };
    }
    async getTicketByTicketNumber(ticketNumber, userId) {
        if (!userId)
            throw new errors_1.NotFoundError("Ticket");
        const booking = await (0, database_1.getPrismaClient)().booking.findFirst({
            where: {
                userId,
                OR: [
                    { providerTicketNo: ticketNumber },
                    { providerPnrNo: ticketNumber },
                    { bookingNumber: ticketNumber },
                    { ticket: { ticketNumber } },
                ],
            },
            select: { id: true },
        });
        if (!booking)
            throw new errors_1.NotFoundError("Ticket");
        return this.getTicketByBookingId(booking.id, false, userId);
    }
    async generateTicketPdfBuffer(identifier, userId, allowTicketId = false) {
        // The short PDF route also accepts a ticket UUID for the signed-in owner.
        // Guest lookup remains restricted to the original booking reference.
        if (allowTicketId && userId && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(identifier)) {
            const ticket = await (0, database_1.getPrismaClient)().ticket.findFirst({
                where: { id: identifier, booking: { userId } },
                select: { bookingId: true },
            });
            identifier = ticket?.bookingId ?? identifier;
        }
        const details = await this.getTicketByBookingId(identifier, false, userId);
        if (!details.ticketNumber || !details.pnrNumber)
            throw new errors_1.NotFoundError("Confirmed operator ticket");
        const booking = details.booking;
        const journey = booking.passengerContext?.journey || {};
        const pickupSnap = booking.pickupSnapshot || {};
        const dropoffSnap = booking.dropoffSnapshot || {};
        const pdfData = {
            ...booking,
            pickupLocation: booking.pickupLocation,
            dropoffLocation: booking.dropoffLocation,
            departureTime: journey.departureTime || pickupSnap.departureDateTime || booking.pickupTime,
            arrivalTime: journey.arrivalTime || dropoffSnap.arrivalDateTime || booking.dropoffTime,
            duration: journey.duration || null,
            amenities: journey.amenities || [],
            cancellationPolicy: booking.cancellationPolicy || journey.cancellationPolicy || [],
            ticketNumber: details.ticketNumber,
            pnrNumber: details.pnrNumber,
            totalFare: Number(booking.totalFare),
            passengers: booking.passengers.map((p) => ({
                name: p.name,
                age: p.age,
                gender: p.gender,
                seatNo: p.seatNo,
                cancelled: Boolean(booking.seats.find((s) => s.seatNo === p.seatNo)?.cancelledAt),
            })),
        };
        const buffer = await (0, ticketPdfGenerator_1.generateTicketPdf)(pdfData);
        return {
            buffer,
            fileName: `AiBus-Ticket-${details.ticketNumber.replace(/[^a-zA-Z0-9-]/g, "")}.pdf`,
        };
    }
    async resendTicketEmail(identifier, userId, overrideEmail) {
        const details = await this.getTicketByBookingId(identifier, false, userId);
        if (!details.ticketNumber || !details.pnrNumber) {
            throw new errors_1.NotFoundError("Confirmed operator ticket");
        }
        const { ResendEmailService } = await Promise.resolve().then(() => __importStar(require("../../infrastructure/email/resendEmailService")));
        // Only authenticated booking owners may override the resend destination email.
        const safeOverride = userId && details.booking.userId === userId ? overrideEmail : undefined;
        const targetEmail = (safeOverride || details.booking.contactEmail || "").trim();
        const res = await ResendEmailService.getInstance().sendBookingConfirmationEmail(details.booking.id, targetEmail, { force: true });
        return {
            sent: res.sent,
            skipped: Boolean(res.skipped),
            recipient: targetEmail,
        };
    }
}
exports.TicketsService = TicketsService;
//# sourceMappingURL=tickets.service.js.map