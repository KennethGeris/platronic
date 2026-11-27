export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type MemberRole = "owner" | "manager" | "server" | "cashier" | "kitchen";

export type OrderStatus =
  | "draft"
  | "placed"
  | "preparing"
  | "ready"
  | "served"
  | "paid"
  | "cancelled";

export type OrderType = "dine_in" | "takeout" | "qr";

export type PaymentMethod = "cash" | "card" | "interac" | "other";

/** Methods an owner may enable for a restaurant. `card` uses the Stripe adapter. */
export type EnabledPaymentMethod = "cash" | "card" | "interac";

export type PosMode = "demo" | "export";

export type PaymentStatus = "pending" | "completed" | "refunded" | "failed";

export type ReservationStatus =
  | "pending"
  | "confirmed"
  | "seated"
  | "cancelled"
  | "no_show";

export type TableStatus = "available" | "occupied" | "reserved" | "inactive";

export type ProfileRow = {
  id: string;
  full_name: string | null;
  locale: string;
  created_at: string;
  updated_at: string;
};

export type RestaurantRow = {
  id: string;
  name: string;
  slug: string;
  currency: string;
  timezone: string;
  default_locale: string;
  address: string | null;
  phone: string | null;
  is_published: boolean;
  payment_methods_enabled: EnabledPaymentMethod[];
  pos_mode: PosMode;
  created_at: string;
  updated_at: string;
};

