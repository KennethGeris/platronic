import type { SessionErrorCode } from "./schemas";
import type {
  BillSplitItemRow,
  BillSplitRow,
  OrderItemRow,
  OrderRow,
  PaymentRow,
  TableSessionRow,
} from "@/types/database";

export type SessionFormState = {
  success?: true;
  error?: SessionErrorCode;
};

export type SessionRpcResult = {
  ok: boolean;
  error?: string;
  sessionId?: string;
  replayed?: boolean;
  status?: string;
};

export type SessionDetail = {
  session: TableSessionRow;
  orders: (OrderRow & { items: OrderItemRow[] })[];
  payments: PaymentRow[];
  splits: BillSplitRow[];
  splitItems: BillSplitItemRow[];
};
