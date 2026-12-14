"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseGdsSearchResponse = parseGdsSearchResponse;
const dateTime_1 = require("../../shared/utils/dateTime");
function isJsonObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function requiredNumber(value, field) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`Invalid GDS Search response: ${field} must be a number`);
    }
    return value;
}
function requiredString(value, field) {
    if (typeof value !== 'string') {
        throw new Error(`Invalid GDS Search response: ${field} must be a string`);
    }
    return value;
}
function resolveAmenities(rawAmenities, allAmenities) {
    if (!Array.isArray(rawAmenities))
        return [];
    const resolved = [];
    for (const item of rawAmenities) {
        if (typeof item === 'number' && Number.isInteger(item)) {
            // GDS Amenities indices map into AllAmenities (1-based or 0-based depending on provider; check 0-based first, fallback 1-based)
            const label = allAmenities[item] ?? allAmenities[item - 1];
            if (typeof label === 'string' && label.trim()) {
                resolved.push(label.replace(/_/g, ' ').trim());
            }
        }
        else if (typeof item === 'string' && item.trim()) {
            resolved.push(item.replace(/_/g, ' ').trim());
        }
    }
    return Array.from(new Set(resolved));
}
function parseBus(value, index, allAmenities) {
    const field = `data.Buses[${index}]`;
    if (!isJsonObject(value)) {
        throw new Error(`Invalid GDS Search response: ${field} must be an object`);
    }
    const busType = isJsonObject(value.BusType) ? value.BusType : {};
    const busStatus = isJsonObject(value.BusStatus) ? value.BusStatus : {};
    const availability = requiredNumber(busStatus.Availability, `${field}.BusStatus.Availability`);
    // Fallback fare values from Search (authoritative fares will be enriched from Chart API in SearchService)
    const baseFares = Array.isArray(busStatus.BaseFares)
        ? busStatus.BaseFares
        : (Array.isArray(value.BaseFares) ? value.BaseFares : []);
    const positiveBaseFares = baseFares.filter((f) => typeof f === 'number' && Number.isFinite(f) && f > 0);
    const rawBaseFare = positiveBaseFares.length > 0
        ? Math.min(...positiveBaseFares)
        : (typeof busStatus.BaseFare === 'number'
            ? busStatus.BaseFare
            : (typeof value.BaseFare === 'number' ? value.BaseFare : 0));
    const totalFaresArray = Array.isArray(busStatus.TotalFares)
        ? busStatus.TotalFares
        : (Array.isArray(value.TotalFares) ? value.TotalFares : []);
    const positiveTotalFares = totalFaresArray.filter((f) => typeof f === 'number' && Number.isFinite(f) && f > 0);
    const rawTotalFare = positiveTotalFares.length > 0
        ? Math.min(...positiveTotalFares)
        : (typeof busStatus.TotalFare === 'number'
            ? busStatus.TotalFare
            : (typeof value.TotalFare === 'number'
                ? value.TotalFare
                : (typeof busStatus.GrossFare === 'number'
                    ? busStatus.GrossFare
                    : (typeof value.GrossFare === 'number' ? value.GrossFare : undefined))));
    const rawTax = typeof busStatus.TotalTax === 'number'
        ? busStatus.TotalTax
        : (typeof busStatus.ServiceTax === 'number'
            ? busStatus.ServiceTax
            : (typeof busStatus.Tax === 'number'
                ? busStatus.Tax
                : (typeof value.TotalTax === 'number' ? value.TotalTax : undefined)));
    let baseFare = rawBaseFare;
    let totalFare = rawTotalFare !== undefined ? rawTotalFare : (rawTax !== undefined ? baseFare + rawTax : baseFare);
    let serviceTax = rawTax !== undefined ? rawTax : (rawTotalFare !== undefined && rawTotalFare >= baseFare ? rawTotalFare - baseFare : 0);
    if (totalFare < baseFare && totalFare > 0) {
        const temp = totalFare;
        totalFare = baseFare;
        baseFare = temp;
        serviceTax = totalFare - baseFare;
    }
    const busLabel = requiredString(value.BusLabel, `${field}.BusLabel`);
    const displayBusType = typeof value.DisplayBusType === 'string' && value.DisplayBusType.trim()
        ? value.DisplayBusType.trim()
        : busLabel;
    const seatsFromLabel = busLabel.match(/\((\d+)\)/);
    const cancellationPolicy = Array.isArray(value.Canc)
        ? value.Canc.map((item, policyIndex) => {
            if (!isJsonObject(item)) {
                throw new Error(`Invalid GDS Search response: ${field}.Canc[${policyIndex}] must be an object`);
            }
            return {
                Amt: requiredNumber(item.Amt, `${field}.Canc[${policyIndex}].Amt`),
                Pct: requiredNumber(item.Pct, `${field}.Canc[${policyIndex}].Pct`),
                Mins: requiredNumber(item.Mins, `${field}.Canc[${policyIndex}].Mins`),
            };
        })
        : undefined;
    const pickups = Array.isArray(value.Pickups) ? value.Pickups : [];
    const dropoffs = Array.isArray(value.Dropoffs) ? value.Dropoffs : [];
    const deptTime = requiredString(value.DeptTime, `${field}.DeptTime`);
    const arrTime = requiredString(value.ArrTime, `${field}.ArrTime`);
    const showTill = typeof value.showTill === 'string' && value.showTill.trim()
        ? value.showTill.trim()
        : (typeof value.ShowTill === 'string' && value.ShowTill.trim() ? value.ShowTill.trim() : undefined);
    return {
        RouteBusId: requiredNumber(value.RouteBusId, `${field}.RouteBusId`),
        CompanyId: requiredNumber(value.CompanyId, `${field}.CompanyId`),
        CompanyName: requiredString(value.CompanyName, `${field}.CompanyName`),
        BusTypeName: displayBusType || busLabel,
        DepartureTime: deptTime,
        ArrivalTime: arrTime,
        Duration: (0, dateTime_1.computeDurationLabel)(deptTime, arrTime, typeof value.Duration === 'string' ? value.Duration : undefined),
        TripId: requiredString(value.TripId, `${field}.TripId`),
        ChartCode: requiredString(value.ChartCode, `${field}.ChartCode`),
        TotalSeats: seatsFromLabel ? Number(seatsFromLabel[1]) : availability,
        AvailableSeats: availability,
        BaseFare: baseFare,
        TotalFare: Math.round((baseFare + serviceTax) * 100) / 100,
        ServiceTax: Math.round(serviceTax * 100) / 100,
        FareSource: 'SEARCH',
        IsAC: busType.IsAC === 'AC',
        IsSleeper: typeof busType.Seating === 'string' && busType.Seating.includes('SLEEPER'),
        Amenities: resolveAmenities(value.Amenities, allAmenities),
        BookingValidTill: showTill,
        IsBookingOpen: showTill ? !(0, dateTime_1.isShowTillExpired)(showTill) : true,
        SuretyScore: typeof value.SuretyScore === 'number' ? value.SuretyScore : undefined,
        IsGPS: typeof value.IsGPS === 'boolean' ? value.IsGPS : undefined,
        IsPremium: typeof value.IsPremium === 'boolean' ? value.IsPremium : undefined,
        IsFlexi: typeof value.IsFlexi === 'boolean' ? value.IsFlexi : undefined,
        MTicket: typeof value.MTicket === 'boolean' ? value.MTicket : undefined,
        NonRefundable: typeof value.NonRefundable === 'boolean' ? value.NonRefundable : undefined,
        HasDiscount: typeof value.HasDiscount === 'boolean' ? value.HasDiscount : undefined,
        DiscountPct: typeof value.DiscountPct === 'number' ? value.DiscountPct : undefined,
        DiscountAmt: typeof value.DiscountAmt === 'number' ? value.DiscountAmt : undefined,
        PreponeTill: typeof value.PreponeTill === 'string' ? value.PreponeTill : undefined,
        PostponeTill: typeof value.PostponeTill === 'string' ? value.PostponeTill : undefined,
        BoardingPoints: pickups.map((pickup, pickupIndex) => {
            if (!isJsonObject(pickup)) {
                throw new Error(`Invalid GDS Search response: ${field}.Pickups[${pickupIndex}] must be an object`);
            }
            return {
                PickupCode: requiredString(pickup.PickupCode, `${field}.Pickups[${pickupIndex}].PickupCode`),
                PickupName: requiredString(pickup.PickupName, `${field}.Pickups[${pickupIndex}].PickupName`),
                Address: typeof pickup.PickupArea === 'string' ? pickup.PickupArea : '',
                PickupTime: requiredString(pickup.PickupTime, `${field}.Pickups[${pickupIndex}].PickupTime`),
            };
        }),
        DroppingPoints: dropoffs.map((dropoff, dropoffIndex) => {
            if (!isJsonObject(dropoff)) {
                throw new Error(`Invalid GDS Search response: ${field}.Dropoffs[${dropoffIndex}] must be an object`);
            }
            return {
                DropoffCode: requiredString(dropoff.DropoffCode, `${field}.Dropoffs[${dropoffIndex}].DropoffCode`),
                DropoffName: requiredString(dropoff.DropoffName, `${field}.Dropoffs[${dropoffIndex}].DropoffName`),
                DropoffTime: requiredString(dropoff.DropoffTime, `${field}.Dropoffs[${dropoffIndex}].DropoffTime`),
            };
        }),
        CancellationPolicy: cancellationPolicy,
    };
}
function parseGdsSearchResponse(response) {
    if (!isJsonObject(response)) {
        throw new Error('Invalid GDS Search response: expected an object');
    }
    if (response.success === false) {
        const error = isJsonObject(response.Error) ? response.Error : {};
        const message = typeof error.Msg === 'string' ? error.Msg : 'provider returned success=false';
        throw new Error(`GDS Search failed: ${message}`);
    }
    if (!isJsonObject(response.data) || !Array.isArray(response.data.Buses)) {
        throw new Error('Invalid GDS Search response: expected data.Buses to be an array');
    }
    const allAmenities = Array.isArray(response.data.AllAmenities)
        ? response.data.AllAmenities.filter((a) => typeof a === 'string')
        : [];
    return response.data.Buses.map((bus, idx) => parseBus(bus, idx, allAmenities));
}
//# sourceMappingURL=gdsSearchResponse.js.map