import { useState } from "react";

/** One bank account as an editable row. Which parts are enabled depends on what the server says this user may do. */
export default function AccountRow({ a, save, remove }) {
    const [msg, setMsg] = useState("");
    return (
        <form
            onSubmit={async (e) => {
                e.preventDefault();
                setMsg("");
                try {
                    await save(
                        a.id,
                        Object.fromEntries(new FormData(e.target)),
                    );
                    setMsg("Saved");
                } catch (x) {
                    setMsg(x.message);
                }
            }}
        >
            <input
                name="name"
                aria-label="Account name"
                defaultValue={a.name}
                disabled={!a.usable}
            />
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
            <span className="badge">{a.owner}</span>
            {a.usable && <button>Update</button>}
            {a.canDelete && (
                <button
                    type="button"
                    className="ghost"
                    onClick={() => remove(a)}
                >
                    Delete
                </button>
            )}
            <span>{msg}</span>
        </form>
    );
}
