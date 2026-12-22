// أدوات البوت: كل أداة مربوطة بموديول من الموديولات الجاهزة.
// roles = مين مسموحله يستعملها: owner (صاحب المحل/موظف)، customer (زبون)، supplier (تاجر).
import { normPhone, money, localDate } from "../util.js";
import { run as dbRun } from "../db.js";
import { sendText, notifyOwner, emitEvent } from "../messaging.js";
import { setContactName } from "../business/contacts.js";
import {
  searchProducts, getProduct, addProduct, updateProduct, recordSale, cancelSale,
  lowStock, inventoryValue, addExpense, salesOn,
} from "../business/inventory.js";
import {
  addSupplier, updateSupplier, getSupplier, listSuppliers, supplierDebt, supplierStatement,
  recordPurchase, recordSupplierPayment, recordSupplierCharge, createInquiry, getInquiry, answerInquiry,
  openInquiriesForSupplier, inquiriesForRepair, openInquiries, createSupplierOrder, getSupplierOrder,
  updateSupplierOrder, openOrdersForSupplier, openOrders,
} from "../business/suppliers.js";
import { createRepair, getRepair, updateRepair, listRepairs, REPAIR_STATUS } from "../business/repairs.js";
import {
  createCustomerOrder, listCustomerOrders, getCustomerOrder, setCustomerOrderStatus, completeCustomerOrder,
} from "../business/orders.js";
import { dailySummary, formatDailyReport, supplierVisitBrief } from "../business/reports.js";
import { listCustomers, customerProfile, addDebt, payDebt } from "../business/customers.js";
import { addService, SERVICE_CATEGORIES } from "../business/services.js";
import { currentShift, shiftSummary, cashMovement } from "../business/cash.js";
import { afterSale, notifyRepairCustomer, AUTO_NOTIFY_STATUSES } from "../notifications.js";

// ---------- مساعدات ----------
const S = (description) => ({ type: "string", description });
const N = (description) => ({ type: "number", description });
const I = (description) => ({ type: "integer", description });
const B = (description) => ({ type: "boolean", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });

const ownerProduct = (p) => ({
  id: p.id, name: p.name, category: p.category, quantity: p.quantity, min_quantity: p.min_quantity,
  cost_price: p.cost_price, sell_price: p.sell_price || null,
  price_note: p.sell_price > 0 ? undefined : "ما إله سعر بيع — اسأل صاحب المحل",
  supplier_id: p.supplier_id,
});

// الزبون ما بيشوف التكلفة ولا التاجر ولا الكمية بالضبط
const customerProduct = (p) => ({
  id: p.id, name: p.name, category: p.category,
  available: p.quantity > 0,
  price: p.sell_price > 0 ? p.sell_price : null,
  price_note: p.sell_price > 0 ? undefined : "السعر مش محدد — لازم نسأل صاحب المحل، لا تخترع سعر",
});

const repairView = (r, { forCustomer = false } = {}) => {
  const base = {
    id: r.id, device: r.device, issue: r.issue, status: r.status, status_label: r.status_label,
    price: r.price ?? null, eta: r.eta, part_name: r.part_name, created_at: r.created_at,
  };
  if (forCustomer) return base;
  return { ...base, customer_name: r.customer_name, customer_phone: r.customer_phone,
    part_cost: r.part_cost, supplier_id: r.supplier_id, notes: r.notes };
};

function requireRepair(shopId, id) {
  const r = getRepair(shopId, id);
  if (!r) throw new Error(`ما في تصليح رقم ${id}`);
  return r;
}

async function messageSupplier(shop, supplier, text) {
  if (!supplier.phone) return { sent: false, reason: `التاجر ${supplier.name} ما إله رقم` };
  const r = await sendText(shop, supplier.phone, text, { role: "supplier" });
  return { sent: r?.status !== "failed", status: r?.status, error: r?.error || undefined };
}

