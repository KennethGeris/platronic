/** Serializable view models for the customer manager. */

export type CustomerView = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  loyaltyPoints: number;
  createdAt: string;
};

export type LoyaltyTransactionView = {
  id: string;
  customerId: string;
  pointsDelta: number;
  reason: string;
  createdAt: string;
};

export type CustomerActionState = {
  error?:
    | "invalidInput"
    | "forbidden"
    | "invalidCustomer"
    | "negativeBalance"
    | "manualCorrectionForbidden"
    | "generic";
  success?: boolean;
};
