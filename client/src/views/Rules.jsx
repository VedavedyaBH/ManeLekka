// Import rules: "when a statement line says X (and/or is this amount), file it under this category".
// They are tried top to bottom while a statement is reviewed; the first match wins, ahead of the automatic guess.
// A rule is for the whole family (the Super Owner's) or for one account (a house owner's, for accounts they use);
// an account's own rules are tried first. The server checks who may change what; the list says canEdit.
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

/** Adds a rule, or edits `rule` when given. A rule can test the description, the amount, or both. */
function RuleForm({ ws, rule, onDone }) {
    const { data } = ws;
    // where the rule applies: the whole family (Super Owner) or one account the user runs
    const places = [
        ...(data.canAddCategory ? [["", "Every account in the family"]] : []),
        ...data.accounts.filter((a) => a.canRules).map((a) => [a.id, `Only ${a.name} (${a.owner})`]),
    ];
    const [v, setV] = useState(() => ({
        accountId: rule ? rule.accountId ?? "" : places[0]?.[0] ?? "",
        direction: rule?.direction ?? "out",
        match: rule ? (rule.text && rule.amount ? "both" : rule.amount ? "amount" : "text") : "text",
        textOp: rule?.text?.op ?? "contains",
        text: rule?.text?.value ?? "",
        amountOp: rule?.amount?.op ?? "is",
        amount: rule?.amount?.value ?? "",
        amount2: rule?.amount?.value2 ?? "",
        category: rule?.category ?? "",
        kind: rule?.kind ?? "normal",
    }));
    const [error, setError] = useState("");
    const set = (k) => (e) =>
        setV((old) => {
            const next = { ...old, [k]: e.target.value };
            if (k === "direction" && !data.categories[next.direction].includes(next.category)) next.category = "";
            return next;
        });
    const cats = data.categories[v.direction];
    const linked = data.linked || []; // categories tied to an investment or loan
    const useText = v.match !== "amount", useAmount = v.match !== "text";
    const [busy, setBusy] = useState(false);
    const submit = async (e) => {
        e.preventDefault();
        setError("");
        setBusy(true);
        const body = {
            accountId: v.accountId || null,
            direction: v.direction,
            category: v.category,
            kind: v.kind,
            ...(useText ? { textOp: v.textOp, text: v.text } : {}),
            ...(useAmount ? { amountOp: v.amountOp, amount: v.amount, amount2: v.amount2 } : {}),
        };
        try {
            if (rule) await ws.send(`/rules/${rule.id}`, body, "PATCH");
            else await ws.send(`/orgs/${ws.sel}/rules`, body);
            onDone();
        } catch (x) {
            setError(x.message);
            setBusy(false);
        }
    };
    return (
        <form className="rule-form" onSubmit={submit}>
            <label>
                Applies to
                <select value={v.accountId} onChange={set("accountId")}>
                    {places.map(([id, name]) => (
                        <option key={id} value={id}>
                            {name}
                        </option>
                    ))}
                </select>
            </label>
            <label>
                For money
                <select value={v.direction} onChange={set("direction")}>
                    <option value="out">going out (paid, debited)</option>
                    <option value="in">coming in (received, credited)</option>
                </select>
            </label>
            <label>
                Match on
                <select value={v.match} onChange={set("match")}>
                    <option value="text">the description</option>
                    <option value="amount">the amount</option>
                    <option value="both">the description and the amount</option>
                </select>
            </label>
            {useText && (
                <div className="rule-test">
                    <label>
                        Description
                        <select value={v.textOp} onChange={set("textOp")} aria-label="How to match the description">
                            {OPS.text.map(([k, t]) => (
                                <option key={k} value={k}>
                                    {t}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className="grow">
                        <span className="sr">Words</span>
                        <input required aria-label="Words to look for" placeholder="Words, like paytm" value={v.text} onChange={set("text")} />
                    </label>
                </div>
            )}
            {useAmount && (
                <div className="rule-test">
                    <label>
                        {useText ? "and the amount" : "Amount"}
                        <select value={v.amountOp} onChange={set("amountOp")} aria-label="How to match the amount">
                            {OPS.amount.map(([k, t]) => (
                                <option key={k} value={k}>
                                    {t}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className="grow">
                        <span className="sr">Amount</span>
                        <input required aria-label="Amount" placeholder="Amount" type="number" step="0.01" min="0.01" value={v.amount} onChange={set("amount")} />
                    </label>
                    {v.amountOp === "between" && (
                        <label className="grow">
                            and
                            <input required aria-label="Highest amount" type="number" step="0.01" min="0.01" value={v.amount2} onChange={set("amount2")} />
                        </label>
                    )}
                </div>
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
            {linked.includes(v.category) ? (
                <p className="dim rule-note">
                    {v.category} is linked to an investment or loan on the balance sheet, so these lines won't count as
                    income or expense.{" "}
                    {v.direction === "out"
                        ? "Money going out under it adds to an investment, or pays a loan down."
                        : "Money coming in under it takes from an investment, or adds to a loan."}
                </p>
            ) : (
                <label>
                    As
                    <select value={v.kind} onChange={set("kind")}>
                        <option value="normal">{v.direction === "in" ? "Income" : "Expense"}</option>
                        <option value="transfer">Transfer (not counted)</option>
                    </select>
                </label>
            )}
            <div className="form-actions">
                <button aria-busy={busy} disabled={busy}>{rule ? "Save rule" : "Add rule"}</button>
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
    const [editing, setEditing] = useState(null); // id of the rule being edited
    // an account's own rules first (that is the order they are tried in), then the family's
    const rules = [...(data.rules || [])].sort((a, b) => (a.accountId ? 0 : 1) - (b.accountId ? 0 : 1));
    const accountName = (id) => data.accounts.find((a) => a.id === id)?.name ?? "one account";
    return (
        <>
            <section className="card">
                <h2>Import rules</h2>
                <p className="dim">
                    Rules decide the category of statement lines you see again and again. For example: when money goes
                    out and the description contains "paytm", file it under Investments. Pick "going out" for anything
                    you pay, even when it goes into an investment. They are checked from top to bottom when you
                    import a statement, before the automatic guess, and the first one that fits is used. A rule can be
                    for one account only: those are tried first when you import into that account. You can still change
                    any row before adding it.
                </p>
                {rules.length ? (
                    <ol className="rules">
                        {rules.map((r) => {
                            const { when, then } = describeRule(r, money, data.linked);
                            if (editing === r.id)
                                return (
                                    <li key={r.id} className="editing">
                                        <RuleForm ws={ws} rule={r} onDone={() => setEditing(null)} />
                                    </li>
                                );
                            return (
                                <li key={r.id}>
                                    <div className="rule-row">
                                    <span>
                                        <span className={"badge rule-scope" + (r.accountId ? "" : " family")}>
                                            {r.accountId ? accountName(r.accountId) : "Family"}
                                        </span>{" "}
                                        {when}, <b>{then}</b>.
                                    </span>
                                    {r.canEdit && (
                                        <span className="rule-actions">
                                            <button key="edit" type="button" className="ghost" onClick={() => (setAdding(false), setEditing(r.id))}>
                                                Edit
                                            </button>
                                            <button
                                            key="delete"
                                            type="button"
                                            className="ghost danger-text"
                                            aria-label={`Delete the rule: ${when}`}
                                            onClick={() =>
                                                ws.confirmDo("Delete this rule?", () => ws.send(`/rules/${r.id}`, null, "DELETE"))
                                            }
                                        >
                                                Delete
                                            </button>
                                        </span>
                                    )}
                                    </div>
                                </li>
                            );
                        })}
                    </ol>
                ) : (
                    <p>No rules yet.</p>
                )}
                {data.canAddRule ? (
                    adding ? (
                        <RuleForm ws={ws} onDone={() => setAdding(false)} />
                    ) : (
                        <button className="ghost reveal" onClick={() => (setEditing(null), setAdding(true))}>
                            Add a rule
                        </button>
                    )
                ) : (
                    <p className="dim">The Super Owner adds rules for the family, and house owners for the accounts they use.</p>
                )}
            </section>
            <section className="card">
                <h2>Tips</h2>
                <ul className="tips">
                    <li>Use a word that only that payment has, like a company or app name: "sip", "zerodha", "lic".</li>
                    <li>Add the amount too when one app is used for different things, like a 5,000 Paytm payment that is always your SIP.</li>
                    <li>Investments and Loan payment link to the Balance sheet, so a rule that files a monthly SIP under Investments grows your investments automatically.</li>
                    <li>Choose "Transfer" for money moving between your own accounts, so it isn't counted as spending.</li>
                    <li>Need another category? Add it in Settings first.</li>
                </ul>
            </section>
        </>
    );
}