// ---------- الأدوات ----------
export const TOOLS = [
  // ===== المخزون =====
  {
    name: "search_products",
    roles: ["owner", "customer"],
    description: "بحث بالمخزون عن منتج أو قطعة (بالاسم/التصنيف). استعملها قبل ما تحكي عن أي سعر أو توفر. query فاضي = كل المنتجات.",
    input_schema: obj({ query: S("كلمات البحث، مثال: شاحن ايفون، شاشة A51"), in_stock_only: B("بس الموجود بالمخزون") }),
    run: ({ shop, role }, i) => {
      const rows = searchProducts(shop.id, i.query || "", { inStockOnly: !!i.in_stock_only });
      return { count: rows.length, products: rows.map(role === "owner" ? ownerProduct : customerProduct) };
    },
  },
  {
    name: "add_product",
    roles: ["owner"],
    description: "إضافة منتج جديد للمخزون. سعر البيع لازم يحدده صاحب المحل بنفسه — إذا ما حكاه اسأله، لا تخترعه.",
    input_schema: obj({
      name: S("اسم المنتج"), category: S("التصنيف"), cost_price: N("سعر التكلفة"),
      sell_price: N("سعر البيع اللي حدده صاحب المحل"), quantity: I("الكمية"), min_quantity: I("الحد الأدنى للتنبيه"),
      supplier_id: I("رقم التاجر"), notes: S("ملاحظات"),
    }, ["name", "sell_price"]),
    run: ({ shop }, i) => ({ product: ownerProduct(addProduct(shop.id, i)) }),
  },
  {
    name: "update_product",
    roles: ["owner"],
    description: "تعديل منتج: سعر بيع/تكلفة، الكمية (جرد)، الحد الأدنى، التاجر، أو active=0 لحذفه.",
    input_schema: obj({
      product_id: I("رقم المنتج"), name: S(""), category: S(""), cost_price: N(""), sell_price: N(""),
      quantity: I("الكمية الجديدة بعد الجرد"), min_quantity: I(""), supplier_id: I(""), notes: S(""), active: I("1 أو 0"),
    }, ["product_id"]),
    run: ({ shop }, { product_id, ...patch }) => ({ product: ownerProduct(updateProduct(shop.id, product_id, patch)) }),
  },
  {
    name: "stock_overview",
    roles: ["owner"],
    description: "النواقص (تحت الحد الأدنى) + رأس المال بالبضاعة (بسعر التكلفة والبيع).",
    input_schema: obj({ supplier_id: I("اختياري: نواقص تاجر معيّن") }),
    run: ({ shop }, i) => ({
      low_stock: lowStock(shop.id, i.supplier_id || null).map(ownerProduct),
      inventory_value: inventoryValue(shop.id),
    }),
  },

  // ===== المبيعات والمصاريف =====
  {
    name: "record_sale",
    roles: ["owner"],
    description: "تسجيل بيعة. كل قطعة: product_id (من search_products) أو name+unit_price لإشي مش بالمخزون. إذا ما انحكى سعر بيُستعمل سعر البيع المسجل. بتنقص المخزون وبترجع الربح.",
    input_schema: obj({
      items: {
        type: "array",
        items: obj({ product_id: I(""), name: S(""), quantity: I(""), unit_price: N("سعر البيع الفعلي للقطعة"), unit_cost: N("") }),
      },
      customer_name: S(""), customer_phone: S(""), paid: N("المدفوع إذا أقل من المجموع"),
      payment_method: S("cash | card | transfer"), discount: N("خصم على المجموع"), note: S(""),
    }, ["items"]),
    run: async (ctx, i) => {
      const sale = recordSale(ctx.shop.id, { ...i, source: "bot" });
      await afterSale(ctx.shop, sale, { actorPhone: ctx.phone, actorName: ctx.contact?.name });
      return {
        sale_id: sale.id, total: sale.total, profit: sale.profit, paid: sale.paid,
        items: sale.items.map((x) => ({ name: x.name, quantity: x.quantity, unit_price: x.unit_price })),
        low_stock_now: sale.low_stock_after.map((p) => ({ name: p.name, quantity: p.quantity, min: p.min_quantity })),
      };
    },
  },
  {
    name: "cancel_sale",
    roles: ["owner"],
    description: "إلغاء بيعة غلط (البضاعة بترجع للمخزون).",
    input_schema: obj({ sale_id: I("") }, ["sale_id"]),
    run: ({ shop }, i) => { const s = cancelSale(shop.id, i.sale_id); return { cancelled: s.id, total: s.total }; },
  },
  {
    name: "record_expense",
    roles: ["owner"],
    description: "تسجيل مصروف (أجار، كهربا، مواصلات...).",
    input_schema: obj({ amount: N(""), category: S(""), note: S("") }, ["amount"]),
    run: ({ shop }, i) => ({ expense: addExpense(shop.id, i) }),
  },

  // ===== التقارير =====
  {
    name: "daily_report",
    roles: ["owner"],
    description: "تقرير يوم: المبيعات، الربح، المصاريف، رأس المال بالبضاعة، الديون، النواقص. date اختياري YYYY-MM-DD (الافتراضي اليوم).",
    input_schema: obj({ date: S("YYYY-MM-DD") }),
    run: ({ shop }, i) => ({ report_text: formatDailyReport(shop.id, i.date), data: dailySummary(shop.id, i.date) }),
  },
  {
    name: "sales_list",
    roles: ["owner"],
    description: "قائمة بيعات يوم معيّن بالتفصيل.",
    input_schema: obj({ date: S("YYYY-MM-DD، الافتراضي اليوم") }),
    run: ({ shop }, i) => {
      const d = i.date || localDate(shop.timezone);
      return { date: d, sales: salesOn(shop.id, d).map((s) => ({
        id: s.id, total: s.total, profit: s.profit, paid: s.paid, customer: s.customer_name,
        items: s.items.map((x) => `${x.quantity}× ${x.name} @ ${x.unit_price}`),
      })) };
    },
  },

  // ===== التجار =====
  {
    name: "list_suppliers",
    roles: ["owner"],
    description: "كل التجار مع أيام زيارتهم والدين إلهم.",
    input_schema: obj({}),
    run: ({ shop }) => ({ suppliers: listSuppliers(shop.id) }),
  },
  {
    name: "add_supplier",
    roles: ["owner"],
    description: "إضافة تاجر. visit_days مثال: \"sun,wed\".",
    input_schema: obj({ name: S(""), phone: S("رقم واتساب التاجر بالصيغة الدولية"), visit_days: S(""), notes: S("") }, ["name"]),
    run: ({ shop }, i) => ({ supplier: addSupplier(shop.id, i) }),
  },
  {
    name: "update_supplier",
    roles: ["owner"],
    description: "تعديل تاجر (الاسم، الرقم، أيام الزيارة، active=0 لإيقافه).",
    input_schema: obj({ supplier_id: I(""), name: S(""), phone: S(""), visit_days: S(""), notes: S(""), active: I("") }, ["supplier_id"]),
    run: ({ shop }, { supplier_id, ...p }) => ({ supplier: updateSupplier(shop.id, supplier_id, p) }),
  },
  {
    name: "supplier_account",
    roles: ["owner"],
    description: "كشف حساب تاجر: الدين، آخر الحركات، الطلبيات والأسئلة المفتوحة، وملخص شو ناقص من بضاعته.",
    input_schema: obj({ supplier_id: I("") }, ["supplier_id"]),
    run: ({ shop }, i) => {
      const s = getSupplier(shop.id, i.supplier_id);
      if (!s) throw new Error(`ما في تاجر رقم ${i.supplier_id}`);
      return {
        supplier: s, debt: supplierDebt(shop.id, s.id), statement: supplierStatement(shop.id, s.id, 15),
        open_orders: openOrdersForSupplier(shop.id, s.id), open_questions: openInquiriesForSupplier(shop.id, s.id),
        visit_brief: supplierVisitBrief(shop.id, s),
      };
    },
  },
  {
    name: "record_purchase",
    roles: ["owner"],
    description: "بضاعة وصلت من تاجر للمخزون: بتزيد الكمية، بتحدّث التكلفة، وبتسجل الدين. paid = المدفوع هلق.",
    input_schema: obj({
      supplier_id: I(""),
      items: { type: "array", items: obj({ product_id: I(""), name: S("لمنتج جديد"), quantity: I(""), unit_cost: N(""), sell_price: N("سعر البيع إذا صاحب المحل حدده"), min_quantity: I("") }) },
      paid: N(""), note: S(""),
    }, ["supplier_id", "items"]),
    run: ({ shop }, i) => recordPurchase(shop.id, i),
  },
  {
    name: "pay_supplier",
    roles: ["owner"],
    description: "تسجيل دفعة لتاجر (بتنقص الدين).",
    input_schema: obj({ supplier_id: I(""), amount: N(""), note: S("") }, ["supplier_id", "amount"]),
    run: ({ shop }, i) => recordSupplierPayment(shop.id, i.supplier_id, i.amount, i.note, i.discount),
  },
  {
    name: "ask_suppliers_price",
    roles: ["owner"],
    description: "يبعت رسالة واتساب للتجار يسألهم عن سعر وتوفر قطعة. ردودهم بتوصل لصاحب المحل تلقائياً. supplier_ids فاضي = كل التجار اللي إلهم رقم.",
    input_schema: obj({ part_name: S("اسم القطعة بالتفصيل (الموديل)"), supplier_ids: { type: "array", items: { type: "integer" } }, repair_id: I("إذا القطعة لتصليح") }, ["part_name"]),
    run: async ({ shop }, i) => {
      const targets = (i.supplier_ids?.length ? i.supplier_ids.map((id) => getSupplier(shop.id, id)).filter(Boolean)
        : listSuppliers(shop.id)).filter((s) => s.active && s.phone);
      if (!targets.length) throw new Error("ما في تجار إلهم أرقام. ضيف رقم التاجر أول.");
      const asked = [];
      for (const s of targets) {
        const q = createInquiry(shop.id, { supplier_id: s.id, part_name: i.part_name, repair_id: i.repair_id });
        const res = await messageSupplier(shop, s,
          `مرحبا ${s.name}، معك مساعد ${shop.name} 🤖\nبدنا نسأل: في عندك "${i.part_name}"؟ قديش سعرها ووقتيش بتوصل؟ (سؤال #${q.id})`);
        asked.push({ supplier: s.name, inquiry_id: q.id, ...res });
      }
      if (i.repair_id) updateRepair(shop.id, i.repair_id, { status: "waiting_quotes", part_name: i.part_name });
      return { asked };
    },
  },
  {
    name: "price_inquiries",
    roles: ["owner"],
    description: "أسئلة الأسعار عند التجار: المفتوحة، أو كل أسئلة تصليح معيّن مع الأجوبة.",
    input_schema: obj({ repair_id: I("") }),
    run: ({ shop }, i) => ({ inquiries: i.repair_id ? inquiriesForRepair(shop.id, i.repair_id) : openInquiries(shop.id) }),
  },
  {
    name: "order_from_supplier",
    roles: ["owner"],
    description: "طلب بضاعة/قطعة من تاجر مع موعد وصول متوقع. بيبعت رسالة للتاجر (send_to_supplier=false إذا اتفقتوا بالتلفون). إذا لتصليح: حالة التصليح بتصير part_ordered والزبون بيوصله خبر.",
    input_schema: obj({
      supplier_id: I(""), item_name: S(""), quantity: I(""), unit_cost: N("السعر المتفق عليه"),
      eta: S("موعد الوصول المتوقع"), repair_id: I(""), product_id: I(""), inquiry_id: I("إذا مبني على جواب سؤال سعر"),
      send_to_supplier: B("الافتراضي true"), notify_customer: B("الافتراضي true"),
    }, ["supplier_id", "item_name"]),
    run: async ({ shop }, i) => {
      const s = getSupplier(shop.id, i.supplier_id);
      if (!s) throw new Error(`ما في تاجر رقم ${i.supplier_id}`);
      const o = createSupplierOrder(shop.id, i);
      if (i.inquiry_id) run_chooseInquiry(shop.id, i.inquiry_id);
      let msg = null;
      if (i.send_to_supplier !== false) {
        msg = await messageSupplier(shop, s,
          `مرحبا ${s.name}، ${shop.name} بدهم يطلبوا: ${o.quantity}× ${o.item_name}${o.unit_cost != null ? ` بسعر ${money(o.unit_cost, shop.currency)}` : ""}${o.eta ? `، متوقع توصل ${o.eta}` : ""}. أكّدلنا لو سمحت (طلبية #${o.id})`);
      }
      let customer = null;
      if (i.repair_id) {
        const r = updateRepair(shop.id, i.repair_id, {
          status: "part_ordered", supplier_id: s.id, eta: i.eta ?? undefined,
          part_cost: i.unit_cost ?? undefined, part_name: i.item_name,
        });
        if (i.notify_customer !== false) customer = await notifyRepairCustomer(shop, r, "part_ordered");
      }
      return { order: o, supplier_message: msg, customer_notified: !!customer };
    },
  },
  {
    name: "open_supplier_orders",
    roles: ["owner"],
    description: "الطلبيات من التجار اللي لسا ما وصلت.",
    input_schema: obj({}),
    run: ({ shop }) => ({ orders: openOrders(shop.id) }),
  },
  {
    name: "mark_order_arrived",
    roles: ["owner"],
    description: "طلبية وصلت. إذا لتصليح: بيسجل الدين على التاجر وبيبعت للزبون إنه القطعة وصلت. إذا للمخزون: بيزيد الكمية وبيسجل الدين.",
    input_schema: obj({ order_id: I(""), unit_cost: N("إذا تغيّر السعر"), paid: N("المدفوع للتاجر هلق"), notify_customer: B("الافتراضي true") }, ["order_id"]),
    run: async ({ shop }, i) => {
      const o = getSupplierOrder(shop.id, i.order_id);
      if (!o) throw new Error(`ما في طلبية رقم ${i.order_id}`);
      if (o.status === "arrived") throw new Error("الطلبية مسجّلة واصلة من قبل");
      const cost = i.unit_cost ?? o.unit_cost;
      const out = { order_id: o.id };
      if (o.repair_id) {
        if (cost > 0) out.debt = recordSupplierCharge(shop.id, o.supplier_id, cost * o.quantity, `قطعة تصليح #${o.repair_id}: ${o.item_name}`);
        if (Number(i.paid) > 0) out.payment = recordSupplierPayment(shop.id, o.supplier_id, i.paid, "دفعة مع القطعة");
        const r = updateRepair(shop.id, o.repair_id, { status: "part_arrived", part_cost: cost ?? undefined });
        if (i.notify_customer !== false) out.customer_message = await notifyRepairCustomer(shop, r, "part_arrived");
      } else {
        if (cost == null) throw new Error("لازم سعر التكلفة (unit_cost) مشان نسجّل البضاعة");
        out.purchase = recordPurchase(shop.id, {
          supplier_id: o.supplier_id, paid: i.paid || 0,
          items: [{ product_id: o.product_id || undefined, name: o.item_name, quantity: o.quantity, unit_cost: cost }],
        });
      }
      updateSupplierOrder(shop.id, o.id, { status: "arrived", unit_cost: cost ?? undefined });
      return out;
    },
  },

  // ===== التصليح =====
  {
    name: "create_repair",
    roles: ["owner"],
    description: "فتح طلب تصليح لزبون (الاسم، الرقم، الجهاز، المشكلة). بيبعت للزبون رسالة إنه جهازه عنا قيد التصليح (notify_customer=false لإلغائها).",
    input_schema: obj({
      customer_phone: S("رقم الزبون بالصيغة الدولية مثال 970599123456"), customer_name: S(""), device: S(""), issue: S(""),
      model: S("الموديل"), imei: S(""), deposit: N("دفعة مقدمة عند الاستلام"),
      part_name: S(""), notes: S(""), notify_customer: B("الافتراضي true"),
    }, ["customer_phone", "device", "issue"]),
    run: async ({ shop }, i) => {
      const r = createRepair(shop.id, { ...i, status: i.intake ? "received" : "checking" });
      if (i.customer_name) setContactName(shop.id, i.customer_phone, i.customer_name);
      const sent = i.notify_customer !== false ? await notifyRepairCustomer(shop, r, "received") : null;
      return { repair: repairView(r), customer_notified: !!sent };
    },
  },
  {
    name: "list_repairs",
    roles: ["owner"],
    description: "التصليحات: open=true للمفتوحة، أو حسب الحالة أو رقم الزبون.",
    input_schema: obj({ open: B(""), status: { type: "string", enum: Object.keys(REPAIR_STATUS) }, phone: S("") }),
    run: ({ shop }, i) => ({ repairs: listRepairs(shop.id, i).map((r) => repairView(r)) }),
  },
  {
    name: "update_repair",
    roles: ["owner"],
    description: "تحديث تصليح (الحالة، القطعة، التكلفة، الموعد، ملاحظات). لما الحالة تتغير لـ in_repair/part_ordered/part_arrived/ready/cancelled الزبون بيوصله خبر تلقائياً. للتسعير استعمل quote_customer، وللتسليم deliver_repair.",
    input_schema: obj({
      repair_id: I(""), status: { type: "string", enum: Object.keys(REPAIR_STATUS) }, part_name: S(""), part_cost: N(""),
      eta: S(""), notes: S(""), device: S(""), issue: S(""), customer_name: S(""),
      notify_customer: B("الافتراضي true"), message_note: S("سطر إضافي للزبون"),
    }, ["repair_id"]),
    run: async ({ shop }, { repair_id, notify_customer, message_note, ...patch }) => {
      const before = requireRepair(shop.id, repair_id);
      if (patch.expected_status && patch.expected_status !== before.status) throw new Error("تغيرت الحالة، راجع الطلب");
      if (patch.status === "quoted" || patch.status === "delivered") {
        throw new Error(patch.status === "quoted" ? "للتسعير استعمل quote_customer" : "للتسليم استعمل deliver_repair");
      }
      const r = updateRepair(shop.id, repair_id, patch);
      let sent = null;
      if (patch.status && patch.status !== before.status && notify_customer !== false && AUTO_NOTIFY_STATUSES.includes(patch.status)) {
        sent = await notifyRepairCustomer(shop, r, patch.status, message_note);
      }
      return { repair: repairView(r), customer_notified: !!sent };
    },
  },
  {
    name: "quote_customer",
    roles: ["owner"],
    description: "يبعت للزبون سعر التصليح ويسأله إذا موافق. السعر لازم يكون من صاحب المحل (مش من عندك). inquiry_id = جواب التاجر اللي اخترناه (بيسجل التاجر وتكلفة القطعة).",
    input_schema: obj({ repair_id: I(""), price: N("السعر النهائي للزبون"), part_cost: N(""), inquiry_id: I(""), eta: S("") }, ["repair_id", "price"]),
    run: async ({ shop }, i) => {
      requireRepair(shop.id, i.repair_id);
      if (!(i.price > 0)) throw new Error("السعر لازم يكون أكبر من صفر");
      const patch = { price: i.price, status: "quoted", eta: i.eta ?? undefined, part_cost: i.part_cost ?? undefined };
      if (i.inquiry_id) {
        const q = run_chooseInquiry(shop.id, i.inquiry_id);
        patch.supplier_id = q.supplier_id;
        if (patch.part_cost === undefined && q.price != null) patch.part_cost = q.price;
        if (!patch.eta && q.eta) patch.eta = q.eta;
      }
      const r = updateRepair(shop.id, i.repair_id, patch);
      await notifyRepairCustomer(shop, r, "quoted");
      return { repair: repairView(r), customer_notified: true };
    },
  },
  {
    name: "deliver_repair",
    roles: ["owner"],
    description: "تسليم التصليح للزبون: بيسجل بيعة (السعر - تكلفة القطعة = الربح) وبيسكّر الطلب.",
    input_schema: obj({ repair_id: I(""), price: N("إذا السعر النهائي غير المسجل"), paid: N("المدفوع هلق عند التسليم (بدون الدفعة المقدمة). فاضي = دفع الباقي كامل"), payment_method: S("") }, ["repair_id"]),
    run: async (ctx, i) => {
      const { shop } = ctx;
      const r = requireRepair(shop.id, i.repair_id);
      if (r.status === "delivered") throw new Error("تم التسليم بالفعل");
      const price = i.price ?? r.price;
      if (!(price > 0)) throw new Error("ما في سعر للتصليح. اسأل صاحب المحل قديش.");
      const sale = recordSale(shop.id, {
        items: [{ name: `تصليح ${r.device}${r.part_name ? ` (${r.part_name})` : ""}`, quantity: 1, unit_price: price, unit_cost: r.part_cost || 0 }],
        customer_name: r.customer_name, customer_phone: r.customer_phone, repair_id: r.id,
        paid: i.paid != null ? Number(i.paid) + Number(r.deposit || 0) : undefined,
        payment_method: i.payment_method, source: "repair", note: `تصليح #${r.id}`,
      });
      const done = updateRepair(shop.id, r.id, { status: "delivered", price });
      await afterSale(shop, sale, { actorPhone: ctx.phone, actorName: ctx.contact?.name });
      await notifyRepairCustomer(shop, done, "delivered");
      return { sale_id: sale.id, total: sale.total, profit: sale.profit, repair: repairView(done) };
    },
  },

  // ===== طلبات الزباين =====
  {
    name: "customer_orders",
    roles: ["owner"],
    description: "طلبات الزباين (حجز/توصيل). status: pending|confirmed|completed|cancelled.",
    input_schema: obj({ status: S("") }),
    run: ({ shop }, i) => ({ orders: listCustomerOrders(shop.id, { status: i.status || undefined }) }),
  },
  {
    name: "update_customer_order",
    roles: ["owner"],
    description: "تأكيد/إلغاء/إكمال طلب زبون. complete بيسجل بيعة وبينقص المخزون. الزبون بيوصله خبر.",
    input_schema: obj({ order_id: I(""), action: { type: "string", enum: ["confirm", "cancel", "complete"] }, paid: N(""), payment_method: S("") }, ["order_id", "action"]),
    run: async (ctx, i) => {
      const { shop } = ctx;
      let order, sale = null;
      if (i.action === "complete") {
        ({ order, sale } = completeCustomerOrder(shop.id, i.order_id, i));
        await afterSale(shop, sale, { actorPhone: ctx.phone });
      } else {
        order = setCustomerOrderStatus(shop.id, i.order_id, i.action === "confirm" ? "confirmed" : "cancelled");
      }
      const texts = {
        confirm: `تم تأكيد طلبك #${order.id} من ${shop.name} ✅ ${order.fulfillment === "delivery" ? "رح نحكيك قبل التوصيل" : "بتقدر تمر تستلمه"}`,
        cancel: `للأسف طلبك #${order.id} انلغى. إذا بتحب نساعدك بإشي ثاني احكينا 🙏`,
        complete: `شكراً إلك! طلبك #${order.id} اكتمل 🙏`,
      };
      await sendText(shop, order.customer_phone, texts[i.action], { role: "customer" });
      return { order, sale_id: sale?.id, profit: sale?.profit };
    },
  },
  {
    name: "send_message",
    roles: ["owner"],
    description: "يبعت رسالة واتساب لزبون أو تاجر بطلب من صاحب المحل.",
    input_schema: obj({ phone: S(""), text: S("") }, ["phone", "text"]),
    run: async ({ shop }, i) => {
      const r = await sendText(shop, i.phone, i.text, { role: "customer" });
      return { status: r?.status, error: r?.error || undefined };
    },
  },

  // ===== ديون الزباين والخدمات =====
  {
    name: "customer_debts",
    roles: ["owner"],
    description: "ديون الزباين على المحل: كل اللي عليهم دين، أو ملف زبون معيّن (phone) فيه ديونه ومشترياته وتصليحاته.",
    input_schema: obj({ phone: S(""), q: S("بحث بالاسم") }),
    run: ({ shop }, i) => i.phone ? customerProfile(shop.id, i.phone) : { customers: listCustomers(shop.id, { q: i.q || "", withDebtOnly: true }) },
  },
  {
    name: "add_customer_debt",
    roles: ["owner"],
    description: "تسجيل دين يدوي على زبون (البيعات والتصليحات اللي ما انتدفعت كامل بتسجل دين لحالها).",
    input_schema: obj({ customer_name: S(""), customer_phone: S(""), amount: N(""), note: S(""), due_date: S("YYYY-MM-DD") }, ["amount"]),
    run: ({ shop }, i) => ({ debt: addDebt(shop.id, i) }),
  },
  {
    name: "customer_payment",
    roles: ["owner"],
    description: "زبون دفع من دينه: على دين معيّن (debt_id) أو على أقدم ديونه (customer_phone).",
    input_schema: obj({ customer_phone: S(""), debt_id: I(""), amount: N("") }, ["amount"]),
    run: ({ shop }, i) => payDebt(shop.id, i),
  },
  {
    name: "record_service",
    roles: ["owner"],
    description: `تسجيل خدمة: ${Object.entries(SERVICE_CATEGORIES).map(([k, v]) => `${k}=${v}`).join("، ")}. الربح = المبلغ - تكلفة المزوّد (أو profit مباشرة).`,
    input_schema: obj({
      category: { type: "string", enum: Object.keys(SERVICE_CATEGORIES) }, provider: S("جوال، أوريدو، شركة الكهربا..."),
      amount: N("المبلغ من الزبون"), provider_cost: N(""), profit: N(""), customer_name: S(""), reference: S("رقم الاشتراك/التلفون"), note: S(""),
    }, ["category", "amount"]),
    run: ({ shop }, i) => ({ service: addService(shop.id, i) }),
  },
  {
    name: "cash_drawer",
    roles: ["owner"],
    description: "درج الكاش: الوردية المفتوحة وقديش المفروض يكون بالدرج (بيعات كاش، دفعات زباين، خدمات، دفعات تجار، مصاريف). ولتسجيل سحب أو إيداع يدوي: action=out أو in مع amount و reason.",
    input_schema: obj({ action: { type: "string", enum: ["status", "in", "out"] }, amount: N(""), reason: S("") }, []),
    run: ({ shop }, i) => {
      if (i.action === "in" || i.action === "out") cashMovement(shop.id, { kind: i.action, amount: i.amount, reason: i.reason });
      const cur = currentShift(shop.id);
      return cur ? shiftSummary(shop.id, cur) : { open: false, note: "الدرج مسكّر — بينفتح من شاشة درج الكاش" };
    },
  },

  // ===== أدوات الزبون =====
  {
    name: "my_repairs",
    roles: ["customer"],
    description: "تصليحات الزبون اللي بيحكي (حالتها، السعر إذا انبعت، الموعد).",
    input_schema: obj({}),
    run: ({ shop, phone }) => ({ repairs: listRepairs(shop.id, { phone }).slice(0, 5).map((r) => repairView(r, { forCustomer: true })) }),
  },
  {
    name: "book_repair",
    roles: ["customer"],
    description: "حجز تصليح للزبون. بيوصل لصاحب المحل. السعر ما بينحكى إلا بعد ما صاحب المحل يفحص/يسعّر.",
    input_schema: obj({ device: S("نوع الجهاز والموديل"), issue: S("المشكلة"), customer_name: S("") }, ["device", "issue"]),
    run: async ({ shop, phone, contact }, i) => {
      const name = i.customer_name || contact?.name || null;
      if (i.customer_name) setContactName(shop.id, phone, i.customer_name);
      const r = createRepair(shop.id, { customer_phone: phone, customer_name: name, device: i.device, issue: i.issue });
      await notifyOwner(shop, `🔧 حجز تصليح جديد #${r.id} من واتساب\n👤 ${name || ""} ${phone}\n📱 ${r.device}\n❗ ${r.issue}`);
      emitEvent(shop, "repair.booked", r);
      return { repair_id: r.id, status_label: r.status_label, next: "صاحب المحل رح يتواصل معه بالسعر بعد الفحص" };
    },
  },
  {
    name: "respond_to_quote",
    roles: ["customer"],
    description: "الزبون وافق أو رفض سعر التصليح اللي انبعتله.",
    input_schema: obj({ repair_id: I(""), accept: B("") }, ["repair_id", "accept"]),
    run: async ({ shop, phone }, i) => {
      const r = getRepair(shop.id, i.repair_id);
      if (!r || r.customer_phone !== normPhone(phone)) throw new Error("ما لقينا هاد الطلب على رقمك");
      if (r.status !== "quoted") throw new Error(`الطلب حالته "${r.status_label}"، مش بانتظار موافقة`);
      const u = updateRepair(shop.id, r.id, { status: i.accept ? "approved" : "rejected" });
      await notifyOwner(shop, `${i.accept ? "✅ الزبون وافق" : "❌ الزبون رفض"} على سعر التصليح #${r.id} (${r.device} — ${money(r.price, shop.currency)})\n👤 ${r.customer_name || ""} ${r.customer_phone}`);
      return { repair: repairView(u, { forCustomer: true }) };
    },
  },
  {
    name: "place_order",
    roles: ["customer"],
    description: "حجز/طلب منتجات موجودة بالمخزون (بسعرها المسجل). صاحب المحل لازم يأكد.",
    input_schema: obj({
      items: { type: "array", items: obj({ product_id: I(""), quantity: I("") }, ["product_id"]) },
      fulfillment: { type: "string", enum: ["pickup", "delivery"] }, address: S(""), customer_name: S(""), note: S(""),
    }, ["items"]),
    run: async ({ shop, phone, contact }, i) => {
      const o = createCustomerOrder(shop.id, { ...i, customer_phone: phone, customer_name: i.customer_name || contact?.name });
      await notifyOwner(shop, `🛒 طلب جديد #${o.id} من ${o.customer_name || ""} ${o.customer_phone}\n${o.items.map((x) => `• ${x.quantity}× ${x.name}`).join("\n")}\n💰 ${money(o.total, shop.currency)} — ${o.fulfillment === "delivery" ? `توصيل: ${o.address || "?"}` : "استلام من المحل"}`);
      emitEvent(shop, "order.created", o);
      return { order_id: o.id, total: o.total, status: o.status_label };
    },
  },
  {
    name: "my_orders",
    roles: ["customer"],
    description: "طلبات الزبون وحالتها.",
    input_schema: obj({}),
    run: ({ shop, phone }) => ({ orders: listCustomerOrders(shop.id, { phone, limit: 5 }) }),
  },
  {
    name: "ask_owner",
    roles: ["customer", "supplier"],
    description: "يحوّل سؤال/طلب لصاحب المحل (مثلاً سعر مش موجود، طلب خاص، شكوى). صاحب المحل بيرد لاحقاً.",
    input_schema: obj({ message: S("ملخص واضح للسؤال") }, ["message"]),
    run: async ({ shop, phone, contact, role }, i) => {
      await notifyOwner(shop, `📩 ${role === "supplier" ? "التاجر" : "الزبون"} ${contact?.name || ""} (${phone}) بيسأل:\n${i.message}\n\n(احكيلي الجواب وأنا ببعتله، أو ردّ عليه مباشرة)`);
      return { forwarded: true };
    },
  },
  {
    name: "save_my_name",
    roles: ["customer"],
    description: "حفظ اسم الزبون إذا عرّف عن حاله.",
    input_schema: obj({ name: S("") }, ["name"]),
    run: ({ shop, phone }, i) => { setContactName(shop.id, phone, i.name); return { saved: true }; },
  },

  // ===== أدوات التاجر =====
  {
    name: "supplier_open_requests",
    roles: ["supplier"],
    description: "أسئلة الأسعار والطلبيات المفتوحة عند هاد التاجر.",
    input_schema: obj({}),
    run: ({ shop, supplier }) => ({
      questions: openInquiriesForSupplier(shop.id, supplier.id).map((q) => ({ inquiry_id: q.id, part_name: q.part_name })),
      orders: openOrdersForSupplier(shop.id, supplier.id).map((o) => ({ order_id: o.id, item: o.item_name, quantity: o.quantity, status: o.status, eta: o.eta })),
    }),
  },
  {
    name: "answer_price_question",
    roles: ["supplier"],
    description: "تسجيل جواب التاجر على سؤال سعر: متوفرة؟ السعر؟ وقتيش بتوصل؟ الجواب بينبعت لصاحب المحل.",
    input_schema: obj({ inquiry_id: I(""), available: B(""), price: N("سعر التاجر"), eta: S(""), note: S("") }, ["inquiry_id", "available"]),
    run: async ({ shop, supplier }, i) => {
      const q0 = getInquiry(shop.id, i.inquiry_id);
      if (!q0 || q0.supplier_id !== supplier.id) throw new Error("هاد السؤال مش إلك");
      const q = answerInquiry(shop.id, i.inquiry_id, i);
      const line = i.available === false ? "❌ مش متوفرة" : `✅ متوفرة${i.price != null ? ` بـ ${money(i.price, shop.currency)}` : ""}${i.eta ? `، بتوصل ${i.eta}` : ""}`;
      let extra = "";
      if (q.repair_id) {
        const r = getRepair(shop.id, q.repair_id);
        if (r && (r.status === "waiting_quotes" || r.status === "checking" || r.status === "received")) {
          updateRepair(shop.id, r.id, { status: "waiting_owner_price" });
        }
        extra = `\n🔧 للتصليح #${q.repair_id}${r ? ` (${r.device})` : ""} — قلّي قديش بدك تسعّر للزبون وأنا ببعتله.`;
      }
      await notifyOwner(shop, `💬 رد التاجر ${supplier.name} على "${q.part_name}" (سؤال #${q.id}):\n${line}${i.note ? `\n📝 ${i.note}` : ""}${extra}`);
      return { recorded: true };
    },
  },
  {
    name: "update_my_order",
    roles: ["supplier"],
    description: "التاجر بيأكد طلبية أو بيحدد موعد وصولها. الخبر بيوصل لصاحب المحل.",
    input_schema: obj({ order_id: I(""), confirmed: B(""), eta: S(""), note: S("") }, ["order_id"]),
    run: async ({ shop, supplier }, i) => {
      const o = getSupplierOrder(shop.id, i.order_id);
      if (!o || o.supplier_id !== supplier.id) throw new Error("هاي الطلبية مش إلك");
      const u = updateSupplierOrder(shop.id, o.id, { status: i.confirmed === false ? "cancelled" : "confirmed", eta: i.eta ?? undefined });
      await notifyOwner(shop, `🚚 التاجر ${supplier.name} ${i.confirmed === false ? "اعتذر عن" : "أكّد"} الطلبية #${o.id} (${o.quantity}× ${o.item_name})${u.eta ? ` — الوصول: ${u.eta}` : ""}${i.note ? `\n📝 ${i.note}` : ""}`);
      return { order: { id: u.id, status: u.status, eta: u.eta } };
    },
  },
];