export type MembershipRow = {
  id: string;
  restaurant_id: string;
  user_id: string;
  role: MemberRole;
  pin_hash: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type MenuCategoryRow = {
  id: string;
  restaurant_id: string;
  name_en: string;
  name_fr: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type MenuItemRow = {
  id: string;
  restaurant_id: string;
  category_id: string | null;
  name_en: string;
  name_fr: string;
  description_en: string | null;
  description_fr: string | null;
  price_cents: number;
  tax_rate_bps: number;
  is_active: boolean;
  is_available: boolean;
  image_url: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type MenuModifierRow = {
  id: string;
  restaurant_id: string;
  menu_item_id: string;
  name_en: string;
  name_fr: string;
  price_delta_cents: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type InventoryItemRow = {
  id: string;
  restaurant_id: string;
  name: string;
  unit: string;
  quantity: number;
  low_stock_threshold: number;
  created_at: string;
  updated_at: string;
};

export type DiningTableRow = {
  id: string;
  restaurant_id: string;
  label: string;
  seats: number;
  status: TableStatus;
  qr_token: string;
  created_at: string;
  updated_at: string;
};

export type CustomerRow = {
  id: string;
  restaurant_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  loyalty_points: number;
  created_at: string;
  updated_at: string;
};

export type ReservationRow = {
  id: string;
  restaurant_id: string;
  table_id: string | null;
  customer_id: string | null;
  customer_name: string;
  customer_phone: string | null;
  party_size: number;
  reserved_at: string;
  duration_minutes: number;
  status: ReservationStatus;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type OrderRow = {
  id: string;
  restaurant_id: string;
  order_number: number;
  table_id: string | null;
  customer_id: string | null;
  order_type: OrderType;
  status: OrderStatus;
  subtotal_cents: number;
  tax_cents: number;
  total_cents: number;
  notes: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  created_by: string | null;
  client_created_at: string | null;
  created_at: string;
  updated_at: string;
};

export type OrderItemRow = {
  id: string;
  restaurant_id: string;
  order_id: string;
  menu_item_id: string | null;
  name_en: string;
  name_fr: string;
  unit_price_cents: number;
  quantity: number;
  notes: string | null;
  line_total_cents: number;
  created_at: string;
};

export type PaymentRow = {
  id: string;
  restaurant_id: string;
  order_id: string;
  method: PaymentMethod;
  amount_cents: number;
  status: PaymentStatus;
  provider_ref: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type LoyaltyTransactionRow = {
  id: string;
  restaurant_id: string;
  customer_id: string;
  order_id: string | null;
  points_delta: number;
  reason: string;
  created_at: string;
};

export type AuditLogRow = {
  id: string;
  restaurant_id: string | null;
  actor_id: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  metadata: Json;
  created_at: string;
};

type TableDefinition<Row, Insert, Update> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

type Timestamped = {
  id: string;
  created_at: string;
  updated_at: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: TableDefinition<
        ProfileRow,
        {
          id: string;
          full_name?: string | null;
          locale?: string;
          created_at?: string;
          updated_at?: string;
        },
        {
          full_name?: string | null;
          locale?: string;
          updated_at?: string;
        }
      >;
      restaurants: TableDefinition<
        RestaurantRow,
        {
          id?: string;
          name: string;
          slug: string;
          currency?: string;
          timezone?: string;
          default_locale?: string;
          address?: string | null;
          phone?: string | null;
          is_published?: boolean;
          payment_methods_enabled?: EnabledPaymentMethod[];
          pos_mode?: PosMode;
          created_at?: string;
          updated_at?: string;
        },
        {
          name?: string;
          slug?: string;
          currency?: string;
          timezone?: string;
          default_locale?: string;
          address?: string | null;
          phone?: string | null;
          is_published?: boolean;
          payment_methods_enabled?: EnabledPaymentMethod[];
          pos_mode?: PosMode;
          updated_at?: string;
        }
      >;
      memberships: TableDefinition<
        MembershipRow,
        {
          id?: string;
          restaurant_id: string;
          user_id: string;
          role?: MemberRole;
          pin_hash?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        },
        {
          role?: MemberRole;
          pin_hash?: string | null;
          is_active?: boolean;
          updated_at?: string;
        }
      >;
      menu_categories: TableDefinition<
        MenuCategoryRow,
        {
          id?: string;
          restaurant_id: string;
          name_en: string;
          name_fr: string;
          sort_order?: number;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        },
        {
          name_en?: string;
          name_fr?: string;
          sort_order?: number;
          is_active?: boolean;
          updated_at?: string;
        }
      >;
      menu_items: TableDefinition<
        MenuItemRow,
        {
          id?: string;
          restaurant_id: string;
          category_id?: string | null;
          name_en: string;
          name_fr: string;
          description_en?: string | null;
          description_fr?: string | null;
          price_cents: number;
          tax_rate_bps?: number;
          is_active?: boolean;
          is_available?: boolean;
          image_url?: string | null;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        },
        {
          category_id?: string | null;
          name_en?: string;
          name_fr?: string;
          description_en?: string | null;
          description_fr?: string | null;
          price_cents?: number;
          tax_rate_bps?: number;
          is_active?: boolean;
          is_available?: boolean;
          image_url?: string | null;
          sort_order?: number;
          updated_at?: string;
        }
      >;
      menu_modifiers: TableDefinition<
        MenuModifierRow,
        {
          id?: string;
          restaurant_id: string;
          menu_item_id: string;
          name_en: string;
          name_fr: string;
          price_delta_cents?: number;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        },
        {
          name_en?: string;
          name_fr?: string;
          price_delta_cents?: number;
          is_active?: boolean;
          updated_at?: string;
        }
      >;
      inventory_items: TableDefinition<
        InventoryItemRow,
        {
          id?: string;
          restaurant_id: string;
          name: string;
          unit?: string;
          quantity?: number;
          low_stock_threshold?: number;
          created_at?: string;
          updated_at?: string;
        },
        {
          name?: string;
          unit?: string;
          quantity?: number;
          low_stock_threshold?: number;
          updated_at?: string;
        }
      >;
      dining_tables: TableDefinition<
        DiningTableRow,
        {
          id?: string;
          restaurant_id: string;
          label: string;
          seats?: number;
          status?: TableStatus;
          qr_token?: string;
          created_at?: string;
          updated_at?: string;
        },
        {
          label?: string;
          seats?: number;
          status?: TableStatus;
          qr_token?: string;
          updated_at?: string;
        }
      >;
      customers: TableDefinition<
        CustomerRow,
        {
          id?: string;
          restaurant_id: string;
          name: string;
          email?: string | null;
          phone?: string | null;
          notes?: string | null;
          loyalty_points?: number;
          created_at?: string;
          updated_at?: string;
        },
        {
          name?: string;
          email?: string | null;
          phone?: string | null;
          notes?: string | null;
          loyalty_points?: number;
          updated_at?: string;
        }
      >;
      reservations: TableDefinition<
        ReservationRow,
        {
          id?: string;
          restaurant_id: string;
          table_id?: string | null;
          customer_id?: string | null;
          customer_name: string;
          customer_phone?: string | null;
          party_size: number;
          reserved_at: string;
          duration_minutes?: number;
          status?: ReservationStatus;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        },
        {
          table_id?: string | null;
          customer_id?: string | null;
          customer_name?: string;
          customer_phone?: string | null;
          party_size?: number;
          reserved_at?: string;
          duration_minutes?: number;
          status?: ReservationStatus;
          notes?: string | null;
          updated_at?: string;
        }
      >;
      orders: TableDefinition<
        OrderRow,
        {
          id: string;
          restaurant_id: string;
          order_number?: number;
          table_id?: string | null;
          customer_id?: string | null;
          order_type?: OrderType;
          status?: OrderStatus;
          subtotal_cents?: number;
          tax_cents?: number;
          total_cents?: number;
          notes?: string | null;
          customer_name?: string | null;
          customer_email?: string | null;
          customer_phone?: string | null;
          created_by?: string | null;
          client_created_at?: string | null;
          created_at?: string;
          updated_at?: string;
        },
        {
          table_id?: string | null;
          customer_id?: string | null;
          order_type?: OrderType;
          status?: OrderStatus;
          subtotal_cents?: number;
          tax_cents?: number;
          total_cents?: number;
          notes?: string | null;
          customer_name?: string | null;
          customer_email?: string | null;
          customer_phone?: string | null;
          updated_at?: string;
        }
      >;
      order_items: TableDefinition<
        OrderItemRow,
        {
          id?: string;
          // Backfilled by migration 0003; callers may omit it on insert.
          restaurant_id?: string;
          order_id: string;
          menu_item_id?: string | null;
          name_en: string;
          name_fr: string;
          unit_price_cents: number;
          quantity?: number;
          notes?: string | null;
          line_total_cents: number;
          created_at?: string;
        },
        {
          quantity?: number;
          notes?: string | null;
          line_total_cents?: number;
        }
      >;
      payments: TableDefinition<
        PaymentRow,
        {
          id?: string;
          restaurant_id: string;
          order_id: string;
          method: PaymentMethod;
          amount_cents: number;
          status?: PaymentStatus;
          provider_ref?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        },
        {
          method?: PaymentMethod;
          amount_cents?: number;
          status?: PaymentStatus;
          provider_ref?: string | null;
          updated_at?: string;
        }
      >;
      loyalty_transactions: TableDefinition<
        LoyaltyTransactionRow,
        {
          id?: string;
          restaurant_id: string;
          customer_id: string;
          order_id?: string | null;
          points_delta: number;
          reason: string;
          created_at?: string;
        },
        never
      >;
      audit_logs: TableDefinition<
        AuditLogRow,
        {
          id?: string;
          restaurant_id?: string | null;
          actor_id?: string | null;
          action: string;
          entity: string;
          entity_id?: string | null;
          metadata?: Json;
          created_at?: string;
        },
        never
      >;
    };
    Views: Record<string, never>;
    Functions: {
      is_member: {
        Args: { p_restaurant_id: string };
        Returns: boolean;
      };
      has_role: {
        Args: { p_restaurant_id: string; p_roles: MemberRole[] };
        Returns: boolean;
      };
      current_restaurant_ids: {
        Args: Record<string, never>;
        Returns: string[];
      };
    };
    Enums: {
      member_role: MemberRole;
      order_status: OrderStatus;
      order_type: OrderType;
      payment_method: PaymentMethod;
      payment_status: PaymentStatus;
      reservation_status: ReservationStatus;
      table_status: TableStatus;
    };
    CompositeTypes: Record<string, never>;
  };
};

export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];

export type MembershipWithRestaurant = MembershipRow & {
  restaurants: RestaurantRow | null;
};

export type { Timestamped };
