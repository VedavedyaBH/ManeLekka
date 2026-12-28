// Import Amazon orders: the file was read on this device (statement/orders.js). Each order is matched to its payment in the
// app and divides it between the categories of its items, so nothing is added to the expenses, unless the person asks
// for that for orders without a payment. "Sort with AI" is optional and sends item names.
import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { credit, day, money, usedSoFar } from "../format.js";
import NewCategories from "./NewCategories.jsx";
import OrderItems from "./OrderItems.jsx";

const START = "2026-01-01"; // older orders are left out unless the person picks an earlier day
const MAX_SORT = 500; // the server's limit
const FOOD = /^fresh |\b(curd|milk|paneer|butter|ghee|atta|dal|rice|vegetables?|fruits?|coconut|eggs?|bread|masala|biscuits?)\b/i;
const orders = (n) => `${n} ${n === 1 ? "order" : "orders"}`;

/** Amazon's department, or plain words in the name, when the family has that category; else Shopping, else Other. */
function guess(i, names) {
    const has = (n) => names.find((x) => x.toLowerCase() === n);
    const known = /grocery/i.test(i.department) || (/not available|^$/i.test(i.department) && FOOD.test(i.name)) ? has("groceries") : /recharge/i.test(i.name) ? has("utilities") : null;
    return known ?? has("shopping") ?? has("other") ?? names[0];
}

