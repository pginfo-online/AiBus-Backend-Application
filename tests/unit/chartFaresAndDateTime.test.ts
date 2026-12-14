import { describe, it, expect } from 'vitest';
import {
  parseGdsWallClock,
  formatIstDate,
  computeReportingTime,
  computeDurationLabel,
  isShowTillExpired,
} from '../../src/shared/utils/dateTime';
import { parseGdsChartResponse, computeStartingFareFromChartLayout } from '../../src/providers/gds/gdsChartResponse';
import { parseGdsSearchResponse } from '../../src/providers/gds/gdsSearchResponse';
import { generateTicketPdf } from '../../src/infrastructure/pdf/ticketPdfGenerator';

describe('IST Wall-Clock Date/Time Utilities', () => {
  it('parses GDS space-separated and legacy Z timestamps without timezone shift', () => {
    const a = parseGdsWallClock('2026-12-17 12:16:00');
    const b = parseGdsWallClock('2026-12-17T12:16:00.000Z');
    expect(a?.date).toBe('2026-12-17');
    expect(a?.time).toBe('12:16');
    expect(b?.date).toBe('2026-12-17');
    expect(b?.time).toBe('12:16');
  });

  it('computes reporting time 15 minutes before full datetime or HH:mm', () => {
    expect(computeReportingTime('2026-12-17 11:50:00', 15)).toBe('11:35');
    expect(computeReportingTime('00:05', 15)).toBe('23:50');
    expect(computeReportingTime('2026-12-18 00:21:00', 15)).toBe('00:06');
  });

  it('computes overnight duration across midnight accurately', () => {
    expect(computeDurationLabel('2026-12-17 12:16:00', '2026-12-18 00:21:00')).toBe('12h 05m');
    expect(formatIstDate('2026-12-18 00:21:00')).toContain('18 Dec 2026');
  });

  it('checks showTill expiration accurately', () => {
    expect(isShowTillExpired('2020-01-01 10:00:00')).toBe(true);
    expect(isShowTillExpired('2099-01-01 10:00:00')).toBe(false);
  });
});

describe('Chart Fares Calculation & Search Parsing', () => {
  it('calculates base_fare, total_fare, and service_tax = total_fare - base_fare from Chart Fares array', () => {
    const mockChart = {
      success: true,
      data: {
        MaxAllowedSeats: 6,
        ChartLayout: {
          Info: { TotalSeats: 2, Decks: 1, Lower: { MaxRows: 1, MaxCols: 2 } },
          Layout: {
            Lower: [
              [0, 0, 0, 1, 1, 1],
              [1, 0, 1, 1, 1, 1],
            ],
          },
        },
        ChartSeats: { Seats: ['1', '2'] },
        SeatsStatus: {
          Status: [1, 1],
          Fares: [
            [107, 100, 0, 0, 95, 0],
            [115, 105, 0, 0, 105, 0],
          ],
          UniqFares: [107, 115],
        },
        Pickups: [{ PickupCode: '39436', PickupName: 'Anand Rao Circle', PickupTime: '2026-12-17 11:50:00' }],
        Dropoffs: [{ DropoffCode: '750', DropoffName: 'Koyambedu', DropoffTime: '2026-12-18 00:21:00' }],
        Canc: [{ Amt: 0, Pct: 100, Mins: 0 }, { Amt: 0, Pct: 10, Mins: 600 }],
      },
    };

    const parsed = parseGdsChartResponse(mockChart, 2);
    expect(parsed.BaseFare).toBe(100);
    expect(parsed.TotalFare).toBe(107);
    expect(parsed.ServiceTax).toBe(7);
    expect(parsed.MaxAllowedSeats).toBe(6);

    const starting = computeStartingFareFromChartLayout(parsed.Layout);
    expect(starting).toEqual({ baseFare: 100, serviceTax: 7, totalFare: 107 });
  });

  it('extracts showTill and resolves Amenities in Search parser', () => {
    const mockSearch = {
      success: true,
      data: {
        AllAmenities: ['Blanket', 'Water_Bottle', 'WiFi'],
        Buses: [
          {
            RouteBusId: 1,
            CompanyId: 3963,
            CompanyName: 'GDS Demo',
            BusLabel: '2X2(35) NAC Seater',
            DeptTime: '2026-12-17 12:16:00',
            ArrTime: '2026-12-18 00:21:00',
            TripId: '46754',
            ChartCode: 'abc',
            showTill: '2026-12-17 12:56:00',
            Amenities: [0, 2],
            BusStatus: { Availability: 20, BaseFares: [10], TotalTax: 5 },
            BusType: { IsAC: 'NON_AC', Seating: 'SEATER' },
            Pickups: [],
            Dropoffs: [],
          },
        ],
      },
    };

    const buses = parseGdsSearchResponse(mockSearch);
    expect(buses[0].BookingValidTill).toBe('2026-12-17 12:56:00');
    expect(buses[0].Amenities).toEqual(['Blanket', 'WiFi']);
    expect(buses[0].Duration).toBe('12h 05m');
  });
});

describe('Ticket PDF Generator with Cancellation Policy & Amenities', () => {
  it('generates a valid PDF buffer including cancellation policy and amenities', async () => {
    const buffer = await generateTicketPdf({
      bookingNumber: 'AIB-20261214-TEST1',
      ticketNumber: '5026271433',
      pnrNumber: '419356505-297280',
      operatorName: 'GDS Demo Test',
      busType: 'AC Sleeper (2+1)',
      journeyDate: '2026-12-17',
      fromCityName: 'Bengaluru',
      toCityName: 'Chennai',
      pickupLocation: 'Anand Rao Circle',
      pickupTime: '2026-12-17 11:50:00',
      dropoffLocation: 'Koyambedu',
      dropoffTime: '2026-12-18 00:21:00',
      departureTime: '2026-12-17 12:16:00',
      arrivalTime: '2026-12-18 00:21:00',
      totalFare: 107,
      baseFare: 100,
      serviceTax: 7,
      contactName: 'Test User',
      contactPhone: '9876543210',
      amenities: ['WiFi', 'Water Bottle', 'Charging Point', 'Live GPS'],
      cancellationPolicy: [
        { Amt: 0, Pct: 100, Mins: 0 },
        { Amt: 0, Pct: 25, Mins: 480 },
      ],
      passengers: [{ name: 'Test User', age: 28, gender: 'M', seatNo: '1' }],
    });

    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.subarray(0, 4).toString()).toBe('%PDF');
    expect(buffer.length).toBeGreaterThan(2000);
  });
});
