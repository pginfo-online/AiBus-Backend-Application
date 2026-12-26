import { getPrismaClient } from "../../infrastructure/database";
import { NotFoundError } from "../../shared/errors";
import { GdsAdapter } from "../../providers/gds/gdsAdapter";
import {
  generateTicketPdf,
  TicketPdfData,
} from "../../infrastructure/pdf/ticketPdfGenerator";

export class TicketsService {
  private static instance: TicketsService;
  static getInstance() {
    return (this.instance ??= new TicketsService());
  }
  async getGdsBookingDetails(pnr: string, ticketNo: string, userId?: string) {
    const booking = await getPrismaClient().booking.findFirst({
      where: {
        providerPnrNo: pnr, providerTicketNo: ticketNo,
      },
      select: { id: true, userId: true },
    });
    if (!booking || (booking.userId && booking.userId !== userId)) {
      throw new NotFoundError("Booking");
    }
    return GdsAdapter.getInstance().getBookingDetails(pnr, ticketNo);
  }
  async refreshProviderDetails(bookingId: string) {
    const db = getPrismaClient();
    const booking = await db.booking.findUniqueOrThrow({
      where: { id: bookingId },
    });
    if (
      !booking.providerTicketNo ||
      !booking.providerPnrNo ||
      booking.status !== "CONFIRMED"
    )
      return;
    const details = await GdsAdapter.getInstance().getBookingDetails(
      booking.providerPnrNo,
      booking.providerTicketNo,
    );
    if (
      details.TicketNo &&
      String(details.TicketNo) !== booking.providerTicketNo
    )
      return;
    const pickup = (booking.pickupSnapshot as Record<string, unknown>) || {};
    const dropoff = (booking.dropoffSnapshot as Record<string, unknown>) || {};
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
        ...(!booking.cancellationPolicy && Array.isArray((details as any).Cancellations)
          ? { cancellationPolicy: (details as any).Cancellations }
          : {}),
      },
    });
  }
  async getTicketByBookingId(
    identifier: string,
    forceRefresh = false,
    userId?: string,
  ) {
    const db = getPrismaClient();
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
    if (!booking || (!booking.userId && booking.id.toLowerCase() !== identifier.toLowerCase())) throw new NotFoundError("Booking");
    // Read paths never issue tickets or manufacture operator identifiers.
    const issued = [
      "CONFIRMED",
      "CANCELLATION_REQUESTED",
      "CANCELLED",
      "REFUNDED",
    ].includes(booking.status);
    const rawDropoff = booking.dropoffSnapshot as { couponMetadata?: { code?: string | null } } | null | undefined;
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
      generatedAt:
        booking.ticket?.generatedAt || booking.confirmedAt || booking.createdAt,
      booking: bookingWithCoupon,
    };
  }
  async getTicketByTicketNumber(ticketNumber: string, userId?: string) {
    if (!userId) throw new NotFoundError("Ticket");
    const booking = await getPrismaClient().booking.findFirst({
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
    if (!booking) throw new NotFoundError("Ticket");
    return this.getTicketByBookingId(booking.id, false, userId);
  }
  async generateTicketPdfBuffer(identifier: string, userId?: string, allowTicketId = false) {
    // The short PDF route also accepts a ticket UUID for the signed-in owner.
    // Guest lookup remains restricted to the original booking reference.
    if (allowTicketId && userId && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(identifier)) {
      const ticket = await getPrismaClient().ticket.findFirst({
        where: { id: identifier, booking: { userId } },
        select: { bookingId: true },
      });
      identifier = ticket?.bookingId ?? identifier;
    }
    const details = await this.getTicketByBookingId(identifier, false, userId);
    if (!details.ticketNumber || !details.pnrNumber)
      throw new NotFoundError("Confirmed operator ticket");
    const booking = details.booking;
    const journey = (booking.passengerContext as any)?.journey || {};
    const pickupSnap = (booking.pickupSnapshot as any) || {};
    const dropoffSnap = (booking.dropoffSnapshot as any) || {};
    const pdfData: TicketPdfData = {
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
    const buffer = await generateTicketPdf(pdfData);
    return {
      buffer,
      fileName: `AiBus-Ticket-${details.ticketNumber.replace(/[^a-zA-Z0-9-]/g, "")}.pdf`,
    };
  }

  async resendTicketEmail(identifier: string, userId?: string, overrideEmail?: string) {
    const details = await this.getTicketByBookingId(identifier, false, userId);
    if (!details.ticketNumber || !details.pnrNumber) {
      throw new NotFoundError("Confirmed operator ticket");
    }
    const { ResendEmailService } = await import("../../infrastructure/email/resendEmailService");
    // Only authenticated booking owners may override the resend destination email.
    const safeOverride = userId && details.booking.userId === userId ? overrideEmail : undefined;
    const targetEmail = (safeOverride || details.booking.contactEmail || "").trim();
    const res = await ResendEmailService.getInstance().sendBookingConfirmationEmail(
      details.booking.id,
      targetEmail,
      { force: true },
    );
    return {
      sent: res.sent,
      skipped: Boolean(res.skipped),
      recipient: targetEmail,
    };
  }
}
