// Import a statement: the person picks a PDF (bank passbook or credit card statement). It is read on this
// device (statement/pdf.js and statement/parse.js); neither the file nor its password is uploaded. Every
// entry found is listed for review, and only the ticked ones are sent, to POST /txns/import. "Sort with AI" is optional
// and sends the descriptions and amounts (POST /orgs/:id/sort) to suggest categories.
import { useEffect, useState } from "react";
import { api } from "../api.js";
import { PasswordField } from "./Form.jsx";
import ImportOrders from "./ImportOrders.jsx";
import NewCategories from "./NewCategories.jsx";
import { credit, money, moneyIn, day, usedSoFar } from "../format.js";
import { firstRule } from "../statement/rules.js";
import { guessCategory } from "../quickAdd.js";

const TYPES = [
    ["out", "Expense"],
    ["in", "Income"],
    ["transfer", "Transfer"],
];
const BILL = "Credit card bill"; // the built-in category
const NEW_CARD = "new-card"; // "Add to account": make a card account for this statement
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
    const [orders, setOrders] = useState(null); // an Amazon order file instead of a statement
    const [rows, setRows] = useState([]);
    const [accountId, setAccountId] = useState("");
    const [result, setResult] = useState(null);
    const [ai, setAi] = useState(null); // {ready, cost}: cost only for app admins
    const [paper, setPaper] = useState({ from: null, to: "", due: "" }); // a card statement's period, date and total due
    // on a card statement: whether its purchases or the bill that pays for them count as the expense
    const [count, setCount] = useState(localStorage.cardCount === "bill" ? "bill" : "purchases");
    const [sorting, setSorting] = useState(false);
    const [sorted, setSorted] = useState(null); // {done, left, used}

    const names = (dir) => data.categories[dir];
    const guess = (text, dir) => guessCategory(text, names(dir), dir) ?? (names(dir).includes("Other") ? "Other" : names(dir)[0]);
    const dirOf = (r) => (r.type === "transfer" ? r.direction : r.type === "bill" ? "out" : r.type);
    const incomeBlocked = (r) => r.type === "in" && !data.canIncome;

    function pickAccount(st) {
        const words = (BANK_WORDS[st.bank] ?? []).concat(st.kind === "card" ? ["card"] : []);
        const score = (a) => words.filter((w) => a.name.toLowerCase().includes(w)).length;
        // a card's statement belongs on a card account, a bank's on a bank account
        const right = usable.filter((a) => !!a.card === (st.kind === "card"));
        const best = [...right].sort((a, b) => score(b) - score(a))[0];
        if (best && score(best)) return best.id;
        if (st.kind === "card") {
            const named = usable.find((a) => a.name.toLowerCase().includes("card") && score(a) > 1); // not marked as a card yet
            return named?.id ?? NEW_CARD;
        }
        return right.find((a) => a.id === localStorage.lastAccount)?.id ?? right[0]?.id ?? usable.find((a) => a.id === localStorage.lastAccount)?.id ?? usable[0]?.id ?? "";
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
            // a card's statement prints what its entries add up to: say so when what was read does not
            const read = (dir) => st.rows.filter((r) => r.direction === dir).reduce((n, r) => n + r.amount, 0);
            const off = [["purchases", st.statement?.bought, read("out")], ["payments and credits", st.statement?.paid, read("in")]].filter(([, says, got]) => says != null && Math.abs(says - got) >= 1);
            setFound({ kind: st.kind, bank: st.bank, closing: st.closing, off });
            setPaper({ from: st.statement?.from ?? null, to: st.statement?.to ?? "", due: st.statement?.due ?? "" });
            setUseClosing(true);
            setSorted(null);
            const acc = pickAccount(st);
            setRows(st.rows.map((r, id) => ({ ...r, id, ...decide(r, acc) })));
            setAccountId(acc);
        } catch (e) {
            setError(e.message);
        } finally {
            setBusy(false);
        }
    }

    async function readOrderFile(f) {
        setBusy(true);
        setError("");
        try {
            const { readOrders } = await import("../statement/orders.js");
            setOrders(readOrders(await f.text()));
        } catch (e) {
            setError(e.message);
            setFile(null);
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
        const type = usableRule ? (usableRule.kind === "transfer" ? "transfer" : r.direction) : r.bill ? "bill" : r.transfer ? "transfer" : r.direction;
        return {
            type,
            ruled: !!usableRule,
            pick: !(type === "in" && !data.canIncome),
            category: usableRule ? usableRule.category : type === "bill" && names("out").includes(BILL) ? BILL : guess(`${r.description} ${r.original}`, r.direction),
        };
    }
    // another account can have its own rules: rows not changed by hand are decided again
    const chooseAccount = (acc) => {
        setAccountId(acc);
        setRows((list) => list.map((r) => {
            if (r.touched) return r;
            const d = decide(r, acc);
            const next = { ...r, ...d, pick: r.pick && d.pick };
            return r.ai && !next.ruled ? { ...next, category: r.category } : { ...next, ai: false }; // keep what the AI chose
        }));
    };

    // ---- Sort with AI: only rows no rule or person has decided ----
    const toSort = (list) => list.filter((r) => r.pick && !r.ruled && !r.touched && !r.ai && (r.type === "out" || r.type === "in"));
    const waiting = toSort(rows);
    const different = new Set(waiting.map((r) => `${r.type}|${r.description}|${r.original}`.toLowerCase())).size;
    useEffect(() => {
        if (!found || !different || sorting) return;
        let live = true;
        const t = setTimeout(() => api(`/orgs/${ws.sel}/sort?count=${different}`).then((x) => live && setAi(x)).catch(() => {}), 300);
        return () => ((live = false), clearTimeout(t));
    }, [found, different, sorting]);

    async function sortWithAi() {
        const batch = waiting;
        setSorting(true);
        setError("");
        try {
            const reply = await api(`/orgs/${ws.sel}/sort`, {
                rows: batch.map((r) => ({ direction: r.type, amount: r.amount, text: r.description, original: r.original, date: r.date })),
            });
            const answer = new Map(batch.map((r, i) => [r.id, reply.categories[i]]));
            setRows((list) =>
                list.map((r) => {
                    if (!answer.has(r.id) || r.touched || r.ruled) return r; // changed by hand while it was working
                    const c = answer.get(r.id);
                    return c && names(dirOf(r)).includes(c) ? { ...r, category: c, ai: true } : { ...r, unsorted: true };
                }),
            );
            const done = reply.categories.filter(Boolean).length;
            setSorted({ done, left: batch.length - done, used: reply.used ?? null, ideas: reply.ideas ?? [], ids: batch.map((r) => r.id) });
            if (ai?.cost) api(`/orgs/${ws.sel}/sort?count=0`).then(setAi).catch(() => {});
        } catch (e) {
            setError(e.message);
        } finally {
            setSorting(false);
        }
    }

    const edit = (id, patch) =>
        setRows((list) =>
            list.map((r) => {
                if (r.id !== id) return r;
                const next = { ...r, ...patch, touched: r.touched || "category" in patch || "type" in patch };
                if (patch.category) next.ai = next.unsorted = false;
                if (patch.type) {
                    if (patch.type !== "transfer") next.direction = dirOf(next);
                    if (patch.type === "bill" && names("out").includes(BILL)) next.category = BILL;
                    else if (!names(dirOf(next)).includes(next.category)) next.category = guess(`${next.description} ${next.original}`, dirOf(next));
                    if (incomeBlocked(next)) next.pick = false;
                }
                return next;
            }),
        );

    const chosen = rows.filter((r) => r.pick);
    const target = usable.find((a) => a.id === accountId);
    const onCard = found?.kind === "card" && (accountId === NEW_CARD || !!target?.card); // a card account: the choice applies
    const byBill = onCard && count === "bill";
    const newCardName = `${found?.bank ?? "My"} credit card`;

    // amounts read from the statement are in the account's own currency
    const amt = (n) => (target?.currency && target.currency !== data.currency ? moneyIn(n, target.currency) : money(n));
    const closing = found?.closing && target?.canSetBalance ? found.closing : null;
    const sum = (type) => chosen.filter((r) => r.type === type).reduce((s, r) => s + r.amount, 0);

    async function save() {
        setBusy(true);
        setError("");
        try {
            let into = accountId;
            if (into === NEW_CARD) {
                const before = new Set(data.accounts.map((a) => a.id));
                await api(`/orgs/${ws.sel}/accounts`, { name: newCardName, sharing: "shared", owner: "me", type: "card" });
                const fresh = await api(`/orgs/${ws.sel}?month=${ws.month}`);
                into = fresh.accounts.find((a) => !before.has(a.id) && a.card && a.name === newCardName)?.id;
                if (!into) throw new Error("The card account could not be added. Add it in Settings, then try again.");
                setAccountId(into); // a second try after an error must not add another
            }
            const reply = await send("/txns/import", {
                accountId: into,
                source: `${found.bank ?? "Bank"} ${found.kind === "card" ? "credit card statement" : "account statement"}`,
                closing: closing && useClosing ? closing : undefined,
                count: found.kind === "card" ? count : undefined,
                statement: onCard && paper.to && Number(paper.due) > 0 ? paper : undefined,
                rows: chosen.map((r) => ({
                    date: r.date,
                    amount: r.amount,
                    direction: dirOf(r),
                    kind: r.type === "transfer" || r.type === "bill" ? "transfer" : "normal", // the server decides whether a bill counts
                    category: r.category,
                    note: r.description,
                })),
            });
            if (found.kind !== "card") localStorage.lastAccount = into;
            else localStorage.cardCount = count;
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

    if (orders) return <ImportOrders ws={ws} file={orders} close={close} />;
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
                    {result.switched > 0 && result.undone === undefined && (
                            <p>
                                {result.switched} {result.switched === 1 ? "purchase" : "purchases"} already there now {result.switched === 1 ? "counts" : "count"}{" "}
                                {byBill ? "through the bill payment instead." : "as expenses."}
                            </p>
                        )}
                        {byBill && result.undone === undefined && !result.bills?.counted.length && (
                            <p className="insight-warn">
                                No payment of this bill is in the app yet, so this spending is not counted anywhere until you add it or import your bank
                                statement.
                            </p>
                        )}
                    {result.orders > 0 && result.undone === undefined && (
                        <p>{result.orders} Amazon {result.orders === 1 ? "order" : "orders"} found {result.orders === 1 ? "its" : "their"} payment here.</p>
                    )}
                    {result.balance && result.undone === undefined && (
                        <p className="dim">
                            The account's balance now matches the statement: {amt(result.balance.closing)} on {day(result.balance.date)}.
                            {Math.abs(result.balance.closing - result.balance.was) >= 0.01
                                ? ` Before this, the app had ${amt(result.balance.was)} for that day, ${amt(Math.abs(result.balance.closing - result.balance.was))} ${result.balance.closing > result.balance.was ? "less" : "more"} than the statement.`
                                : " The entries recorded already added up to it."}
                        </p>
                    )}
                    {result.undone === undefined && <BillsNote bills={result.bills} byBill={byBill} />}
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
                                accept=".pdf,application/pdf,.csv,text/csv"
                                disabled={busy}
                                onChange={(e) => {
                                    const f = e.target.files[0];
                                    e.target.value = "";
                                    if (!f) return;
                                    if (f.size > 15e6) return setError("That file is too big. Pick a statement under 15 MB.");
                                    setFile(f);
                                    if (/\.csv$/i.test(f.name)) return readOrderFile(f);
                                    read(f);
                                }}
                            />
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                                <path d="M14 3v5h5M12 18v-6M9 15l3-3 3 3" />
                            </svg>
                            <span>{file ? file.name : "Choose a statement or an Amazon order file"}</span>
                            <small>A PDF from your bank or card, or Amazon's Order History.csv</small>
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
                            {found.kind === "card" && <option value={NEW_CARD}>New card account: {newCardName}</option>}
                            {usable.map((a) => (
                                <option key={a.id} value={a.id}>
                                    {a.name} ({a.owner}{a.currency && a.currency !== data.currency ? `, ${a.currency}` : ""})
                                </option>
                            ))}
                        </select>
                    </label>
                    {accountId === NEW_CARD && (
                        <p className="dim">A credit card account called "{newCardName}" is added for these purchases. You can rename it in Settings.</p>
                    )}
                    {found.kind === "card" && target && !target.card && (
                        <p className="insight-warn">
                            {target.name} is not set up as a credit card, so the bill you pay for it would be counted as well as these purchases.
                            Choose a card account, or change its type to Credit card in Settings first.
                        </p>
                    )}
                    {found.off.map(([what, says, got]) => (
                        <p key={what} className="insight-warn">
                            The statement says its {what} come to {money(says)}, but the entries read here come to {money(got)}. Compare them with the PDF before
                            adding them.
                        </p>
                    ))}
                    {onCard && (
                        <fieldset className="card-count">
                            <legend>What should count as your expense?</legend>
                            <label>
                                <input type="radio" name="card-count" checked={count === "purchases"} onChange={() => setCount("purchases")} />
                                <span>
                                    <b>The purchases on this statement</b>
                                    <small>Each one in its own category, on the day you bought it. The bill payment is not counted.</small>
                                </span>
                            </label>
                            <label>
                                <input type="radio" name="card-count" checked={count === "bill"} onChange={() => setCount("bill")} />
                                <span>
                                    <b>The credit card bill payment</b>
                                    <small>
                                        One amount, under Credit card bill, on the day you paid it. The purchases are saved but not counted. The payment
                                        has to be in the app too, from your bank statement or added by hand.
                                    </small>
                                </span>
                            </label>
                            <small className="dim">To change your mind later, import the same statement again and pick the other one.</small>
                        </fieldset>
                    )}
                    {onCard && (
                        <fieldset className="card-count card-paper">
                            <legend>Which bill this is</legend>
                            <label>Statement date<input type="date" value={paper.to} onChange={(e) => setPaper({ ...paper, to: e.target.value })} /></label>
                            <label>Total due<input type="number" inputMode="decimal" min="0" step="0.01" value={paper.due} onChange={(e) => setPaper({ ...paper, due: e.target.value })} /></label>
                            <small className="dim">
                                {paper.to && paper.due
                                    ? "The app matches your bill payment to this total. Check that both are right."
                                    : "Not found on this statement. Fill in both from the first page so the app can match your bill payment exactly, or leave them empty and it estimates."}
                            </small>
                        </fieldset>
                    )}
                    {!byBill && ai?.ready && (waiting.length > 0 || sorted) && (
                        <div className="import-ai">
                            {waiting.length > 0 && !sorted && (
                                <>
                                    <button className="ghost" type="button" disabled={sorting || busy} onClick={sortWithAi}>
                                        {sorting ? "Sorting..." : "Sort categories with AI"}
                                    </button>
                                    <small>
                                        {ai.cost && <><b>Uses about {credit(ai.cost.estimate, ai.cost)} of your Claude credit.</b> Used so far: {usedSoFar(ai.cost)}. </>}
                                        Sends the descriptions and amounts of {waiting.length} {waiting.length === 1 ? "entry" : "entries"} to Anthropic's Claude, without
                                        long numbers or UPI addresses. A description can still name a person.{data.canAddCategory && " Descriptions under Other from the past six months go along, to spot a category worth adding."} Your
                                        rules and changes are kept.
                                    </small>
                                </>
                            )}
                            {sorted && (
                                <p role="status">
                                    Sorted {sorted.done} {sorted.done === 1 ? "entry" : "entries"}.
                                    {sorted.left > 0 && ` ${sorted.left} did not say what ${sorted.left === 1 ? "it was" : "they were"} for, so check ${sorted.left === 1 ? "its category" : "their categories"}.`}
                                    {sorted.used != null && ai.cost && <small> That used {credit(sorted.used, ai.cost)}. Used so far: {usedSoFar(ai.cost)}.</small>}
                                </p>
                            )}
                            {sorted && (
                                <NewCategories
                                    ws={ws}
                                    ideas={sorted.ideas}
                                    use={(idea, name) => {
                                        const ids = new Set(idea.rows.map((i) => sorted.ids[i]));
                                        setRows((l) => l.map((r) => (ids.has(r.id) && !r.touched && dirOf(r) === idea.direction ? { ...r, category: name, ai: true, unsorted: false } : r)));
                                    }}
                                />
                            )}
                        </div>
                    )}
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
                                                {r.sure && r.unsorted && <span className="badge warn" title="The description does not say what this was for">Check</span>}
                                                {r.ai && <span className="badge rule" title="Category suggested by AI">AI</span>}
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
                                                {found.kind === "bank" && r.direction === "out" && <option value="bill">Card bill</option>}
                                            </select>
                                        </td>
                                        <td className={"amt " + (r.type === "bill" ? "transfer" : r.type)}>{amt(r.amount)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <p className="dim import-sum">
                        {chosen.length} selected: {amt(sum("out"))} {byBill ? "in purchases, saved but not counted as expenses" : "expenses"}
                        {data.canIncome && `, ${amt(sum("in"))} income`}
                        {sum("transfer") > 0 && `, ${amt(sum("transfer"))} in transfers`}
                        {sum("bill") > 0 && `, ${amt(sum("bill"))} in card bills`}. Transfers are saved but left out of totals.
                        {sum("bill") > 0 && " A card bill is counted only if the purchases it pays for are not in the app, so nothing counts twice."}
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

/** What happened to the card bills this import touched. */
function BillsNote({ bills, byBill }) {
    if (!bills) return null;
    const list = (rows) => (rows.length <= 3 ? rows.map((b) => `${money(b.amount)} on ${day(b.date)}`).join(", ") : `${rows.length} bills, ${money(rows.reduce((n, b) => n + b.amount, 0))}`);
    const cards = [...new Set(bills.covered.map((b) => b.card))].join(", ");
    return (
        <>
            {bills.covered.length > 0 && (
                <p>Card {bills.covered.length === 1 ? "bill" : "bills"} not counted again, because the purchases are on {cards}: {list(bills.covered)}.</p>
            )}
            {bills.covered.filter((b) => b.statement?.missing).map((b) => (
                <p key={b.id} className="insight-warn">
                    The {day(b.statement.to)} statement totals {money(b.statement.due)}, but its entries in the app come to {money(b.statement.found)}.{" "}
                    {money(b.statement.missing)} of it is not in the app.
                </p>
            ))}
            {bills.counted.length > 0 && (
                <p>
                    Card {bills.counted.length === 1 ? "bill" : "bills"} counted as an expense{byBill ? "" : " for now"}: {list(bills.counted)}.{!byBill && ` If you import that card's
                    statement, its purchases can be counted instead.`}
                </p>
            )}
        </>
    );
}
