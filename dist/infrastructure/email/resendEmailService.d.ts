export declare class ResendEmailService {
    private static instance;
    private constructor();
    static getInstance(): ResendEmailService;
    sendEmail(params: {
        to: string;
        subject: string;
        html: string;
        attachments?: Array<{
            filename: string;
            content: string;
        }>;
    }): Promise<{
        id?: string;
        skipped?: boolean;
        reason?: string;
    }>;
    sendBookingConfirmationEmail(bookingId: string, overrideRecipient?: string, options?: {
        force?: boolean;
    }): Promise<{
        sent: boolean;
        id?: string;
        skipped?: boolean;
    }>;
}
//# sourceMappingURL=resendEmailService.d.ts.map