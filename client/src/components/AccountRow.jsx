import { useState } from "react";
import RowMenu from "./RowMenu.jsx";

/**
 * One bank account. Shows name, sharing and holder; "Edit" in the ⋯ menu opens the inputs.
 * Which actions appear depends on what the server says this user may do.
 */
export default function AccountRow({ a, save, remove }) {
    const [editing, setEditing] = useState(false);
    const [msg, setMsg] = useState("");
    if (!editing)
        return (
            <div className="row">
                <span>{a.name}</span>
                <span className="badge">{a.sharing}</span>
                <span className="badge">{a.owner}</span>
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
            <button>Save</button>
            <button type="button" className="ghost" onClick={() => setEditing(false)}>
                Cancel
            </button>
            <span className="error">{msg}</span>
        </form>
    );
}
