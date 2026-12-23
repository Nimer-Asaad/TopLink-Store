import { useState } from "react";
import { MessageCircle, ShoppingCart } from "lucide-react";
import { Gallery, ProductTabs, useProductInfo } from "./Gallery";
import { Modal } from "../ui";
import { canBuy, MAX_QTY, money, pick, whatsappLink, type Card, type Item, type Shop } from "./catalog";

/** أكثر من هيك خيارات بتصير قائمة بدل أزرار */
const BUTTONS = 8;

export function Stepper({ qty, onChange }: { qty: number; onChange: (n: number) => void }) {
  return (
    <span className="stepper">
      <button aria-label="أقل" disabled={qty <= 1} onClick={() => onChange(qty - 1)}>−</button>
      <b>{qty}</b>
      <button aria-label="أكثر" disabled={qty >= MAX_QTY} onClick={() => onChange(qty + 1)}>+</button>
    </span>
  );
}

export function ProductDialog({ card, code, shop, onClose, onAdd, tools,extra }: { tools:(i:Item)=>React.ReactNode;extra:React.ReactNode;card: Card; code: string; shop: Shop; onClose: () => void; onAdd: (item: Item, qty: number) => void }) {
  const [chosen, setChosen] = useState(() => card.items.find((i) => i.id === code)?.choice ?? []);
  const [qty, setQty] = useState(1);
  const { item, values } = pick(card, chosen);
  const info = useProductInfo(card.id, card.name);
  const choose = (i: number, value: string) => setChosen(item.choice.map((old, j) => (j === i ? value : old)));
  return (
    <Modal title={card.name} onClose={onClose} wide>
      <div className="details">
        <div><Gallery key={item.id} card={card} item={item} info={info} />{tools(item)}</div>
        <div>
          <span className="muted">{card.subcategory}</span>
          <span className={canBuy(item) ? "cost" : "cost gone"}>
            {item.price !== null && <strong className="price">{money(item.price, shop.currency)}</strong>}
            {!canBuy(item) && <span className="state">غير متوفر</span>}
          </span>
          {card.description && <p className="about">{card.description}</p>}
          {info && <ProductTabs info={info} />}
          {card.options.map((name, i) => values[i].length > BUTTONS ? (
            <label key={name} className="field"><span>{name}</span>
              <select value={item.choice[i]} onChange={(e) => choose(i, e.target.value)}>{values[i].map((v) => <option key={v}>{v}</option>)}</select>
            </label>
          ) : (
            <div key={name} className="field"><span>{name}</span>
              <div className="choices" role="radiogroup" aria-label={name}>
                {values[i].map((v) => <button key={v} role="radio" aria-checked={v === item.choice[i]} onClick={() => choose(i, v)}>{v}</button>)}
              </div>
            </div>
          ))}
          <div className="field"><span>العدد</span><Stepper qty={qty} onChange={setQty} /></div>
          <div className="buy">
            <button className="primary" disabled={!canBuy(item)} onClick={() => onAdd(item, qty)}>{canBuy(item) ? <><ShoppingCart size={19} /> أضف للسلة</> : "غير متوفر"}</button>
            {shop.whatsapp && (
              <a className="ask" target="_blank" rel="noopener noreferrer" href={whatsappLink(shop.whatsapp, card, item, qty)}><MessageCircle size={19} /> اسأل عنه بالواتساب</a>
            )}
          </div>
        </div>
      </div>
      {extra}
    </Modal>
  );
}
