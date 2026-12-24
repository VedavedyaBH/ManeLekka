import { useState } from "react";
import RowMenu from "./RowMenu.jsx";

/**
 * One bank account. Shows name, sharing and holder; "Edit" in the ⋯ menu opens the inputs.
 * Which actions appear depends on what the server says this user may do.
 */
export default function AccountRow({ a, save, remove, home, currencies = [] }) {
    const [editing, setEditing] = useState(false);
    const [msg, setMsg] = useState("");
    if (!editing)
        return (
            <div className="row">
                <span>{a.name}</span>
                <span className="badge">{a.sharing}</span>
                <span className="badge">{a.owner}</span>
                {a.currency && a.currency !== home && <span className="badge" title="Entries convert to the home currency at each day's rate">{a.currency}</span>}
                {a.alertDigits && <span className="badge" title="Bank alerts from Gmail that show this number are added here">Alerts {a.alertDigits}</span>}
                <RowMenu
                    label={`Actions for ${a.name}`}
                    items={[
                        a.usable && ["Edit", () => setEditing(true)],
                        a.canDelete && ["Delete", () => remove(a), true],
                    ]}
                />
            </div>
        );
    return (
        <form
            className="row"
            onSubmit={async (e) => {
                e.preventDefault();
                setMsg("");
                try {
                    await save(a.id, Object.fromEntries(new FormData(e.target)));
                    setEditing(false);
                } catch (x) {
                    setMsg(x.message);
                }
            }}
        >
            <input name="name" aria-label="Account name" defaultValue={a.name} autoFocus />
            <select
                name="sharing"
                aria-label="Sharing"
                defaultValue={a.sharing}
                disabled={!a.canShare}
            >
                {["shared", "summary", "private"].map((v) => (
                    <option key={v}>{v}</option>
                ))}
            </select>
            {/* the server only lets it change while the account has no entries */}
            <select name="currency" aria-label="Currency" defaultValue={a.currency}>
                {currencies.map(([c]) => (
                    <option key={c}>{c}</option>
                ))}
            </select>
            {a.canSetBalance && (
                <input
                    name="alertDigits"
                    aria-label="Number shown in bank alerts"
                    placeholder="Alerts show (last digits)"
                    inputMode="numeric"
                    defaultValue={a.alertDigits ?? ""}
                    title="The account or card number as bank alert emails show it, e.g. 2007 for XX2007. Used for Gmail alerts."
                />
            )}
            <button>Save</button>
            <button type="button" className="ghost" onClick={() => setEditing(false)}>
                Cancel
            </button>
            <span className="error">{msg}</span>
        </form>
    );
}
