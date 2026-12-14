"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateTicketPdf = generateTicketPdf;
const pdfkit_1 = __importDefault(require("pdfkit"));
const node_path_1 = __importDefault(require("node:path"));
const node_fs_1 = __importDefault(require("node:fs"));
const dateTime_1 = require("../../shared/utils/dateTime");
function formatInr(val) {
    const num = Number(val) || 0;
    return "Rs. " + num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function formatCancellationRules(rulesInput, depEpochMs, baseFareForRefund) {
    const rules = Array.isArray(rulesInput)
        ? rulesInput.filter((r) => r && typeof r === "object")
        : [];
    if (rules.length === 0) {
        return [
            {
                windowLabel: "Standard operator cancellation terms apply",
                refundPct: "As per policy",
                refundAmt: "-",
            },
        ];
    }
    const sorted = [...rules].sort((a, b) => Number(a.Mins || 0) - Number(b.Mins || 0));
    return sorted.slice(0, 6).map((rule) => {
        const mins = Number(rule.Mins || 0);
        const chargePct = Number(rule.Pct ?? 100);
        const chargeAmt = Number(rule.Amt || 0);
        const refundPctVal = Math.max(0, 100 - chargePct);
        const estRefund = chargeAmt > 0
            ? Math.max(0, baseFareForRefund - chargeAmt)
            : Math.max(0, Math.round((baseFareForRefund * refundPctVal) / 100));
        let windowLabel = "After departure / No-show";
        if (mins > 0 && depEpochMs > 0) {
            const cutoff = new Date(depEpochMs - mins * 60_000);
            const cutoffStr = (0, dateTime_1.formatUtcInstantInIst)(cutoff);
            const hrs = Math.round((mins / 60) * 10) / 10;
            windowLabel = `Before ${cutoffStr} (${hrs}h prior)`;
        }
        else if (mins > 0) {
            const hrs = Math.round((mins / 60) * 10) / 10;
            windowLabel = `${hrs} hrs before departure`;
        }
        else if (depEpochMs > 0) {
            windowLabel = `After ${(0, dateTime_1.formatUtcInstantInIst)(new Date(depEpochMs))}`;
        }
        return {
            windowLabel,
            refundPct: `${refundPctVal}%`,
            refundAmt: `Rs. ${estRefund.toLocaleString("en-IN")}`,
        };
    });
}
function resolveAmenitiesList(data) {
    if (Array.isArray(data.amenities) && data.amenities.length > 0) {
        return data.amenities.map((a) => String(a).replace(/_/g, " ").trim()).filter(Boolean);
    }
    const busTypeLower = String(data.busType || "").toLowerCase();
    const defaults = [
        busTypeLower.includes("non") ? "Ventilation Fan" : "Air Conditioning",
        "GPS Live Tracking",
        "Charging Point",
        "Reading Light",
        "Emergency Exit",
        "First Aid Box",
        "Fire Extinguisher",
        "M-Ticket Supported",
    ];
    return defaults;
}
async function generateTicketPdf(data) {
    return new Promise((resolve, reject) => {
        const doc = new pdfkit_1.default({
            size: "A4",
            margin: 25,
            info: { Title: `AiBus Ticket ${data.ticketNumber}`, Author: "AiBus" },
        });
        const chunks = [];
        doc.on("data", (chunk) => chunks.push(chunk));
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);
        try {
            const fontPath = node_path_1.default.resolve(__dirname, "../../../assets/fonts/NotoSansDevanagari.ttf");
            if (node_fs_1.default.existsSync(fontPath)) {
                doc.registerFont("Unicode", fontPath);
            }
            const totalFare = Number(data.totalFare) || 0;
            const discount = Number(data.discountAmount) || 0;
            const walletPromo = Number(data.walletAmount) || 0;
            const totalSaved = discount + walletPromo;
            const gst = Number(data.serviceTax ?? data.operatorGst ?? 0);
            let basicFare = Number(data.baseFare || 0);
            if (!basicFare && totalFare > 0) {
                basicFare = Math.max(0, totalFare - gst + discount + walletPromo);
            }
            const pickup = (data.pickupSnapshot || {});
            const dropoff = (data.dropoffSnapshot || {});
            const pickupAddr = [
                data.pickupLocation,
                pickup.address && String(pickup.address) !== data.pickupLocation ? String(pickup.address) : "",
                pickup.landmark ? `Landmark: ${String(pickup.landmark)}` : "",
            ].filter(Boolean).join(", ") || "Main Boarding Point";
            const pickupContact = String(pickup.contact || data.contactPhone || "");
            const dropoffAddr = [
                data.dropoffLocation,
                dropoff.address && String(dropoff.address) !== data.dropoffLocation ? String(dropoff.address) : "",
            ].filter(Boolean).join(", ") || "Destination Terminal";
            const depParts = (0, dateTime_1.parseGdsWallClock)(data.departureTime || String(pickup.departureDateTime || "") || data.pickupTime, data.journeyDate);
            const pickupParts = (0, dateTime_1.parseGdsWallClock)(data.pickupTime, data.journeyDate) || depParts;
            const arrParts = (0, dateTime_1.parseGdsWallClock)(data.arrivalTime || String(dropoff.arrivalDateTime || "") || data.dropoffTime, data.journeyDate);
            const dropoffParts = (0, dateTime_1.parseGdsWallClock)(data.dropoffTime, arrParts?.date || data.journeyDate) || arrParts;
            const depDateStr = (0, dateTime_1.formatIstDate)(pickupParts?.date || data.journeyDate);
            const depTimeStr = pickupParts?.time || "—";
            const arrDateStr = (0, dateTime_1.formatIstDate)(dropoffParts?.date || data.journeyDate);
            const arrTimeStr = dropoffParts?.time || "—";
            const durationStr = (0, dateTime_1.computeDurationLabel)(depParts?.isoIst || data.pickupTime, arrParts?.isoIst || data.dropoffTime, data.duration);
            const bookedOnStr = (0, dateTime_1.formatUtcInstantInIst)(data.confirmedAt || data.createdAt);
            const repTime = (0, dateTime_1.computeReportingTime)(pickupParts?.time || data.pickupTime, 15);
            const x = 30;
            const w = 535;
            const pageHeight = 792;
            // ==========================================
            // PAGE 1: OFFICIAL TICKET
            // ==========================================
            doc.rect(x, 25, w, pageHeight).strokeColor("#777777").lineWidth(0.8).stroke();
            let y = 38;
            // 1. BRAND HEADER
            doc.font("Helvetica-Bold").fontSize(22).fillColor("#d84e55").text("aibus", x + 15, y);
            const storeX = x + w - 100;
            doc.roundedRect(storeX, y + 2, 38, 20, 3).strokeColor("#cccccc").lineWidth(0.5).stroke();
            doc.font("Helvetica-Bold").fontSize(6).fillColor("#333333").text("Google Play", storeX + 2, y + 8, { width: 34, align: "center" });
            doc.roundedRect(storeX + 44, y + 2, 38, 20, 3).strokeColor("#cccccc").lineWidth(0.5).stroke();
            doc.font("Helvetica-Bold").fontSize(6).fillColor("#333333").text("App Store", storeX + 46, y + 8, { width: 34, align: "center" });
            y += 32;
            doc.moveTo(x + 12, y).lineTo(x + w - 12, y).strokeColor("#dddddd").lineWidth(0.6).stroke();
            y += 8;
            // 2. TICKET META BAR
            doc.font("Helvetica-Bold").fontSize(10.5).fillColor("#222222").text("AiBus Ticket", x + 15, y);
            doc.font("Helvetica").fontSize(8.5).fillColor("#555555").text(`Booked on ${bookedOnStr} IST`, x + 15, y + 14);
            if (data.status) {
                doc.font("Helvetica-Bold").fontSize(8).fillColor(data.status === "CANCELLED" ? "#dc2626" : "#16a34a").text(`Status: ${data.status}`, x + 15, y + 26);
            }
            doc.font("Helvetica").fontSize(8.5).fillColor("#555555").text("AiBus Booking ID: ", x + w - 245, y, { continued: true });
            doc.font("Helvetica-Bold").fillColor("#222222").text(String(data.bookingNumber || "—"));
            doc.font("Helvetica").fontSize(8.5).fillColor("#555555").text("Ticket Number: ", x + w - 245, y + 12, { continued: true });
            doc.font("Helvetica-Bold").fillColor("#222222").text(String(data.ticketNumber || "—"));
            doc.font("Helvetica").fontSize(8.5).fillColor("#555555").text("Bus Partner PNR: ", x + w - 245, y + 24, { continued: true });
            doc.font("Helvetica-Bold").fillColor("#222222").text(String(data.pnrNumber || "—"));
            y += 42;
            doc.moveTo(x + 12, y).lineTo(x + w - 12, y).strokeColor("#dddddd").lineWidth(0.6).stroke();
            y += 8;
            // 3. OPERATOR & SERVICE INFO
            doc.font("Helvetica-Bold").fontSize(10.5).fillColor("#222222").text(String(data.operatorName || "Bus Operator"), x + 15, y);
            doc.font("Helvetica").fontSize(8.5).fillColor("#444444").text(String(data.busType || "Coach"), x + 15, y + 13);
            doc.font("Helvetica").fontSize(8.5).fillColor("#444444").text("Bus Start Time: ", x + 15, y + 25, { continued: true });
            doc.font("Helvetica-Bold").fillColor("#222222").text(`${depDateStr}, ${depTimeStr}`);
            const srvNo = String(data.serviceId || data.busId || data.tripId || "—");
            doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#222222").text(`Service # ${srvNo}`, x + w - 250, y, { align: "right", width: 235 });
            doc.font("Helvetica-Bold").fontSize(9).fillColor("#333333").text(`${data.fromCityName || "Origin"} - ${data.toCityName || "Destination"}`, x + w - 250, y + 13, { align: "right", width: 235 });
            doc.font("Helvetica").fontSize(8).fillColor("#555555").text(`Duration: ${durationStr}`, x + w - 250, y + 25, { align: "right", width: 235 });
            const helpline = data.operatorHelpline || pickupContact || "040-61656789";
            doc.font("Helvetica").fontSize(8).fillColor("#555555").text("Helpline: ", x + w - 250, y + 36, { align: "right", width: 170, continued: true });
            doc.font("Helvetica-Bold").fillColor("#0284c7").text(helpline);
            y += 50;
            doc.moveTo(x + 12, y).lineTo(x + w - 12, y).strokeColor("#dddddd").lineWidth(0.6).stroke();
            y += 10;
            // 4. JOURNEY GRID: DEPARTURE -> BOARDING -> ARRIVAL -> DROPPING
            doc.font("Helvetica").fontSize(8).fillColor("#777777").text("Departure ", x + 15, y, { continued: true });
            doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#222222").text(String(data.fromCityName || "Origin"));
            doc.font("Helvetica").fontSize(8).fillColor("#444444").text(depDateStr, x + 15, y + 12);
            doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#222222").text(depTimeStr, x + 15, y + 23);
            doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#222222").text("Boarding Point:", x + 115, y);
            const boardingText = [pickupAddr, pickupContact ? `Tel: ${pickupContact}` : ""].filter(Boolean).join("\n");
            doc.font("Helvetica").fontSize(7.5).fillColor("#444444").text(boardingText, x + 115, y + 12, { width: 145 });
            doc.font("Helvetica-Bold").fontSize(14).fillColor("#d84e55").text("->", x + 270, y + 10);
            doc.font("Helvetica").fontSize(8).fillColor("#777777").text("Arrival ", x + 310, y, { continued: true });
            doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#222222").text(String(data.toCityName || "Destination"));
            doc.font("Helvetica").fontSize(8).fillColor("#444444").text(arrDateStr, x + 310, y + 12);
            doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#222222").text(arrTimeStr, x + 310, y + 23);
            doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#222222").text("Dropping Point:", x + 415, y);
            doc.font("Helvetica").fontSize(7.5).fillColor("#444444").text(dropoffAddr, x + 415, y + 12, { width: 105 });
            y += 58;
            doc.font("Helvetica-Bold").fontSize(7.5).fillColor("#333333").text(`*Reporting Time at the boarding point: ${repTime} (15 mins prior to boarding)`, x + 15, y);
            y += 16;
            doc.moveTo(x + 12, y).lineTo(x + w - 12, y).strokeColor("#dddddd").lineWidth(0.6).stroke();
            y += 10;
            // 5. PASSENGER DETAILS & PAYMENT DETAILS
            const colW = (w - 36) / 2;
            const leftColX = x + 12;
            const rightColX = x + 18 + colW;
            doc.rect(leftColX, y, colW, 18).fill("#efefef");
            doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#222222").text("Passenger Details", leftColX + 8, y + 4);
            doc.rect(rightColX, y, colW, 18).fill("#efefef");
            doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#222222").text("Payment Details", rightColX + 8, y + 4);
            y += 24;
            const tableContentTop = y;
            doc.font("Helvetica-Bold").fontSize(7.5).fillColor("#555555");
            doc.text("Name", leftColX + 6, y, { width: 105 });
            doc.text("Gender", leftColX + 112, y, { width: 42 });
            doc.text("Age", leftColX + 156, y, { width: 28 });
            doc.text("Seat No", leftColX + 186, y, { width: 58, align: "right" });
            let passY = y + 14;
            for (const p of data.passengers) {
                doc.font("Helvetica").fontSize(7.5).fillColor(p.cancelled ? "#9ca3af" : "#222222");
                doc.text(p.cancelled ? `${p.name} (Cancelled)` : p.name, leftColX + 6, passY, { width: 105 });
                doc.text(p.gender === "F" || p.gender === "Female" ? "Female" : "Male", leftColX + 112, passY, { width: 42 });
                doc.text(String(p.age || 25), leftColX + 156, passY, { width: 28 });
                doc.font("Helvetica-Bold").text(String(p.seatNo || "—"), leftColX + 186, passY, { width: 58, align: "right" });
                passY += 15;
            }
            let payY = tableContentTop;
            const payLabelX = rightColX + 6;
            const payValW = 100;
            const payValX = rightColX + colW - payValW - 6;
            const printPayLine = (lbl, val, isNegative = false) => {
                doc.font("Helvetica").fontSize(7.5).fillColor("#444444").text(lbl, payLabelX, payY);
                doc.font("Helvetica").fontSize(7.5).fillColor(isNegative ? "#2e7d32" : "#333333").text(val, payValX, payY, { width: payValW, align: "right" });
                payY += 14;
            };
            printPayLine("Basic Fare", formatInr(basicFare));
            printPayLine("Taxes & GST", formatInr(gst));
            if (discount > 0) {
                printPayLine("Coupon Discount", `(-)Rs. ${discount.toFixed(2)}`, true);
            }
            if (walletPromo > 0) {
                printPayLine("AiBus Wallet", `(-)Rs. ${walletPromo.toFixed(2)}`, true);
            }
            doc.moveTo(rightColX + 4, payY).lineTo(rightColX + colW - 4, payY).strokeColor("#dddddd").lineWidth(0.5).stroke();
            payY += 4;
            doc.font("Helvetica-Bold").fontSize(9).fillColor("#222222").text("Amount Paid", payLabelX, payY);
            doc.font("Helvetica-Bold").fontSize(9).fillColor("#d84e55").text(formatInr(totalFare), payValX, payY, { width: payValW, align: "right" });
            payY += 18;
            if (totalSaved > 0) {
                doc.rect(rightColX + 6, payY, colW - 12, 26).strokeColor("#4caf50").lineWidth(0.8).fillAndStroke("#f1f8e9", "#4caf50");
                doc.font("Helvetica-Bold").fontSize(8).fillColor("#2e7d32").text(`Saved Rs. ${totalSaved.toFixed(0)} via AiBus`, rightColX + 8, payY + 8, { width: colW - 16, align: "center" });
                payY += 32;
            }
            y = Math.max(passY, payY) + 12;
            doc.moveTo(x + 12, y).lineTo(x + w - 12, y).strokeColor("#dddddd").lineWidth(0.6).stroke();
            y += 10;
            // 6. AMENITIES & FACILITIES
            const amenities = resolveAmenitiesList(data);
            doc.rect(x + 12, y, w - 24, 18).fill("#efefef");
            doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#222222").text("Amenities & Facilities", x + 20, y + 4);
            y += 23;
            const amenitiesPerRow = 3;
            const chipColW = (w - 40) / amenitiesPerRow;
            amenities.slice(0, 12).forEach((amenity, idx) => {
                const col = idx % amenitiesPerRow;
                const row = Math.floor(idx / amenitiesPerRow);
                doc.font("Helvetica").fontSize(7.5).fillColor("#333333").text(`• ${amenity}`, x + 20 + col * chipColW, y + row * 12, { width: chipColW - 8 });
            });
            y += Math.ceil(Math.min(amenities.length, 12) / amenitiesPerRow) * 12 + 10;
            doc.moveTo(x + 12, y).lineTo(x + w - 12, y).strokeColor("#dddddd").lineWidth(0.6).stroke();
            y += 10;
            // 7. CANCELLATION POLICY (Dynamic from GDS Canc slabs)
            doc.rect(x + 12, y, w - 24, 18).fill("#efefef");
            doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#222222").text("Cancellation Policy", x + 20, y + 4);
            y += 24;
            const policyRows = formatCancellationRules(data.cancellationPolicy, depParts?.epochMs || 0, basicFare + gst);
            doc.font("Helvetica-Bold").fontSize(7.5).fillColor("#444444");
            doc.text("Cancellation Window", x + 20, y, { width: 290 });
            doc.text("Refund %", x + 320, y, { width: 70 });
            doc.text("Est. Refund", x + 400, y, { width: 115, align: "right" });
            y += 13;
            for (const row of policyRows) {
                doc.font("Helvetica").fontSize(7.5).fillColor("#333333");
                doc.text(row.windowLabel, x + 20, y, { width: 290 });
                doc.text(row.refundPct, x + 320, y, { width: 70 });
                doc.text(row.refundAmt, x + 400, y, { width: 115, align: "right" });
                y += 13;
            }
            y += 8;
            doc.moveTo(x + 12, y).lineTo(x + w - 12, y).strokeColor("#dddddd").lineWidth(0.6).stroke();
            y += 10;
            // 8. IMPORTANT INFORMATION
            doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#222222").text("Important Information", x + 20, y);
            y += 13;
            doc.font("Helvetica").fontSize(7.2).fillColor("#444444");
            doc.text("• Carry a valid government photo ID (Aadhaar, PAN, Driving License, or Passport) along with this e-ticket.", x + 20, y, { width: w - 40 });
            y += 11;
            doc.text("• Arrive at the boarding point at least 15 minutes before the scheduled boarding time.", x + 20, y, { width: w - 40 });
            y += 11;
            doc.text("• Customer Support: support@pginfo.online | Helpline: 040-61656789", x + 20, y, { width: w - 40 });
            // ==========================================
            // PAGE 2: TERMS AND LEGAL CONDITIONS
            // ==========================================
            doc.addPage();
            doc.rect(x, 25, w, pageHeight).strokeColor("#777777").lineWidth(0.8).stroke();
            let p2Y = 45;
            doc.font("Helvetica-Bold").fontSize(11).fillColor("#222222").text("AiBus Terms & Conditions", x + 20, p2Y);
            p2Y += 24;
            const bulletPoints = [
                "AiBus is not responsible for any accidents or loss of passenger belongings.",
                "AiBus is not responsible for any delay or inconvenience during the journey due to breakdown of the vehicle or other reasons beyond the control of AiBus.",
                "If a bus/service is cancelled by the operator, the refund is processed back to the original payment method or AiBus Wallet as chosen.",
                "Cancellation charges are applicable on the original fare, not on promotional discounts.",
                "Any complaints/grievances related to journey should be reported within a week from date of journey.",
                "For detailed AiBus Terms and Conditions, please visit https://www.aibus.in",
            ];
            for (const bullet of bulletPoints) {
                doc.font("Helvetica").fontSize(8.5).fillColor("#333333").text(`• ${bullet}`, x + 20, p2Y, {
                    width: w - 40,
                    lineGap: 4,
                });
                p2Y += 34;
            }
            doc.font("Helvetica").fontSize(8).fillColor("#777777").text("Copyright © AiBus Technologies Ltd. All Rights Reserved.", x + 20, pageHeight - 20, { width: w - 40, align: "center" });
            doc.end();
        }
        catch (err) {
            reject(err);
            doc.end();
        }
    });
}
//# sourceMappingURL=ticketPdfGenerator.js.map