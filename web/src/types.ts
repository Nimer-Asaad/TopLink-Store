export interface Shop {
  catalog_enabled: number; store_whatsapp: string | null; store_contact: string | null; store_hours: string | null; delivery_areas: string | null; partner_name: string | null; sell_short: number;
  id: number; name: string; owner_name: string | null; owner_phone: string; currency: string; timezone: string;
  info: string; morning_time: string; report_time: string; telegram_chat_id: string | null;
  wa_phone_number_id: string | null; has_whatsapp_token: boolean; wa_template_name: string | null; wa_template_lang: string | null;
  receipt_phone: string | null; receipt_address: string | null; receipt_footer: string | null; receipt_format: string | null;
  meta_pixel_id?: string | null; tiktok_pixel_id?: string | null;
}
export interface Me {
  shop: Shop;
  /** [الاسم، التصنيف، النسبة بالعشرة آلاف، زيادة بالأغورة، محسوبة من التكلفة] */
  service_plans: Record<string, [string, string, number, number?, boolean?]>;
}
export interface Product {
  tl_code?: string;
  /** card = المنتج اللي الصنف منه، وchoices كم صنف فيه، وmodel اللون أو الموديل */
  card: string; card_name: string; model: string;
  /** صور زيادة، نفسها لكل الموديلات */
  photos: string[]; video: string | null;
  supplier: string | null; choices: number; stopped: number; supplied: number | null; site_price: number | null; image_url: string | null; online: number; tag: "new" | "sale" | null; brand: string | null;
  /** scan_code = باركود السكانر، وheld = محجوز لطلبات أونلاين (مش محسوب بالكمية) */
  scan_code: string | null; held: number;
  /** صنف من منتج بالمحل: رقم المنتج الأصلي، واسم الصنف (الأصلي بين أصنافه ممكن يكون إله اسم كمان) */
  parent_id: number | null; kind: string | null;
  /** شرح منتج المحل. فاضي لبضاعة الموردين */
  about: string | null;
  id: number; name: string; category: string | null; barcode: string | null; cost_price: number; sell_price: number;
  quantity: number; min_quantity: number; supplier_id: number | null; notes: string | null; track_imei: number;
}
export interface DayPoint { date: string; count: number; revenue: number; profit: number; services_profit: number }
/** وصل الزبون الخبر من البوت؟ null = لسا، أو ما بنعرف */
export type Told = "yes" | "never_wrote" | "day_over" | null;
export interface CustomerOrder {
  id: number; customer_name: string | null; customer_phone: string; address: string | null; note: string | null; total: number; area: string | null; delivery_fee: number;
  fulfillment: string; status: "pending" | "confirmed" | "arrived" | "shipped" | "completed" | "cancelled"; status_label: string; source: string; created_at: string;
  updated_at: string; in_shop: boolean; when: string | null; stage_sent: string | null; customer_told: Told; trial: 0 | 1;
  notes: { id: number; text: string; send: 0 | 1; told: Told; created_at: string }[];
  items: { product_id: number | null; name: string; quantity: number; unit_price: number; supplier: string | null; supplier_code: string | null;
    /** own = بضاعة المحل نفسه. shop = كم قطعة منه من المحل (مش موجود بالطلبات القديمة). near = نفسه موجود بالمحل ولسا ما انوخذ */
    own: boolean; shop_name: string | null; shop?: number; near?: { name: string; quantity: number } }[];
}
/** المبالغ بالأغورة (server/src/business/reports.js) */
export interface StoreReport {
  from: string; to: string;
  sales: { count: number; revenue: number; profit: number; services_profit: number; without_cost: number };
  sold: { name: string; qty: number; profit: number }[];
  orders: {
    count: number; customers: number; total: number; website: number; whatsapp: number;
    pending: number; confirmed: number; arrived: number; shipped: number; completed: number; cancelled: number; products: { name: string; qty: number }[];
  };
}
/** من بوت الواتساب (server/src/bot-client.js) */
export interface BotSummary {
  conversations: number; customers: number; messages_in: number; messages_out: number; orders: number; products: { id: string; name: string; count: number }[];
}
/** ردود الشهر من الألف اللي ببلاش. month زي "2026-12" */
export interface BotReplies { month: string; count: number; free: number; warn_at: number[]; paid_news: boolean }
export interface BotConversation { id: string; name: string | null; phone: string; last_at: string; last_text: string; messages: number; order_id: number | null }
export interface BotMessage { from: "customer" | "bot" | "owner"; text: string; at: string }
