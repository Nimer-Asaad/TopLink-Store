export interface Shop {
  catalog_enabled: number; store_whatsapp: string | null; store_contact: string | null; store_hours: string | null; delivery_areas: string | null;
  id: number; name: string; owner_name: string | null; owner_phone: string; currency: string; timezone: string;
  info: string; morning_time: string; report_time: string; telegram_chat_id: string | null;
  wa_phone_number_id: string | null; has_whatsapp_token: boolean; wa_template_name: string | null; wa_template_lang: string | null;
  receipt_phone: string | null; receipt_address: string | null; receipt_footer: string | null; receipt_format: string | null;
}
export interface Me { service_plans:Record<string,[string,string,number,number?,boolean?]>; shop: Shop; repair_statuses: Record<string, string>; service_categories: Record<string, string> }
export interface Product {
  image_url: string | null; online: number; brand: string | null;
  id: number; name: string; category: string | null; barcode: string | null; cost_price: number; sell_price: number;
  quantity: number; min_quantity: number; supplier_id: number | null; notes: string | null; track_imei: number;
}
export interface SaleItem { id: number; name: string; quantity: number; unit_price: number; unit_cost: number; product_id: number | null }
export interface Sale {
  id: number; total: number; profit: number; paid: number; discount: number; customer_name: string | null;
  customer_phone: string | null; payment_method: string; source: string; created_at: string; items: SaleItem[];
}
export interface Repair {
  tracking_token: string; serial: string | null; condition_notes: string | null; photos?: string[];
  due_at: string | null; finished_at: string | null; warranty_days: number; updated_at: string;
  id: number; customer_name: string | null; customer_phone: string; device: string; model: string | null; imei: string | null;
  issue: string; status: string; status_label: string; price: number | null; part_name: string | null; part_cost: number | null;
  deposit: number; eta: string | null; notes: string | null; created_at: string; supplier_id: number | null;
}
export interface Supplier { id: number; name: string; phone: string | null; visit_days: string; address: string | null; notes: string | null; debt: number }
export interface Customer { phone: string; name: string | null; debt: number; purchases: number; repairs: number }
export interface Debt {
  id: number; customer_name: string | null; customer_phone: string | null; source_type: string; source_id: number | null;
  amount: number; paid: number; remaining: number; note: string | null; settled: number; created_at: string;
}
export interface Service {
  id: number; category: string; provider: string | null; customer_name: string | null; reference: string | null;
  amount: number; provider_cost: number; profit: number; status: string; created_at: string; note: string | null;
}
export interface ProfitShare {goods:number;services:number;side:number;discounts:number;repairs:number;total:number;third:number}
export interface Daily {
  share:ProfitShare;
  date: string; sales_count: number; revenue: number; cost_of_goods: number; gross_profit: number; expenses: number;
  net_profit: number; collected_cash: number; unpaid_by_customers: number; supplier_debt_total: number;
  customer_debt_total: number; total_profit_incl_services: number;
  services: { count: number; amount: number; profit: number };
  inventory: { cost_value: number; sell_value: number; units: number; products: number };
  low_stock: { id: number; name: string; quantity: number; image_url?:string; min: number }[];
  top_items: { name: string; qty: number; profit: number }[];
  open_repairs: number; ready_repairs: number; open_inquiries: number; open_orders: number;
  drawer: ShiftSummary[];
}
export interface DayPoint { date: string; count: number; revenue: number; profit: number; services_profit: number }
export interface Outbox { id: number; to_phone: string; text: string; channel: string; status: string; error: string | null; created_at: string }
export interface CustomerOrder {
  id: number; customer_name: string | null; customer_phone: string; address: string | null; note: string | null; total: number; area: string | null; delivery_fee: number;
  fulfillment: string; status: "pending" | "confirmed" | "completed" | "cancelled"; status_label: string; source: string; created_at: string;
  items: { product_id: number | null; name: string; quantity: number; unit_price: number }[];
}
export interface SupplierOrder { id: number; supplier_id: number; supplier_name: string; item_name: string; quantity: number; unit_cost: number | null; status: string; eta: string | null; repair_id: number | null }
export interface Inquiry { id: number; supplier_name: string; part_name: string; status: string; price: number | null; eta: string | null; repair_id: number | null; reply_note: string | null }
export interface CashMovement { id: number; kind: "in" | "out"; amount: number; reason: string | null; created_at: string }
export interface ShiftSummary {
  shift_id: number; opened_at: string; closed_at: string | null; opening_cash: number;
  in: { sales: number; repair_deposits: number; debt_payments: number; services: number; manual: number };
  out: { supplier_payments: number; expenses: number; manual: number };
  cash_in: number; cash_out: number; expected_cash: number; counted_cash: number | null; difference: number | null;
  movements: CashMovement[];
}
export interface Shift {
  id: number; opened_at: string; closed_at: string | null; opening_cash: number; local_date: string;
  counted_cash: number | null; expected_cash: number | null; difference: number | null; note: string | null;
}
