import type { BillSplitInput } from "@/lib/bills/split";
import type {
  BillSplitItemRow,
  BillSplitRow,
  OrderItemRow,
  OrderRow,
  PaymentRow,
} from "@/types/database";

export type BillDetail = {
  sessionId: string;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  orders: (OrderRow & { items: OrderItemRow[] })[];
  payments: PaymentRow[];
  splits: BillSplitRow[];
  splitItems: BillSplitItemRow[];
};

export type BillFormState = {
  success?: true;
  error?: "forbidden" | "invalidInput" | "conflict" | "alreadyPaid" | "generic";
};

export type BillSplitFormInput = BillSplitInput;
