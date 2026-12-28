// An entry read from the chat, to check and change before saving, with the exchange rate line for accounts in another currency.
import { useEffect, useState } from "react";
import { api } from "../api.js";
import { money } from "../format.js";

/** Said when a card bill was just added whose purchases are already in the app. */
export const coveredNote = (card) =>
    `This card bill's purchases are already on ${card}, so it is saved as a transfer and not counted again. You can change that in Insights, Credit cards.`;

/** "HDFC savings (Anil)", with the currency when it is not the home one: "Emirates NBD (Anil, AED)". */
export const accountLabel = (a, home) => `${a.name} (${a.owner}${a.currency && a.currency !== home ? `, ${a.currency}` : ""})`;

/**
 * For an account in another currency: that day's rate, looked up as the account or date changes and editable,
 * with the home-currency amount it comes to. Calls onRate with the rate to send ("" while unknown).
 */
function RateLine({ from, to, date, amount, rate, onRate }) {
    const [state, setState] = useState(""); // "", "busy", or an error message
    useEffect(() => {
        let live = true;
        setState("busy");
        api(`/fx?from=${from}&to=${to}&date=${date}`)
            .then((r) => live && (onRate(String(r.rate)), setState("")))
            .catch((x) => live && (onRate(""), setState(x.message)));
        return () => (live = false);
    }, [from, to, date]); // eslint-disable-line react-hooks/exhaustive-deps
    const value = Number(amount) * Number(rate);
    return (
        <label className="wide rate-line">
            Rate, 1 {from} in {to}
            <input type="number" step="any" min="0" value={rate} onChange={(e) => onRate(e.target.value)} placeholder={state === "busy" ? "Looking up..." : "Enter the rate"} required />
            <small className="dim">
                {state && state !== "busy" ? state : value > 0 ? `Comes to ${money(value)}` : ""}
            </small>
        </label>
    );
}

/** The editable confirm card inside the assistant's reply. Nothing is saved until Save is pressed. */
export default function DraftCard({ draft, data, usable, onSave, onCancel }) {
    const [v, setV] = useState(draft);
    const account = usable.find((a) => a.id === v.accountId);
    const foreign = account?.currency && account.currency !== data.currency ? account.currency : null;
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const set = (key) => (e) => setV({ ...v, [key]: e.target.value });
    const names = data.categories[v.direction];
    const flip = () => {
        const direction = v.direction === "in" ? "out" : "in";
        const list = data.categories[direction];
        setV({ ...v, direction, category: list.includes(v.category) ? v.category : list.includes("Other") ? "Other" : list[0] });
    };
    const save = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
            await onSave(v);
        } catch (x) {
            setError(x.message);
            setBusy(false);
        }
    };
    return (
        <form className="draft" onSubmit={save}>
            <label>
                Amount
                <input type="number" step="0.01" min="0.01" value={v.amount} onChange={set("amount")} required />
            </label>
            <label>
                Category
                <select value={v.category} onChange={set("category")}>
                    {names.map((c) => (
                        <option key={c}>{c}</option>
                    ))}
                </select>
            </label>
            <label>
                Account
                <select value={v.accountId} onChange={set("accountId")}>
                    {usable.map((a) => (
                        <option key={a.id} value={a.id}>
                            {accountLabel(a, data.currency)}
                        </option>
                    ))}
                </select>
            </label>
            <label>
                Date
                <input type="date" value={v.date} onChange={set("date")} required />
            </label>
            {foreign && (
                <RateLine from={foreign} to={data.currency} date={v.date} amount={v.amount} rate={v.rate ?? ""} onRate={(rate) => setV((o) => ({ ...o, rate }))} />
            )}
            <label className="wide">
                Description
                <input value={v.note} onChange={set("note")} maxLength={200} placeholder="Optional, e.g. vegetables from the market" />
            </label>
            <div className="wide draft-actions">
                <button aria-busy={busy} disabled={busy}>Save {v.direction === "in" ? "income" : "expense"}</button>
                <button type="button" className="ghost" onClick={onCancel}>
                    Not now
                </button>
                {data.canIncome && (
                    <button type="button" className="ghost switch" onClick={flip}>
                        Make it {v.direction === "in" ? "an expense" : "income"}
                    </button>
                )}
            </div>
            {error && <p className="error wide">{error}</p>}
        </form>
    );
}
