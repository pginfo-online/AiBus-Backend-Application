"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.holdSeatsSchema = exports.passengerHoldSchema = void 0;
const zod_1 = require("zod");
const indianStates_1 = require("../users/indianStates");
const validPersonName = zod_1.z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(100)
    .refine((v) => /^\p{L}[\p{L}\p{M} .'’\-]*$/u.test(v) &&
    (v.match(/\p{L}/gu)?.length ?? 0) >= 2, "Name must contain letters only (no numbers or symbols)");
exports.passengerHoldSchema = zod_1.z.object({
    seatNo: zod_1.z.string().trim().min(1, "seatNo is required").max(32),
    seatTypeId: zod_1.z.coerce.number().int().nonnegative().default(1),
    fare: zod_1.z.coerce.number().nonnegative(),
    gender: zod_1.z.preprocess((value) => {
        if (typeof value !== "string")
            return value;
        const upper = value.trim().toUpperCase();
        if (upper === "MALE" || upper === "M")
            return "M";
        if (upper === "FEMALE" || upper === "F")
            return "F";
        return upper;
    }, zod_1.z.enum(["M", "F"])),
    age: zod_1.z.coerce.number().int().min(1).max(120),
    name: validPersonName,
    isAcSeat: zod_1.z.boolean().default(false),
});
exports.holdSeatsSchema = zod_1.z.object({
    fromCityId: zod_1.z.coerce.number().int().nonnegative(),
    toCityId: zod_1.z.coerce.number().int().nonnegative(),
    journeyDate: zod_1.z
        .string()
        .min(1)
        .transform((val) => val.includes("T")
        ? val.split("T")[0]
        : val.includes(" ")
            ? val.split(" ")[0]
            : val).pipe(zod_1.z.iso.date()),
    busId: zod_1.z.coerce.number().int().nonnegative(),
    pickupId: zod_1.z.string().trim().min(1).max(64).or(zod_1.z.number().int().positive().transform(String)),
    dropoffId: zod_1.z.string().trim().min(1).max(64).or(zod_1.z.number().int().positive().transform(String)),
    contactInfo: zod_1.z.object({
        customerName: validPersonName.default("Traveller"),
        email: zod_1.z.string().trim().email().max(254),
        phone: zod_1.z.string().trim().regex(/^\+?[1-9]\d{7,14}$/),
        mobile: zod_1.z.string().trim().regex(/^\+?[1-9]\d{7,14}$/),
        state: zod_1.z.enum(indianStates_1.INDIAN_STATES).optional(),
    }),
    gstDetails: zod_1.z
        .object({
        gstin: zod_1.z
            .string()
            .trim()
            .toUpperCase()
            .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/),
        gstCompany: zod_1.z.string().trim().min(2).max(100),
        businessAddress: zod_1.z.string().trim().min(5).max(500).optional(),
        email: zod_1.z.string().trim().email().max(254).optional(),
    })
        .optional(),
    passengers: zod_1.z
        .array(exports.passengerHoldSchema)
        .min(1, "At least 1 passenger is required")
        .max(6, "Maximum 6 seats per booking"),
});
//# sourceMappingURL=holds.validation.js.map