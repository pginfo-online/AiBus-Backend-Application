import { PassengerInput } from "./users.validation";
export declare class PassengersService {
    remove(userId: string, id: string): Promise<{
        id: string;
    }>;
    list(userId: string): Promise<{
        mobile: string | null;
        name: string;
        userId: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        dateOfBirth: Date | null;
        gender: string;
        age: number | null;
        ageRecordedOn: Date | null;
    }[]>;
    save(userId: string, input: PassengerInput, id?: string, requestKey?: string): Promise<{
        mobile: string | null;
        name: string;
        userId: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        dateOfBirth: Date | null;
        gender: string;
        age: number | null;
        ageRecordedOn: Date | null;
    }>;
}
//# sourceMappingURL=passengers.service.d.ts.map