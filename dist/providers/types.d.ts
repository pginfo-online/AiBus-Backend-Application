export interface GdsCity {
    CityId: number;
    CityName: string;
    State?: string;
}
export interface GdsSearchParams {
    fromCityId: number;
    toCityId: number;
    journeyDate: string;
}
export interface GdsBoardingPoint {
    PickupCode: string;
    PickupName: string;
    Address: string;
    Landmark?: string;
    Contact?: string;
    PickupTime: string;
}
export interface GdsDroppingPoint {
    DropoffCode: string;
    DropoffName: string;
    DropoffTime: string;
    Address?: string;
    Landmark?: string;
    Contact?: string;
}
export interface GdsBusSearchResult {
    RouteBusId: number;
    CompanyId: number;
    CompanyName: string;
    BusTypeName: string;
    DepartureTime: string;
    ArrivalTime: string;
    Duration?: string;
    TripId: string;
    ChartCode: string;
    TotalSeats: number;
    AvailableSeats: number;
    BaseFare: number;
    TotalFare: number;
    ServiceTax: number;
    FareSource?: 'CHART' | 'SEARCH';
    UniqFares?: number[];
    IsAC: boolean;
    IsSleeper: boolean;
    BoardingPoints: GdsBoardingPoint[];
    DroppingPoints: GdsDroppingPoint[];
    CancellationPolicy?: Array<{
        Amt: number;
        Pct: number;
        Mins: number;
    }>;
    Amenities?: string[];
    BookingValidTill?: string;
    IsBookingOpen?: boolean;
    SuretyScore?: number;
    IsGPS?: boolean;
    IsPremium?: boolean;
    IsFlexi?: boolean;
    MTicket?: boolean;
    NonRefundable?: boolean;
    HasDiscount?: boolean;
    DiscountPct?: number;
    DiscountAmt?: number;
    PreponeTill?: string;
    PostponeTill?: string;
    MaxAllowedSeats?: number;
    FromCityId?: number;
    ToCityId?: number;
    FromCityName?: string;
    ToCityName?: string;
    FromName?: string;
    ToName?: string;
    from?: string;
    to?: string;
}
export interface GdsSeatLayoutItem {
    seq_no: number;
    seat_no: string;
    seat_type: number;
    deck: number;
    row: number;
    column: number;
    length: number;
    width: number;
    seat_status: number;
    base_fare: number;
    total_fare: number;
    service_tax: number;
}
export interface GdsChartResponse {
    BusId: number;
    TotalSeats: number;
    AvailableSeats: number;
    Layout: GdsSeatLayoutItem[];
    BoardingPoints: GdsBoardingPoint[];
    DroppingPoints: GdsDroppingPoint[];
    CancellationPolicy: Array<{
        Amt: number;
        Pct: number;
        Mins: number;
    }>;
    MaxAllowedSeats?: number;
    PreponePostponePolicy?: any;
    SuretyScore?: number;
    HasPreHold?: boolean;
    GstEnabled?: boolean;
    PaxVerify?: boolean;
    NonRefundable?: boolean;
    IsCovidSafe?: boolean;
    UniqFares?: number[];
    BaseFare?: number;
    TotalFare?: number;
    ServiceTax?: number;
    BookingValidTill?: string;
    ChartLayout?: any;
    ChartSeats?: any;
    SeatsStatus?: any;
    BusTypeName?: string;
    CompanyName?: string;
    DepartureTime?: string;
    ArrivalTime?: string;
}
export interface GdsPassengerHold {
    SeatNo: string;
    SeatTypeId: number;
    Fare: number;
    Gender: 'M' | 'F';
    Age: number;
    Name: string;
    IsAcSeat: boolean;
}
export interface GdsHoldRequest {
    FromCityId: number;
    ToCityId: number;
    JourneyDate: string;
    BusId: number;
    PickUpID: string;
    DropOffID: string;
    ContactInfo: {
        CustomerName: string;
        Email: string;
        Phone: string;
        Mobile: string;
    };
    GSTDetails?: {
        Gstin: string;
        GstCompany: string;
    };
    Passengers?: GdsPassengerHold[];
}
export interface GdsHoldResponse {
    HoldId: string | number;
    Status: number;
    Message?: string;
    TotalFare: number;
    ExpiryMinutes?: number;
}
export interface GdsBookRequest {
    HoldId: string;
}
export interface GdsBookResponse {
    HoldId: string;
    TicketNo: string;
    PNRNo: string;
    Status: number;
    Message?: string;
    TotalFare: number;
}
export interface GdsBookingStatusResponse {
    HoldId: string;
    Status: number;
    TicketNo?: string;
    PNRNo?: string;
    Message?: string;
}
export interface GdsIsCancellableResponse {
    IsCancellable: boolean;
    ChargePct?: number;
    ChargeAmt?: number;
    TotalFare?: number;
    CancSeatsTotalFare?: number;
    RefundPercentage?: number;
    CancellationCharge?: number;
    RefundAmount: number;
    Message?: string;
}
export interface GdsCancelRequest {
    TicketNo: string;
    SeatNos: string;
    PNR?: string;
    PNRNo?: string;
}
export interface GdsCancelResponse {
    Status: number;
    NewHoldId?: string | number;
    NewTicketNo?: string;
    NewPNRNo?: string;
    NewTotalFare?: number;
    ChargeAmt?: number;
    ChargePct?: number;
    RefundAmount: number;
    CancellationCharge: number;
    TotalFare?: number;
    Message?: string;
}
export interface GdsPickupInfo {
    PickupTime?: string;
    Address?: string;
    Phone?: string;
    Landmark?: string;
    PickupName?: string;
}
export interface GdsPassengerDetail {
    IsAcSeat?: boolean;
    Age?: number;
    Fare?: number;
    SeatType?: string;
    SeatNo?: string;
    Gender?: string;
    Name?: string;
}
export interface GdsContactInfo {
    Mobile?: string;
    Phone?: string;
    Email?: string;
    CustomerName?: string;
}
export interface GdsBookingDetailsResponse {
    IsCancelled?: boolean;
    TotalFare?: number;
    TotalSeats?: number;
    PickupInfo?: GdsPickupInfo;
    Passengers?: GdsPassengerDetail[];
    ContactInfo?: GdsContactInfo;
    BusTypeName?: string;
    DepartureDateTime?: string;
    ArrivalDateTime?: string;
    JourneyDate?: string;
    ToCityName?: string;
    FromCityName?: string;
    CompanyName?: string;
    TicketNo?: string;
    PNRNo?: string;
    Status?: string | number;
    BusId?: number;
    Seats?: any[];
    [key: string]: any;
}
export interface GdsBalanceResponse {
    Balance: number;
    Currency: string;
}
/** Standard GDS Adapter interface */
export interface IGdsAdapter {
    getCities(): Promise<GdsCity[]>;
    searchBuses(params: GdsSearchParams): Promise<GdsBusSearchResult[]>;
    searchBus(params: {
        busId: number;
        fromCityId: number;
        toCityId: number;
        journeyDate: string;
    }): Promise<GdsBusSearchResult[]>;
    getSeatChart(busId: number): Promise<GdsChartResponse>;
    holdSeats(params: GdsHoldRequest): Promise<GdsHoldResponse>;
    bookSeats(holdId: string): Promise<GdsBookResponse>;
    checkBookingStatus(holdId: string): Promise<GdsBookingStatusResponse>;
    isCancellable(ticketNo: string, seatNos: string): Promise<GdsIsCancellableResponse>;
    cancelSeats(params: GdsCancelRequest): Promise<GdsCancelResponse>;
    getBookingDetails(pnr: string, ticketNo: string): Promise<GdsBookingDetailsResponse>;
    getBalance(): Promise<GdsBalanceResponse>;
}
//# sourceMappingURL=types.d.ts.map