export default function ImportOrders({ ws, file, close }) {
    const { data, sel } = ws;
    const names = data.categories.out.filter((n) => !(data.linked || []).includes(n));
    const accounts = data.accounts.filter((a) => a.canSetBalance && a.currency === data.currency); // their own or joint
    const [from, setFrom] = useState(START);
    const [chosen, setChosen] = useState({}); // item name -> category: the same product goes to the same place
    const [state, setState] = useState(null); // {known: Set, matched: Map(number -> {date, account})}
    const [rest, setRest] = useState("list");
    const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
    const [ai, setAi] = useState(null);
    const [sorted, setSorted] = useState(null); // {done, left, used, ideas, names}
    const [busy, setBusy] = useState("");
    const [error, setError] = useState("");
    const [result, setResult] = useState(null);

    const all = useMemo(() => file.orders.filter((o) => o.date >= from), [file, from]);
    const list = all
        .filter((o) => !state?.known.has(o.number))
        .map((o) => ({ ...o, items: o.items.map((i, id) => ({ ...i, id, category: chosen[i.name] ?? guess(i, names) })) }));
    const products = [...new Map(list.flatMap((o) => o.items).map((i) => [i.name, i])).values()];
    const waiting = list.filter((o) => !o.balance && !state?.matched.has(o.number));
    const matched = list.filter((o) => state?.matched.has(o.number)).length;
    const paidByBalance = list.filter((o) => o.balance).length;
    const slim = (rows) => rows.map(({ number, date, until, balance, items }) => ({ number, date, until, balance, items: items.map(({ name, quantity, amount, part, category }) => ({ name, quantity, amount, part, category })) }));

    useEffect(() => {
        let live = true;
        setState(null);
        setError("");
        if (!all.length) return;
        api(`/orgs/${sel}/orders/check`, { orders: slim(all) })
            .then((r) => live && setState({ known: new Set(r.known), matched: new Map(r.matched.map((m) => [m.number, m])) }))
            .catch((e) => live && setError(e.message));
        return () => (live = false);
    }, [all, sel]);
    const count = Math.min(products.length, MAX_SORT);
    useEffect(() => {
        if (state && count) api(`/orgs/${sel}/sort?count=${count}`).then(setAi).catch(() => {});
    }, [state, count, sel]);

    async function sort() {
        const batch = products.slice(0, MAX_SORT);
        setBusy("sort");
        setError("");
        try {
            const r = await api(`/orgs/${sel}/sort`, { rows: batch.map((i) => ({ direction: "out", amount: i.amount, text: i.name })) });
            const found = {};
            batch.forEach((i, k) => names.includes(r.categories[k]) && !(i.name in chosen) && (found[i.name] = r.categories[k]));
            setChosen((c) => ({ ...found, ...c }));
            setSorted({ done: r.categories.filter(Boolean).length, left: r.categories.filter((c) => !c).length, used: r.used ?? null, ideas: r.ideas ?? [], names: batch.map((i) => i.name) });
        } catch (e) {
            setError(e.message);
        }
        setBusy("");
    }
    async function save() {
        setBusy("save");
        setError("");
        try {
            setResult(await ws.send(`/orgs/${sel}/orders`, { orders: slim(list), rest, accountId: rest === "expense" ? accountId : undefined }));
        } catch (e) {
            setError(e.message);
        }
        setBusy("");
    }
    async function undo() {
        setBusy("undo");
        try {
            await ws.send(`/orders/imports/${result.batch}`, null, "DELETE");
            setResult({ ...result, undone: true });
        } catch (e) {
            setError(e.message);
        }
        setBusy("");
    }

    if (result)
        return (
            <div className="card import">
                <h2>Amazon orders</h2>
                {result.undone ? <p role="status">Removed the {orders(result.saved)} this import added.</p> : (
                    <>
                        <p role="status">Saved {orders(result.saved)}. {result.matched} found {result.matched === 1 ? "its" : "their"} payment and now {result.matched === 1 ? "divides" : "divide"} it by category.</p>
                        {result.added > 0 && <p>{result.added} added as {result.added === 1 ? "an expense" : "expenses"}.</p>}
                        {result.waiting > 0 && <p>{result.waiting} {result.waiting === 1 ? "waits" : "wait"} for a payment and {result.waiting === 1 ? "is" : "are"} not counted. Import the bank or card statement that shows it and they attach by themselves.</p>}
                        {result.maybe > 0 && <p><b>{result.maybe} of those {result.maybe === 1 ? "has" : "have"} a payment that nearly fits.</b> Confirm {result.maybe === 1 ? "it" : "them"} in Insights, Orders.</p>}
                        {result.balance > 0 && <p>{result.balance} paid from Amazon balance, not counted: adding money to it was the expense.</p>}
                        <p className="dim">See them in Insights, Orders. Only you can.</p>
                    </>
                )}
                {error && <p className="error">{error}</p>}
                <div className="form-actions">
                    <button key="done" type="button" onClick={close}>Done</button>
                    {result.batch && !result.undone && <button key="undo" type="button" className="ghost danger-text" disabled={!!busy} onClick={undo}>Undo this import</button>}
                </div>
            </div>
        );
    return (
        <div className="card import">
            <h2>Amazon orders</h2>
            <p>The file was read on this device. Only order numbers, dates, item names and prices are saved, never your addresses or card numbers. Only you will see the items.</p>
            <label className="orders-from">Orders since<input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
            {!all.length ? <p>No orders since then.</p> : !state ? !error && <p className="dim">Looking for their payments...</p> : !list.length ? <p>All {orders(all.length)} are in the app already.</p> : (
                <>
                    <p role="status">
                        <b>{orders(list.length)}, {money(list.reduce((n, o) => n + o.total, 0))}.</b> {matched} {matched === 1 ? "has its" : "have their"} payment in the app
                        {waiting.length > 0 && `, ${waiting.length} ${waiting.length === 1 ? "does" : "do"} not`}{paidByBalance > 0 && `, ${paidByBalance} paid from Amazon balance`}.
                        {all.length > list.length && ` ${all.length - list.length} more ${all.length - list.length === 1 ? "is" : "are"} in the app already.`}
                    </p>
                    {matched > 0 && <p className="dim">Those payments are divided between the categories of their items. Your totals stay the same.</p>}
                    {waiting.length > 0 && (
                        <fieldset className="card-count">
                            <legend>{waiting.length === 1 ? "What about the one without a payment?" : `What about the ${waiting.length} without a payment?`}</legend>
                            <label>
                                <input type="radio" name="order-rest" checked={rest === "list"} onChange={() => setRest("list")} />
                                <span><b>Only list {waiting.length === 1 ? "it" : "them"} (recommended)</b><small>Not counted for now. {waiting.length === 1 ? "It attaches by itself" : "They attach by themselves"} when you import the statement that shows the payment.</small></span>
                            </label>
                            {accounts.length > 0 && (
                                <label>
                                    <input type="radio" name="order-rest" checked={rest === "expense"} onChange={() => setRest("expense")} />
                                    <span><b>Add {waiting.length === 1 ? "it as an expense" : "them as expenses"}</b><small>For payments you will never import. If one is already in the app under another name, it would count twice.</small></span>
                                </label>
                            )}
                            {rest === "expense" && (
                                <select aria-label="Account they were paid from" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                                    {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.owner})</option>)}
                                </select>
                            )}
                        </fieldset>
                    )}
                    {ai?.ready && !sorted && (
                        <div className="ai-sort">
                            <button type="button" className="ghost" disabled={!!busy} onClick={sort}>{busy === "sort" ? "Sorting..." : "Sort items with AI"}</button>
                            <p className="dim"><small>
                                {ai.cost && <><b>Uses about {credit(ai.cost.estimate, ai.cost)} of your Claude credit.</b> Used so far: {usedSoFar(ai.cost)}. </>}
                                Sends {count} item names, their prices and your category names to Anthropic's Claude.{products.length > MAX_SORT && ` There are ${products.length} items, so this takes the first ${MAX_SORT}.`}
                                {data.canAddCategory && " Descriptions under Other from the past six months go along, to spot a category worth adding."}
                            </small></p>
                        </div>
                    )}
                    {sorted && (
                        <>
                            <p role="status">Sorted {sorted.done} items.{sorted.left > 0 && ` ${sorted.left} were not clear, so check those.`}{sorted.used != null && ai?.cost && <small className="dim"> That used {credit(sorted.used, ai.cost)}.</small>}</p>
                            <NewCategories ws={ws} ideas={sorted.ideas} use={(idea, name) => setChosen((c) => ({ ...c, ...Object.fromEntries(idea.rows.map((k) => [sorted.names[k], name])) }))} />
                        </>
                    )}
                    <p className="dim"><small>Open an order to check or change its categories. A change applies to that product everywhere.</small></p>
                    {list.map((o) => {
                        const m = state.matched.get(o.number);
                        return <OrderItems key={o.number} order={o} off={!m} status={o.balance ? "Paid from Amazon balance" : m ? `Payment of ${day(m.date)}, ${m.account}` : "No payment found"} names={names} set={(i, c) => setChosen((old) => ({ ...old, [i.name]: c }))} />;
                    })}
                </>
            )}
            {error && <p className="error">{error}</p>}
            <div className="form-actions">
                {state && list.length > 0 && <button key="save" type="button" disabled={!!busy || (rest === "expense" && !accountId)} onClick={save}>{busy === "save" ? "Saving..." : `Save ${orders(list.length)}`}</button>}
                <button key="cancel" type="button" className="ghost" onClick={close}>Cancel</button>
            </div>
        </div>
    );
}
