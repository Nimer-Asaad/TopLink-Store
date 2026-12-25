// قراءة تقارير كل موقع من جوّا صفحته المفتوحة، بحساب صاحب المحل. طلبات قراءة بس: ما في شحن ولا دفع ولا إلغاء.
// كل قارئ بيرجّع { balance, ops: [{ref, at, name, amount, cost, profit, phone, status, balance_after}] }.
// at بتوقيت المحل "YYYY-MM-DD HH:MM"، وstatus: done | pending | cancelled | failed.
globalThis.toplinkReaders ??= (() => {
  class SignedOut extends Error {}
  const cents = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const number = (text) => {
    const n = Number(String(text ?? "").replace(/[^\d.-]/g, ""));
    if (!/\d/.test(String(text ?? "")) || !Number.isFinite(n)) throw new Error("رقم مش مفهوم بالتقرير");
    return n;
  };
  const plain = (html) => html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  const days = (from, to) => {
    const list = [];
    for (let d = new Date(from + "T12:00:00Z"); d.toISOString().slice(0, 10) <= to; d = new Date(+d + 86_400_000)) list.push(d.toISOString().slice(0, 10));
    return list;
  };
  async function ask(path, body) {
    const res = await fetch(location.origin + path, {
      credentials: "same-origin", signal: AbortSignal.timeout(180_000),
      ...(body && { method: "POST", body: new URLSearchParams(body), headers: { "X-Requested-With": "XMLHttpRequest" } }),
    });
    if (res.status === 401 || (res.redirected && /login|\/resellers\/?$/.test(new URL(res.url).pathname))) throw new SignedOut();
    if (!res.ok) throw new Error(`الموقع رد بخطأ ${res.status}`);
    return res.text();
  }
  /** صفحة بدل البيانات = طلعنا من الحساب */
  const json = (text) => {
    try { return JSON.parse(text); } catch { /* تحت */ }
    if (/type=["']password["']/i.test(text)) throw new SignedOut();
    throw new Error(/permission/i.test(text) ? "الموقع ما سمح بقراءة التقرير" : "الموقع رد بإشي مش مفهوم");
  };

  const STATUS = { 2: "done", 1: "pending", 3: "cancelled" };
  /** 2026-12-1 | 05:04 PM */
  const telelinkTime = (date) => {
    const t = /^(\d{4})-(\d{1,2})-(\d{1,2}) \| (\d{1,2}):(\d\d) ([AP])M$/.exec(date);
    if (!t) throw new Error("تاريخ مش مفهوم بالتقرير");
    const two = (n) => String(n).padStart(2, "0");
    return `${t[1]}-${two(t[2])}-${two(t[3])} ${two((Number(t[4]) % 12) + (t[6] === "P" ? 12 : 0))}:${t[5]}`;
  };
  const telelinkSums = (r) => ({
    amount: number(r.price), cost: number(r.cost_price), profit: cents(number(r.price) - number(r.cost_price)),
    status: STATUS[r.code] ?? "failed", balance_after: r.balance == null ? null : number(r.balance),
  });

  async function telelink(from, to) {
    const home = await ask("/home/");
    const balance = /id="userBalance"[^>]*>\s*([\d.,-]+)/.exec(home)?.[1];
    if (!balance) throw new SignedOut();
    const rows = json(await ask(`/Ajax.php?action=Reports&service=&type=&from=${from}&to=${to}`));
    if (!Array.isArray(rows)) throw new Error("الموقع رد بإشي مش مفهوم");
    return {
      balance: number(balance),
      ops: rows.map((r) => ({ ref: String(r.order_id), at: telelinkTime(r.date), name: plain(String(r.Service_Name || r.Service_type)), phone: plain(String(r.profits ?? "")), ...telelinkSums(r) })),
    };
  }

  /** فواتير أوريدو تقرير لحاله عندهم، وبيرد من صفحته بس. رقم الفاتورة الثابت مخفي قبل رقم السطر: <span class="none">160389</span>000002 */
  async function telelinkBills(from, to) {
    const rows = json(await ask(`/Ajax.php?action=ReportsBills&type=&from=${from}&to=${to}`));
    if (!Array.isArray(rows)) throw new Error("الموقع رد بإشي مش مفهوم");
    return rows.map((r) => {
      const id = /class="none">\s*(\d+)\s*</.exec(r.id)?.[1];
      if (!id) throw new Error("رقم الفاتورة مش مفهوم بالتقرير");
      return { ref: "bill-" + id, at: telelinkTime(r.date), name: "فاتورة أوريدو", phone: plain(String(r.mobile ?? "")), ...telelinkSums(r) };
    });
  }

  async function platform(from, to) {
    const info = json(await ask("/merchant/getMerchantInfo", { _: "1" }));
    if (info.agentBalance == null) throw new SignedOut();
    const ops = [];
    // موقعهم بطيء وما بيرد على فترة طويلة: يوم يوم، وطلب ورا طلب
    for (const date of days(from, to)) for (const [path, extra, label] of [["topUp", {}, "شحن رصيد"], ["bundle", { jawwalBundleBrand: "" }, "حزمة"]]) {
      const day = date.split("-").reverse().join("/");
      for (let offset = 0, total = 1; offset < total; offset += 100) {
        const page = json(await ask(`/agentView/${path}TransactionFilter`, {
          dateFrom: day + " 00:00", dateTo: day + " 23:59", mobileNumber: "", reference: "", accountCategory: "", processingStatus: "", isReversed: "", ...extra,
          sSearch: "", offset, max: 100, draw: 1, orderColumn: 0, orderDirection: "desc",
        }));
        if (!Array.isArray(page.data)) throw new Error("الموقع رد بإشي مش مفهوم");
        total = page.data.length || offset ? Number(page.recordsTotal) : 0;
        if (offset + page.data.length < Math.min(total, offset + 100)) throw new Error("التقرير وصل ناقص");
        for (const r of page.data) {
          const t = /^(\d\d)\/(\d\d)\/(\d{4}) (\d\d:\d\d)/.exec(r.transDate);
          if (!t) throw new Error("تاريخ مش مفهوم بالتقرير");
          const amount = number(r.totalAmount), profit = number(r.commissionAmount || 0);
          ops.push({
            ref: String(r.reference), at: `${t[3]}-${t[2]}-${t[1]} ${t[4]}`, name: plain(r.bundleName || label), amount, cost: cents(amount - profit), profit,
            phone: String(r.mobileNumber ?? "").replace(/^00970/, "0"), balance_after: null,
            status: r.isReversed === "نعم" ? "cancelled" : { "ناجحة": "done", "قيد التنفيذ": "pending" }[r.processingStatus] ?? "failed",
          });
        }
      }
    }
    return { balance: number(info.agentBalance), ops };
  }

  async function farahnet(from, to) {
    const page = await ask("/resellers/_app/records_list.php");
    const input = /<input[^>]*id="sale_point_id"[^>]*>/.exec(page)?.[0], sale_point_id = /value="([^"]+)"/.exec(input ?? "")?.[1];
    if (!sale_point_id) throw new SignedOut();
    const ops = [];
    for (const record_date of days(from, to)) {
      const html = await ask("/resellers/_app/pagination_fin_records.php", { sale_point_id, record_date, type: "0" });
      if (!html.includes("مبلغ العائد")) throw new Error("الموقع رد بإشي مش مفهوم");
      for (const [, row] of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
        const c = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => plain(m[1]));
        if (c.length < 10) continue; // رأس الجدول أو "لا يوجد سجلات"
        const amount = number(c[4]), profit = number(c[6]);
        ops.push({ ref: c[1], at: c[9].slice(0, 16), name: c[3], amount, cost: cents(amount - profit), profit, phone: c[5], status: "done", balance_after: null });
      }
    }
    // لو طلّعنا بنص القراءة بيرجّع أيام فاضية بدون ما يحكي
    if (!(await ask("/resellers/_app/records_list.php")).includes(sale_point_id)) throw new SignedOut();
    const { sum_2 } = json(await ask("/resellers/_app/fetch_statsics.php", { sale_point_id }));
    return { balance: number(sum_2), ops };
  }

  return { telelink, telelinkBills, platform, farahnet, SignedOut };
})();