function run_chooseInquiry(shopId, inquiryId) {
  const q = getInquiry(shopId, inquiryId);
  if (!q) throw new Error(`ما في سؤال سعر رقم ${inquiryId}`);
  answerInquiryStatus(shopId, inquiryId, "chosen");
  return q;
}

function answerInquiryStatus(shopId, id, status) {
  dbRun("UPDATE part_inquiries SET status = ?, updated_at = datetime('now') WHERE shop_id = ? AND id = ?", status, shopId, id);
}

// ---------- للـ API ----------

/** تعريفات الأدوات لدور معيّن (بترتيب ثابت مشان الكاش) */
export function toolsFor(role) {
  return TOOLS.filter((t) => t.roles.includes(role))
    .map(({ name, description, input_schema }) => ({ name, description, input_schema }));
}

/** تنفيذ أداة مباشرة (للـ API تبع الواجهة): بيرمي الخطأ بدل ما يرجعه نص */
export async function runAction(ctx, name, input) {
  const t = TOOLS.find((x) => x.name === name);
  if (!t || !t.roles.includes(ctx.role)) throw new Error(`الأداة ${name} مش مسموحة`);
  return t.run(ctx, input || {});
}

/** تنفيذ أداة. بيرجع نص JSON أو خطأ. الدور بيتشيّك هون كمان (مش بس بقائمة الأدوات). */
export async function executeTool(ctx, name, input) {
  const t = TOOLS.find((x) => x.name === name);
  if (!t || !t.roles.includes(ctx.role)) return { error: true, content: `الأداة ${name} مش مسموحة` };
  try {
    const result = await t.run(ctx, input || {});
    return { error: false, content: JSON.stringify(result ?? { ok: true }) };
  } catch (e) {
    return { error: true, content: `خطأ: ${e.message}` };
  }
}

