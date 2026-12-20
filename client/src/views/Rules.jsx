// Import rules: "when a statement line says X (or is this amount), file it under this category".
// They are tried top to bottom while a statement is reviewed; the first match wins, ahead of the automatic guess.
// The Super Owner adds and deletes them (the server checks); everyone else sees the list.
import { useState } from "react";
import { describeRule } from "../statement/rules.js";
import { money } from "../format.js";

const OPS = {
    text: [
        ["contains", "contains"],
        ["starts", "starts with"],
        ["is", "is exactly"],
    ],
    amount: [
        ["is", "is exactly"],
        ["between", "is between"],
    ],
};

function AddRule({ ws, onDone }) {
    const { data } = ws;
    const [v, setV] = useState({ direction: "out", field: "text", op: "contains", value: "", value2: "", category: "", kind: "normal" });
    const [error, setError] = useState("");
    const set = (k) => (e) => setV((old) => {
        const next = { ...old, [k]: e.target.value };
        if (k === "field") next.op = OPS[next.field][0][0];
        if (k === "direction" && !data.categories[next.direction].includes(next.category)) next.category = "";
        return next;
    });
    const cats = data.categories[v.direction];
    const submit = async (e) => {
        e.preventDefault();
        setError("");
        try {
            await ws.send(`/orgs/${ws.sel}/rules`, v);
            onDone();
        } catch (x) {
            setError(x.message);
        }
    };
    return (
        <form className="rule-form" onSubmit={submit}>
            <label>
                For
                <select value={v.direction} onChange={set("direction")}>
                    <option value="out">Expenses</option>
                    <option value="in">Income</option>
                </select>
            </label>
            <label>
                When the
                <select value={v.field} onChange={set("field")}>
                    <option value="text">description</option>
                    <option value="amount">amount</option>
                </select>
            </label>
            <label>
                <span className="sr">Match</span>
                <select value={v.op} onChange={set("op")} aria-label="How to match">
                    {OPS[v.field].map(([k, t]) => (
                        <option key={k} value={k}>
                            {t}
                        </option>
                    ))}
                </select>
            </label>
            <label className="grow">
                <span className="sr">Value</span>
                <input
                    required
                    aria-label={v.field === "text" ? "Words to look for" : "Amount"}
                    placeholder={v.field === "text" ? "Words, like paytm" : "Amount"}
                    type={v.field === "amount" ? "number" : "text"}
                    step="0.01"
                    value={v.value}
                    onChange={set("value")}
                />
            </label>
            {v.field === "amount" && v.op === "between" && (
                <label>
                    and
                    <input required aria-label="Highest amount" type="number" step="0.01" value={v.value2} onChange={set("value2")} />
                </label>
            )}
            <label>
                File under
                <select required value={v.category} onChange={set("category")}>
                    <option value="">Choose a category</option>
                    {cats.map((c) => (
                        <option key={c}>{c}</option>
                    ))}
                </select>
            </label>
            <label>
                As
                <select value={v.kind} onChange={set("kind")}>
                    <option value="normal">{v.direction === "in" ? "Income" : "Expense"}</option>
                    <option value="transfer">Transfer (not counted)</option>
                </select>
            </label>
            <div className="form-actions">
                <button>Add rule</button>
                <button type="button" className="ghost" onClick={onDone}>
                    Cancel
                </button>
            </div>
            {error && <p className="error">{error}</p>}
        </form>
    );
}

export default function Rules({ ws }) {
    const { data } = ws;
    const [adding, setAdding] = useState(false);
    const rules = data.rules || [];
    return (
        <>
            <section className="card">
                <h2>Import rules</h2>
                <p className="dim">
                    Rules decide the category of statement lines you see again and again. For example: when an expense's
                    description contains "paytm", file it under Investments. They are checked from top to bottom when you
                    import a statement, before the automatic guess, and the first one that fits is used. You can still
                    change any row before adding it.
                </p>
                {rules.length ? (
                    <ol className="rules">
                        {rules.map((r) => {
                            const { when, then } = describeRule(r, money);
                            return (
                                <li key={r.id}>
                                    <span>
                                        {when}, <b>{then}</b>.
                                    </span>
                                    {data.canAddCategory && (
                                        <button
                                            className="ghost danger-text"
                                            aria-label={`Delete the rule: ${when}`}
                                            onClick={() =>
                                                ws.confirmDo("Delete this rule?", () => ws.send(`/rules/${r.id}`, null, "DELETE"))
                                            }
                                        >
                                            Delete
                                        </button>
                                    )}
                                </li>
                            );
                        })}
                    </ol>
                ) : (
                    <p>No rules yet.</p>
                )}
                {data.canAddCategory ? (
                    adding ? (
                        <AddRule ws={ws} onDone={() => setAdding(false)} />
                    ) : (
                        <button className="ghost reveal" onClick={() => setAdding(true)}>
                            Add a rule
                        </button>
                    )
                ) : (
                    <p className="dim">Only the Super Owner can add or delete rules.</p>
                )}
            </section>
            <section className="card">
                <h2>Tips</h2>
                <ul className="tips">
                    <li>Use a word that only that payment has, like a company or app name: "sip", "zerodha", "lic".</li>
                    <li>Investments and Loan payment link to the Balance sheet, so a rule that files a monthly SIP under Investments grows your investments automatically.</li>
                    <li>Choose "Transfer" for money moving between your own accounts, so it isn't counted as spending.</li>
                    <li>Need another category? Add it in Settings first.</li>
                </ul>
            </section>
        </>
    );
}
