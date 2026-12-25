import { useState } from "react";
import { api } from "../api";
import { ErrorBox, Skeleton, useLoad } from "../ui";

type Account = { id: number; name: string; email: string; active: number; google: number; created_at: string };

export default function StoreAccounts() {
  const { data, error, reload } = useLoad(() => api.get<Account[]>("/store-accounts"));
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const accounts = data?.filter(row => (row.name + " " + row.email).toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <div className="toolbar">
      <h1>حسابات زبائن المتجر</h1>
      <input aria-label="البحث عن حساب" type="search" placeholder="الاسم أو الإيميل" value={query} onChange={e => setQuery(e.target.value)} />
    </div>
    <ErrorBox error={error || message} />
    {!data && !error && <Skeleton />}
    {accounts?.length === 0 && <p>ما في حسابات مطابقة.</p>}
    {!!accounts?.length && <div className="table-wrap"><table>
      <thead><tr>{["الاسم", "الإيميل", "طريقة التسجيل", "تاريخ الإنشاء", "الحالة", "الإجراء"].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{accounts.map(row => <tr key={row.id}>
        <td>{row.name}</td><td><bdi>{row.email}</bdi></td><td>{row.google ? "Google" : "الإيميل"}</td>
        <td><bdi>{row.created_at.slice(0, 10)}</bdi></td><td>{row.active ? "فعّال" : "موقوف"}</td>
        <td><button disabled={busy} onClick={async () => {
          setBusy(true);
          setMessage("");
          try {
            await api.post("/store-accounts/" + row.id, { active: !row.active });
            await reload();
          } catch (e) {
            setMessage((e as Error).message);
          } finally { setBusy(false); }
        }}>{row.active ? "إيقاف" : "تفعيل"}</button></td>
      </tr>)}</tbody>
    </table></div>}
  </>;
}
