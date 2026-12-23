import { useState } from "react";
import { MessageCircle, ShoppingCart } from "lucide-react";
import { Picture } from "../Media";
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

export function ProductDialog({ card, shop, onClose, onAdd }: { card: Card; shop: Shop; onClose: () => void; onAdd: (item: Item, qty: number) => void }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [qty, setQty] = useState(1);
  const { item, values } = pick(card, chosen);
  const choose = (i: number, value: string) => setChosen(item.choice.map((old, j) => (j === i ? value : old)));
  return (
    <Modal title={card.name} onClose={onClose} wide>
      <div className="details">
        <Picture name={card.name} url={item.image || card.image} />
        <div>
          <span className="muted">{card.subcategory}</span>
          <strong className="price">{canBuy(item) ? money(item.price, shop.currency) : "غير متوفر حالياً"}</strong>
          {card.description && <p className="about">{card.description}</p>}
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
            <button className="primary" disabled={!canBuy(item)} onClick={() => onAdd(item, qty)}><ShoppingCart size={19} /> أضف للسلة</button>
            {shop.whatsapp && (
              <a className="ask" target="_blank" rel="noopener noreferrer" href={whatsappLink(shop.whatsapp, card, item, qty)}><MessageCircle size={19} /> اسأل عنه بالواتساب</a>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
