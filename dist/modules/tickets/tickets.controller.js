"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TicketsController = void 0;
const tickets_service_1 = require("./tickets.service");
const response_1 = require("../../shared/utils/response");
class TicketsController {
    ticketsService;
    constructor() {
        this.ticketsService = tickets_service_1.TicketsService.getInstance();
    }
    getTicketByBookingId = async (req, res, next) => {
        try {
            const bookingId = Array.isArray(req.params.bookingId)
                ? req.params.bookingId[0]
                : req.params.bookingId;
            const forceRefresh = req.query.refresh === "true" || req.query.forceRefresh === "true";
            const ticket = await this.ticketsService.getTicketByBookingId(bookingId, forceRefresh, req.user?.sub);
            response_1.ApiResponse.success(res, ticket);
        }
        catch (error) {
            next(error);
        }
    };
    getTicketByTicketNumber = async (req, res, next) => {
        try {
            const ticketNumber = Array.isArray(req.params.ticketNumber)
                ? req.params.ticketNumber[0]
                : req.params.ticketNumber;
            const ticket = await this.ticketsService.getTicketByTicketNumber(ticketNumber, req.user?.sub);
            response_1.ApiResponse.success(res, ticket);
        }
        catch (error) {
            next(error);
        }
    };
    getGdsBookingDetails = async (req, res, next) => {
        try {
            const pnr = (req.query.PNR ||
                req.query.pnr ||
                req.query.PNRNo ||
                req.query.pnrNo ||
                req.body?.PNR ||
                req.body?.pnr ||
                req.body?.PNRNo ||
                req.body?.pnrNo);
            const ticketNo = (req.query.TicketNo ||
                req.query.ticketNo ||
                req.body?.TicketNo ||
                req.body?.ticketNo);
            if (!pnr || !ticketNo) {
                response_1.ApiResponse.error(res, "PNR and TicketNo are required query parameters", "VALIDATION_ERROR", 400);
                return;
            }
            const result = await this.ticketsService.getGdsBookingDetails(pnr, ticketNo, req.user?.sub);
            response_1.ApiResponse.success(res, result, "Provider booking details retrieved successfully");
        }
        catch (error) {
            next(error);
        }
    };
    downloadTicketPdf = async (req, res, next) => {
        try {
            const rawId = req.params.bookingId || req.params.id;
            const identifier = Array.isArray(rawId) ? rawId[0] : String(rawId || "");
            const { buffer, fileName } = await this.ticketsService.generateTicketPdfBuffer(identifier, req.user?.sub, Boolean(req.params.id));
            res.setHeader("Content-Type", "application/pdf");
            res.setHeader("Content-Disposition", `inline; filename="${fileName}"`);
            res.setHeader("Content-Length", buffer.length);
            res.end(buffer);
        }
        catch (error) {
            next(error);
        }
    };
    resendTicketEmail = async (req, res, next) => {
        try {
            const rawId = req.params.bookingId;
            const bookingId = Array.isArray(rawId) ? rawId[0] : String(rawId || "");
            const email = typeof req.body?.email === "string" ? req.body.email : undefined;
            const result = await this.ticketsService.resendTicketEmail(bookingId, req.user?.sub, email);
            response_1.ApiResponse.success(res, result, result.sent ? "Ticket email dispatched" : "Ticket email skipped");
        }
        catch (error) {
            next(error);
        }
    };
}
exports.TicketsController = TicketsController;
//# sourceMappingURL=tickets.controller.js.map