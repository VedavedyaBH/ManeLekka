// Import a statement: the person picks a PDF (bank passbook or credit card statement). It is read on this
// device (statement/pdf.js and statement/parse.js); neither the file nor its password is uploaded. Every
// entry found is listed for review, and only the ticked ones are sent, to POST /txns/import.
import { useState } from "react";
import { PasswordField } from "./Form.jsx";
import { money, moneyIn, day } from "../format.js";
import { firstRule } from "../statement/rules.js";
import { guessCategory } from "../quickAdd.js";

const TYPES = [
    ["out", "Expense"],
    ["in", "Income"],
    ["transfer", "Transfer"],
];
// words in an account's name that point to the bank a statement came from
const BANK_WORDS = {
    "HDFC Bank": ["hdfc"], "State Bank of India": ["sbi", "state bank"], "ICICI Bank": ["icici"], "Karnataka Bank": ["karnataka", "kbl"],
    "IDFC FIRST Bank": ["idfc"], "Axis Bank": ["axis"], "Kotak Mahindra Bank": ["kotak"], "Yes Bank": ["yes bank", "yes"], "IndusInd Bank": ["indusind"],
    "IDBI Bank": ["idbi"], "RBL Bank": ["rbl"], "Federal Bank": ["federal"], "South Indian Bank": ["south indian", "sib"], "Karur Vysya Bank": ["karur", "kvb"],
    "City Union Bank": ["city union", "cub"], "Tamilnad Mercantile Bank": ["tmb", "tamilnad"], "Bandhan Bank": ["bandhan"], "AU Small Finance Bank": ["au bank", "au small"],
    "Equitas Small Finance Bank": ["equitas"], "Ujjivan Small Finance Bank": ["ujjivan"], "Bank of Baroda": ["baroda", "bob"], "Punjab National Bank": ["pnb", "punjab national"],
    "Canara Bank": ["canara"], "Union Bank of India": ["union"], "Central Bank of India": ["central bank"], "Indian Overseas Bank": ["iob", "overseas"], "UCO Bank": ["uco"],
    "Bank of Maharashtra": ["maharashtra"], "Punjab & Sind Bank": ["sind"], "Bank of India": ["bank of india", "boi"], "Indian Bank": ["indian bank"],
    "Standard Chartered": ["standard chartered", "stanchart", "scb"], "HSBC": ["hsbc"], "Citibank": ["citi"], "DBS Bank": ["dbs"], "Paytm Payments Bank": ["paytm"], "Airtel Payments Bank": ["airtel"],
};

