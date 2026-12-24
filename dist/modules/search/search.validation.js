"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.searchSingleBusSchema = exports.searchBusesSchema = void 0;
const zod_1 = require("zod");
const dateTime_1 = require("../../shared/utils/dateTime");
exports.searchBusesSchema = zod_1.z.object({
    fromCityId: zod_1.z.coerce.number().int().positive('fromCityId is required'),
    toCityId: zod_1.z.coerce.number().int().positive('toCityId is required'),
    journeyDate: zod_1.z
        .string()
        .date('journeyDate must be a valid YYYY-MM-DD date')
        .refine((dateStr) => {
        return dateStr >= (0, dateTime_1.getTodayIst)();
    }, 'journeyDate cannot be in the past'),
    isAC: zod_1.z
        .enum(['true', 'false'])
        .transform((val) => val === 'true')
        .optional(),
    isSleeper: zod_1.z
        .enum(['true', 'false'])
        .transform((val) => val === 'true')
        .optional(),
    operator: zod_1.z.string().optional(),
    sortBy: zod_1.z.enum(['fare_asc', 'fare_desc', 'departure_asc', 'departure_desc', 'duration_asc']).optional(),
    minFare: zod_1.z.coerce.number().nonnegative().optional(),
    maxFare: zod_1.z.coerce.number().positive().optional(),
});
exports.searchSingleBusSchema = zod_1.z.object({
    fromCityId: zod_1.z.coerce.number().int().positive('fromCityId is required'),
    toCityId: zod_1.z.coerce.number().int().positive('toCityId is required'),
    journeyDate: zod_1.z
        .string()
        .date('journeyDate must be a valid YYYY-MM-DD date').refine(value => value >= (0, dateTime_1.getTodayIst)(), 'journeyDate cannot be in the past'),
    busId: zod_1.z.coerce.number().int().positive('busId is required'),
});
//# sourceMappingURL=search.validation.js.map