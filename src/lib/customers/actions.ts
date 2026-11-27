"use server";

import { revalidatePath } from "next/cache";
import { requireSession, type ActiveSession } from "@/lib/auth/dal";
import { canManageRestaurant, canViewReports } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import {
  adjustCustomerPoints,
  getCustomerById,
  insertCustomer,
  updateCustomer,
} from "@/lib/customers/repository";
import {
  customerIdSchema,
  customerSchema,
  loyaltyAdjustmentSchema,
  validatePointsAdjustment,
} from "@/lib/customers/schemas";
import type { CustomerActionState } from "@/lib/customers/types";

async function requireCustomerEditor(): Promise<ActiveSession | null> {
  const session = await requireSession();
  if (
    !canAccessModule(session.role, "customers") ||
    !canViewReports(session.role)
  ) {
    return null;
  }
  return session;
}

function formValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function customerFormValues(formData: FormData) {
  return {
    name: formValue(formData, "name"),
    email: formValue(formData, "email"),
    phone: formValue(formData, "phone"),
    notes: formValue(formData, "notes"),
  };
}

function revalidateCustomers(): void {
  revalidatePath("/customers");
}

export async function createCustomerAction(
  _previous: CustomerActionState,
  formData: FormData,
): Promise<CustomerActionState> {
  const session = await requireCustomerEditor();
  if (!session) {
    return { error: "forbidden" };
  }

  const parsed = customerSchema.safeParse(customerFormValues(formData));
  if (!parsed.success) {
    return { error: "invalidInput" };
  }

  try {
    await insertCustomer(session.restaurant.id, parsed.data);
    revalidateCustomers();
    return { success: true };
  } catch {
    return { error: "generic" };
  }
}

export async function updateCustomerAction(
  _previous: CustomerActionState,
  formData: FormData,
): Promise<CustomerActionState> {
  const session = await requireCustomerEditor();
  if (!session) {
    return { error: "forbidden" };
  }

  const idResult = customerIdSchema.safeParse(formData.get("id"));
  const parsed = customerSchema.safeParse(customerFormValues(formData));
  if (!idResult.success || !parsed.success) {
    return { error: "invalidInput" };
  }

  try {
    const existing = await getCustomerById(session.restaurant.id, idResult.data);
    if (!existing) {
      return { error: "invalidCustomer" };
    }
    await updateCustomer(session.restaurant.id, idResult.data, parsed.data);
    revalidateCustomers();
    return { success: true };
  } catch {
    return { error: "generic" };
  }
}

export async function adjustLoyaltyPointsAction(
  _previous: CustomerActionState,
  formData: FormData,
): Promise<CustomerActionState> {
  const session = await requireCustomerEditor();
  if (!session) {
    return { error: "forbidden" };
  }

  const parsed = loyaltyAdjustmentSchema.safeParse({
    customerId: formData.get("customerId"),
    pointsDelta: formValue(formData, "pointsDelta"),
    reason: formValue(formData, "reason"),
    manualCorrection: formValue(formData, "manualCorrection") === "on",
  });
  if (!parsed.success) {
    return { error: "invalidInput" };
  }

  const canManuallyCorrect = canManageRestaurant(session.role);
  if (parsed.data.manualCorrection && !canManuallyCorrect) {
    return { error: "manualCorrectionForbidden" };
  }

  try {
    const customer = await getCustomerById(
      session.restaurant.id,
      parsed.data.customerId,
    );
    if (!customer) {
      return { error: "invalidCustomer" };
    }

    const issue = validatePointsAdjustment({
      balance: customer.loyaltyPoints,
      delta: parsed.data.pointsDelta,
      manualCorrection: parsed.data.manualCorrection,
      canManuallyCorrect,
    });
    if (issue === "invalidPoints") {
      return { error: "invalidInput" };
    }
    if (issue === "negativeBalance") {
      return { error: "negativeBalance" };
    }
    if (issue === "manualCorrectionForbidden") {
      return { error: "manualCorrectionForbidden" };
    }

    await adjustCustomerPoints(
      session.restaurant.id,
      parsed.data.customerId,
      parsed.data.pointsDelta,
      parsed.data.reason,
      parsed.data.manualCorrection && canManuallyCorrect,
    );
    revalidateCustomers();
    return { success: true };
  } catch {
    return { error: "generic" };
  }
}