export default function ImportStatement({ ws, close }) {
    const { data, send } = ws;
    const usable = data.accounts.filter((a) => a.usable);
    const [file, setFile] = useState(null);
    const [locked, setLocked] = useState(null); // {message} while the PDF needs its password
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [found, setFound] = useState(null); // {kind, bank, closing}
    const [useClosing, setUseClosing] = useState(true);
    const [rows, setRows] = useState([]);
    const [accountId, setAccountId] = useState("");
    const [result, setResult] = useState(null);

    const names = (dir) => data.categories[dir];
    const guess = (text, dir) => guessCategory(text, names(dir), dir) ?? (names(dir).includes("Other") ? "Other" : names(dir)[0]);
    const dirOf = (r) => (r.type === "transfer" ? r.direction : r.type);
    const incomeBlocked = (r) => r.type === "in" && !data.canIncome;

    function pickAccount(st) {
        const words = (BANK_WORDS[st.bank] ?? []).concat(st.kind === "card" ? ["card"] : []);
        const score = (a) => words.filter((w) => a.name.toLowerCase().includes(w)).length;
        const best = [...usable].sort((a, b) => score(b) - score(a))[0];
        if (best && score(best)) return best.id;
        return usable.find((a) => a.id === localStorage.lastAccount)?.id ?? usable[0]?.id ?? "";
    }

    async function read(f, password) {
        setBusy(true);
        setError("");
        try {
            const [{ pdfText, NeedsPassword }, { readStatement }] = await Promise.all([
                import("../statement/pdf.js"),
                import("../statement/parse.js"),
            ]);
            let items;
            try {
                items = await pdfText(f, password);
            } catch (e) {
                if (e instanceof NeedsPassword) return setLocked({ message: e.message });
                throw e;
            }
            setLocked(null);
            const st = readStatement(items);
            if (!st.rows.length)
                throw new Error("No entries found in this file. It may be a scanned image, or a layout this reader doesn't know yet.");
            setFound({ kind: st.kind, bank: st.bank, closing: st.closing });
            setUseClosing(true);
            const acc = pickAccount(st);
            setRows(st.rows.map((r, id) => ({ ...r, id, ...decide(r, acc) })));
            setAccountId(acc);
        } catch (e) {
            setError(e.message);
        } finally {
            setBusy(false);
        }
    }

    /**
     * Type, category and tick for a statement row going into account `acc`: that account's own rules first, then
     * the family's (Rules screen), then the automatic guess.
     */
    function decide(r, acc) {
        const list = [...(data.rules || []).filter((x) => x.accountId === acc), ...(data.rules || []).filter((x) => !x.accountId)];
        const rule = firstRule(list, { texts: [r.original, r.description], amount: r.amount, direction: r.direction });
        const usableRule = rule && names(r.direction).includes(rule.category) ? rule : null;
        const type = usableRule ? (usableRule.kind === "transfer" ? "transfer" : r.direction) : r.transfer ? "transfer" : r.direction;
        return {
            type,
            ruled: !!usableRule,
            pick: !(type === "in" && !data.canIncome),
            category: usableRule ? usableRule.category : guess(`${r.description} ${r.original}`, r.direction),
        };
    }
    // another account can have its own rules: rows not changed by hand are decided again
    const chooseAccount = (acc) => {
        setAccountId(acc);
        setRows((list) => list.map((r) => (r.touched ? r : { ...r, ...decide(r, acc) })));
    };

    const edit = (id, patch) =>
        setRows((list) =>
            list.map((r) => {
                if (r.id !== id) return r;
                const next = { ...r, ...patch, touched: true };
                if (patch.type) {
                    if (patch.type !== "transfer") next.direction = patch.type;
                    if (!names(dirOf(next)).includes(next.category)) next.category = guess(`${next.description} ${next.original}`, dirOf(next));
                    if (incomeBlocked(next)) next.pick = false;
                }
                return next;
            }),
        );

    const chosen = rows.filter((r) => r.pick);
    const target = usable.find((a) => a.id === accountId);

    // amounts read from the statement are in the account's own currency
    const amt = (n) => (target?.currency && target.currency !== data.currency ? moneyIn(n, target.currency) : money(n));
    const closing = found?.closing && target?.canSetBalance ? found.closing : null;
    const sum = (type) => chosen.filter((r) => r.type === type).reduce((s, r) => s + r.amount, 0);

    async function save() {
        setBusy(true);
        setError("");
        try {
            const reply = await send("/txns/import", {
                accountId,
                source: `${found.bank ?? "Bank"} ${found.kind === "card" ? "credit card statement" : "account statement"}`,
                closing: closing && useClosing ? closing : undefined,
                rows: chosen.map((r) => ({
                    date: r.date,
                    amount: r.amount,
                    direction: dirOf(r),
                    kind: r.type === "transfer" ? "transfer" : "normal",
                    category: r.category,
                    note: r.description,
                })),
            });
            localStorage.lastAccount = accountId;
            setResult(reply);
        } catch (e) {
            setError(e.message);
        } finally {
            setBusy(false);
        }
    }

    const restart = () => {
        setFile(null);
        setFound(null);
        setRows([]);
        setResult(null);
        setLocked(null);
        setError("");
    };

    return (
        <section className="card import">
            <h2>Import a statement</h2>
            {result ? (
                <>
                    <p>
                        {result.undone !== undefined ? `Removed the ${result.undone} ${result.undone === 1 ? "entry" : "entries"} this import added.` : <>
                        Added {result.added} {result.added === 1 ? "entry" : "entries"}.
                        {result.skipped > 0 && ` ${result.skipped} ${result.skipped === 1 ? "was" : "were"} already there, so ${result.skipped === 1 ? "it was" : "they were"} skipped.`}
                        </>}
                    </p>
                    {result.balance && result.undone === undefined && (
                        <p className="dim">
                            The account's balance now matches the statement: {amt(result.balance.closing)} on {day(result.balance.date)}.
                            {Math.abs(result.balance.closing - result.balance.was) >= 0.01
                                ? ` Before this, the app had ${amt(result.balance.was)} for that day, ${amt(Math.abs(result.balance.closing - result.balance.was))} ${result.balance.closing > result.balance.was ? "less" : "more"} than the statement.`
                                : " The entries recorded already added up to it."}
                        </p>
                    )}
                    <div className="form-actions">
                        <button onClick={close}>Done</button>
                        <button className="ghost" onClick={restart}>
                            Import another
                        </button>
                        {result.importId && (
                            <button
                                className="ghost danger-text"
                                disabled={busy}
                                onClick={async () => {
                                    setBusy(true);
                                    setError("");
                                    try {
                                        const r = await send(`/imports/${result.importId}`, null, "DELETE");
                                        setResult({ undone: r.removed });
                                    } catch (e) {
                                        setError(e.message);
                                    } finally {
                                        setBusy(false);
                                    }
                                }}
                            >
                                Undo this import
                            </button>
                        )}
                    </div>
                    {error && <p className="error">{error}</p>}
                </>
            ) : !found ? (
                <>
                    <p className="privacy">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="5" y="11" width="14" height="10" rx="2" />
                            <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                        </svg>
                        The statement is read on this device. The file and its password are never uploaded; only the entries you choose are saved.
                    </p>
                    {!usable.length ? (
                        <p>Add an account in Settings first.</p>
                    ) : (
                        <label className="file-pick">
                            <input
                                type="file"
                                accept=".pdf,application/pdf"
                                disabled={busy}
                                onChange={(e) => {
                                    const f = e.target.files[0];
                                    e.target.value = "";
                                    if (!f) return;
                                    if (f.size > 15e6) return setError("That file is too big. Pick a statement under 15 MB.");
                                    setFile(f);
                                    read(f);
                                }}
                            />
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                                <path d="M14 3v5h5M12 18v-6M9 15l3-3 3 3" />
                            </svg>
                            <span>{file ? file.name : "Choose a PDF statement"}</span>
                            <small>Bank passbook or credit card statement: HDFC, SBI, ICICI, Karnataka Bank and similar</small>
                        </label>
                    )}
                    {locked && (
                        <form
                            className="unlock"
                            onSubmit={(e) => {
                                e.preventDefault();
                                read(file, new FormData(e.target).get("pdfPassword"));
                            }}
                        >
                            <p>{locked.message} Card statements usually use the password your bank's email describes, such as part of your name and date of birth.</p>
                            <PasswordField name="pdfPassword" label="PDF password" autoFocus autoComplete="off" />
                            <div className="form-actions">
                                <button disabled={busy}>Open</button>
                            </div>
                        </form>
                    )}
                    {busy && <p className="dim">Reading the statement...</p>}
                    <span className="error">{error}</span>
                    <div className="form-actions">
                        <button className="ghost" onClick={close}>
                            Cancel
                        </button>
                    </div>
                </>
            ) : (
                <>
                    <p>
                        {found.bank ?? "Your bank"} {found.kind === "card" ? "credit card statement" : "account statement"}: {rows.length}{" "}
                        {rows.length === 1 ? "entry" : "entries"} found. Check them, untick any you don't want, then add them.
                        {rows.some((r) => !r.sure) && (
                            <>
                                {" "}Rows marked <span className="badge warn">Check</span> had to be guessed.
                            </>
                        )}
                    </p>
                    <label className="import-account">
                        <span>Add to account</span>
                        <select value={accountId} onChange={(e) => chooseAccount(e.target.value)}>
                            {usable.map((a) => (
                                <option key={a.id} value={a.id}>
                                    {a.name} ({a.owner}{a.currency && a.currency !== data.currency ? `, ${a.currency}` : ""})
                                </option>
                            ))}
                        </select>
                    </label>
                    {target?.currency && target.currency !== data.currency && (
                        <p className="dim">
                            This account is in {target.currency}: the amounts below are read as {target.currency}, and each
                            day's entries are converted to {data.currency} at that day's rate.
                        </p>
                    )}
                    {closing && (
                        <label className="select-all import-closing">
                            <input type="checkbox" checked={useClosing} onChange={(e) => setUseClosing(e.target.checked)} />
                            <span>
                                Set this account's balance from the statement: {amt(closing.balance)} at the end of {day(closing.date)}
                            </span>
                        </label>
                    )}
                    <label className="select-all">
                        <input
                            type="checkbox"
                            checked={chosen.length > 0 && chosen.length === rows.filter((r) => !incomeBlocked(r)).length}
                            onChange={(e) => setRows((l) => l.map((r) => ({ ...r, pick: e.target.checked && !incomeBlocked(r) })))}
                        />
                        Select all
                    </label>
                    <div className="scroll">
                        <table className="import-table">
                            <thead>
                                <tr>
                                    <th aria-label="Add"></th>
                                    <th>Date</th>
                                    <th className="left">Description and category</th>
                                    <th>Type</th>
                                    <th>Amount</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((r) => (
                                    <tr key={r.id} className={r.pick ? "" : "off"}>
                                        <td>
                                            <input
                                                type="checkbox"
                                                aria-label={`Add ${r.description || "this entry"}`}
                                                checked={r.pick}
                                                disabled={incomeBlocked(r)}
                                                title={incomeBlocked(r) ? "Only house owners can add income" : undefined}
                                                onChange={(e) => edit(r.id, { pick: e.target.checked })}
                                            />
                                        </td>
                                        <td>{day(r.date)}</td>
                                        <td className="left">
                                            <span className="import-desc">
                                                <input
                                                    aria-label="Description"
                                                    value={r.description}
                                                    maxLength={200}
                                                    onChange={(e) => edit(r.id, { description: e.target.value })}
                                                />
                                                {!r.sure && <span className="badge warn">Check</span>}
                                                {r.ruled && <span className="badge rule" title="Category set by one of your rules">Rule</span>}
                                            </span>
                                            {r.original && r.original !== r.description && (
                                                <small className="import-original" title="As written in the statement">
                                                    {r.original}
                                                </small>
                                            )}
                                            <select aria-label="Category" value={r.category} onChange={(e) => edit(r.id, { category: e.target.value })}>
                                                {names(dirOf(r)).map((c) => (
                                                    <option key={c}>{c}</option>
                                                ))}
                                            </select>
                                        </td>
                                        <td>
                                            <select aria-label="Type" value={r.type} onChange={(e) => edit(r.id, { type: e.target.value })}>
                                                {TYPES.filter(([v]) => v !== "in" || data.canIncome || r.type === "in").map(([v, label]) => (
                                                    <option key={v} value={v}>
                                                        {label}
                                                    </option>
                                                ))}
                                            </select>
                                        </td>
                                        <td className={"amt " + r.type}>{amt(r.amount)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <p className="dim import-sum">
                        {chosen.length} selected: {amt(sum("out"))} expenses
                        {data.canIncome && `, ${amt(sum("in"))} income`}
                        {sum("transfer") > 0 && `, ${amt(sum("transfer"))} in transfers`}. Transfers, such as paying the card bill, are saved but left out of totals.
                    </p>
                    <span className="error">{error}</span>
                    <div className="form-actions">
                        <button disabled={busy || !chosen.length || !accountId} onClick={save}>
                            {busy ? "Adding..." : `Add ${chosen.length} ${chosen.length === 1 ? "entry" : "entries"}`}
                        </button>
                        <button className="ghost" onClick={restart} disabled={busy}>
                            Choose another file
                        </button>
                        <button className="ghost" onClick={close} disabled={busy}>
                            Cancel
                        </button>
                    </div>
                </>
            )}
        </section>
    );
}
