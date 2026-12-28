// One shop order that opens to show its items, each with a category to choose. Used by the import review and by Insights.
import { day, money } from "../format.js";

/** order: {number, date, total, items: [{id, name, quantity, amount, category}]}; set(item, category) saves a choice; undo takes off a payment the person confirmed. */
export default function OrderItems({ order, status, off, names, set, undo }) {
    return (
        <details className="order">
            <summary>
                <span>
                    <b>{day(order.date)}</b>
                    <small>{order.items.length} {order.items.length === 1 ? "item" : "items"}</small>
                    <small className={off ? "bill-status off" : "bill-status"}>{status}</small>
                </span>
                <b>{money(order.total)}</b>
            </summary>
            <ul className="order-list">
                {order.items.map((i) => (
                    <li key={i.id}>
                        <span>
                            {i.name}
                            {i.quantity > 1 && <small>{i.quantity} of these</small>}
                            <select aria-label={`Category of ${i.name}`} value={i.category} onChange={(e) => set(i, e.target.value)}>
                                {names.map((n) => <option key={n}>{n}</option>)}
                            </select>
                        </span>
                        <b>{money(i.amount)}</b>
                    </li>
                ))}
            </ul>
            {undo && <button type="button" className="ghost order-undo" onClick={undo}>This is not its payment</button>}
        </details>
    );
}
