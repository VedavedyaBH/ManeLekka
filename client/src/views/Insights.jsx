// Insights: the AI's summary of the month (people who run the house) and credit card spending by the month it belongs
// to (everyone). Neither changes any total: the Overview and the Report keep going by the date money moved.
import { useEffect, useState } from "react";
import { api } from "../api.js";
import { Spend, Trend } from "../components/Charts.jsx";
import NewCategories from "../components/NewCategories.jsx";
import OrderItems from "../components/OrderItems.jsx";
import RowMenu from "../components/RowMenu.jsx";
import { credit, day, money, rupees, usedSoFar } from "../format.js";

const monthLong = (m) => new Date(m + "-01").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
/** "2026-12" moved by n months. */
const shift = (m, n) => {
    const d = new Date(m + "-01");
    d.setUTCMonth(d.getUTCMonth() + n);
    return d.toISOString().slice(0, 7);
};

/** Loads a screen's data for the selected org and month; `reload` fetches it again and `error` holds what went wrong. */
function useData(path) {
    const [state, setState] = useState({});
    const [turn, setTurn] = useState(0);
    useEffect(() => {
        let live = true;
        setState((s) => (s.path === path ? s : {})); // another month or org: nothing old on screen
        api(path)
            .then((data) => live && setState({ path, data }))
            .catch((e) => live && setState({ path, error: e.message }));
        return () => (live = false);
    }, [path, turn]);
    return { ...state, reload: () => setTurn((n) => n + 1) };
}

export default function Insights({ ws }) {
    const { data } = ws;
    const [tab, setTab] = useState("summary");
    const show = data.canManage || tab !== "summary" ? tab : "cards"; // the summary is for the people who run the house
    return (
        <>
            <div className="segmented insight-tabs" role="group" aria-label="Show">
                {data.canManage && <button type="button" aria-pressed={show === "summary"} onClick={() => setTab("summary")}>Monthly summary</button>}
                <button type="button" aria-pressed={show === "cards"} onClick={() => setTab("cards")}>Credit cards</button>
                <button type="button" aria-pressed={show === "orders"} onClick={() => setTab("orders")}>Orders</button>
            </div>
            {show === "summary" ? <Summary ws={ws} /> : show === "cards" ? <Cards ws={ws} /> : <Orders ws={ws} />}
        </>
    );
}

// ---- the AI summary -------------------------------------------------------------------------------------------

function Summary({ ws: { sel, month } }) {
    const { data: d, error, reload } = useData(`/orgs/${sel}/insights?month=${month}`);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState("");
    const [used, setUsed] = useState(null); // US dollars the last summary cost (app admins)
    useEffect(() => {
        setMsg("");
        setUsed(null);
    }, [month]);
    if (error) return <p className="error">{error}</p>;
    if (!d) return <section className="card" aria-busy="true"><p>Loading the figures...</p></section>;

    const write = async () => {
        const again = d.summary && !d.early;
        if (again && d.rewritesLeft === 1 && !window.confirm(`You can rewrite the ${monthLong(month)} summary once. Use it now?`)) return;
        // app admins pay for the credit: say what this will cost and what is spent before every one
        if (d.cost && !window.confirm(`This will use about ${credit(d.cost.estimate, d.cost)} of your Claude credit.\n\nAlready used: ${usedSoFar(d.cost)}.\n\nWrite the summary?`)) return;
        setBusy(true);
        setMsg("");
        setUsed(null);
        try {
            const reply = await api(`/orgs/${sel}/insights`, { month });
            setUsed(reply.used ?? null);
        } catch (e) {
            setMsg(e.message);
        }
        setBusy(false);
        reload();
    };
    const working = busy || d.busy;
    const s = d.summary;
    const canWrite = d.ready && d.inRange && d.hasSpending && (!s || d.early || d.rewritesLeft !== 0);
    const writeLabel = !s ? "Write this month's summary" : d.early ? "Update it for the full month" : "Rewrite";
    const left = d.rewritesLeft == null ? "Rewrite it as often as you like." : d.rewritesLeft ? "You can rewrite it once." : "You have used your rewrite for this month.";

    const creditNote = d.cost && (
        <p className="insight-credit" role="status">
            <small>
                {used != null && <b>That summary used {credit(used, d.cost)}. </b>}
                Claude credit used: {usedSoFar(d.cost)}. This covers everyone's summaries, the emailed ones and sorted imports.
            </small>
        </p>
    );

    return (
        <>
            {s ? (
                <section className="card insight">
                    <p className="insight-kicker">{monthLong(month)}{d.early || d.inProgress ? ", so far" : ""}</p>
                    <h2>{s.title}</h2>
                    <p className="insight-lead">{s.headline}</p>
                    <p>{s.story}</p>
                    <div className="insight-foot">
                        <small>
                            Written by AI on {day(d.writtenAt)} from the figures you can see. Check before acting on it.{" "}
                            {d.early ? "The month has ended since, so updating it does not use your rewrite." : left}
                        </small>
                        {canWrite && <button className="ghost" disabled={working} onClick={write}>{working ? "Writing..." : writeLabel}</button>}
                    </div>
                    {creditNote}
                    {msg && <p className="error">{msg}</p>}
                </section>
            ) : (
                <section className="card insight">
                    <h2>What happened in {monthLong(month)}?</h2>
                    <p>
                        {!d.ready
                            ? "AI summaries are not switched on for this app yet. The figures below work without them."
                            : !d.inRange
                              ? "Summaries cover the last 12 months."
                              : !d.hasSpending
                                ? "There is no spending in this month to summarise yet."
                                : "Get a short read on where the money went, what changed and what is worth trying. It also comes with your monthly statement email."}
                    </p>
                    {canWrite && (
                        <>
                            <button disabled={working} onClick={write}>{working ? "Writing, about half a minute..." : writeLabel}</button>
                            <p><small>
                                Sends this house's totals, category names and largest entries' descriptions to Anthropic's Claude, with the names and prices of what you ordered from Amazon, if you imported that. Account names, people's names on
                                accounts and long numbers are left out, but a description can still name a shop or a person.
                            </small></p>
                        </>
                    )}
                    {creditNote}
                    {msg && <p className="error">{msg}</p>}
                </section>
            )}

            {d.movers.length > 0 && (
                <section className="card">
                    <h2>Against your usual month</h2>
                    <p><small>Each category against its average over the earlier months that have it. A month with nothing recorded is left out, not counted as zero.</small></p>
                    <Movers rows={d.movers} />
                </section>
            )}

            {s && (
                <>
                    {s.highlights.length > 0 && (
                        <section className="card">
                            <h2>What stood out</h2>
                            <ul className="insight-list">
                                {s.highlights.map((h, i) => (
                                    <li key={i} className={"tone-" + h.tone}>
                                        <b>{h.title}</b>
                                        <span>{h.detail}</span>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                    {s.tips.length > 0 && (
                        <section className="card">
                            <h2>Worth trying</h2>
                            <ul className="insight-list">
                                {s.tips.map((t, i) => (
                                    <li key={i}>
                                        <b>{t.title}</b>
                                        <span>{t.detail}</span>
                                        {t.saving > 0 && <span className="insight-saving">About {rupees(t.saving)} a month, {rupees(t.saving * 12)} a year</span>}
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                    <section className="card insight-challenge">
                        <h2>Next month's challenge</h2>
                        <p>{s.challenge}</p>
                    </section>
                </>
            )}
        </>
    );
}

/** Bars to the right for spending above the usual level, to the left for below. */
function Movers({ rows }) {
    const max = Math.max(...rows.map((r) => Math.abs(r.change)));
    return (
        <div className="movers">
            {rows.map((r) => (
                <div className="mover" key={r.name}>
                    <span>{r.name}</span>
                    <span className="mover-bar" aria-hidden="true">
                        <i className={r.change > 0 ? "more" : "less"} style={{ width: (Math.abs(r.change) * 50) / max + "%" }} />
                    </span>
                    <b>{rupees(Math.abs(r.change))} {r.change > 0 ? "more" : "less"}</b>
                    <small>{rupees(r.amount)} against {rupees(r.typical)}, the average of {r.months} months</small>
                </div>
            ))}
        </div>
    );
}

// ---- credit cards ---------------------------------------------------------------------------------------------

function Cards({ ws }) {
    const { sel, month } = ws;
    const { data: d, error, reload } = useData(`/orgs/${sel}/cards?month=${month}`);
    const [by, setBy] = useState("spent");
    const [msg, setMsg] = useState("");
    if (error) return <p className="error">{error}</p>;
    if (!d) return <section className="card" aria-busy="true"><p>Loading...</p></section>;

    const now = d.months.at(-1);
    const act = async (path, body, method) => {
        setMsg("");
        try {
            await api(path, body, method);
        } catch (e) {
            setMsg(e.message);
        }
        reload();
        ws.refresh(); // whether a bill counts changes the totals
    };
    if (!d.months.some((m) => m.card) && !d.bills.length && !d.unlisted)
        return (
            <section className="card">
                <h2>Credit cards</h2>
                <p>
                    No credit card spending in these six months. Import your bank statement, your card statement, or both, from the Overview.
                    When both are in, the purchases are counted and the bill that pays for them is not.
                </p>
            </section>
        );
    const wrong = d.bills.filter((b) => b.wrong && b.canEdit);
    const fromBills = now.card - now.purchases;
    return (
        <>
            <section className="card">
                <h2>Credit card spending, {monthLong(month)}</h2>
                <p className="insight-figure">{rupees(now.card)}</p>
                <p>
                    {now.purchases > 0 && `${rupees(now.purchases)} in purchases on ${d.cardAccounts.join(", ")}. `}
                    {fromBills > 0.5 && `${rupees(fromBills)} from card bills whose purchases are not in the app. `}
                    {now.card === 0 && "No card purchases or uncounted bills for this month so far. "}
                    This is part of your expenses, not on top of them.
                </p>
            </section>

            {wrong.length > 0 && (
                <section className="card">
                    <h2>{wrong.length === 1 ? "One card bill needs" : `${wrong.length} card bills need`} correcting</h2>
                    <ul className="insight-list">
                        {wrong.map((b) => (
                            <li key={b.id}>
                                <b>{money(b.amount)}, paid {day(b.date)}</b>
                                <span>
                                    {b.counts
                                        ? `Counted twice: its purchases are already on ${b.card}.`
                                        : "Not counted at all: it is saved as a transfer, but its purchases are not in the app."}
                                </span>
                            </li>
                        ))}
                    </ul>
                    <p><small>These were saved before the app worked this out by itself. Correcting them changes the expenses of the months they were paid in.</small></p>
                    <button type="button" onClick={() => act(`/orgs/${sel}/cards/settle`, { month })}>Correct {wrong.length === 1 ? "it" : "them"}</button>
                </section>
            )}

            <section className="card trend-card">
                <h2>All expenses, six months</h2>
                <div className="segmented" role="group" aria-label="Count card bills by">
                    <button type="button" aria-pressed={by === "spent"} onClick={() => setBy("spent")}>By month of spending</button>
                    <button type="button" aria-pressed={by === "paid"} onClick={() => setBy("paid")}>By payment date</button>
                </div>
                <Trend history={d.months.map((m) => ({ month: m.month, costs: m[by] }))} />
                <p><small>
                    {by === "spent"
                        ? "Each card bill sits in the month it pays for, so a bill paid a few days late does not make one month look cheap and the next expensive."
                        : "Each card bill sits on the day it was paid, as in the Overview and the Report."}
                </small></p>
            </section>

            {d.spend.length > 0 && (
                <section className="card">
                    <h2>What went on the cards</h2>
                    <Spend rows={d.spend} />
                </section>
            )}

            <section className="card">
                <h2>Card bills</h2>
                <p><small>The app works this out by itself: a bill counts only when the purchases it pays for are not in the app.</small></p>
                {msg && <p className="error">{msg}</p>}
                {d.bills.map((b) => <Bill key={b.id} b={b} act={act} />)}
                {!d.bills.length && <p>No card bills to list in these six months.</p>}
                {d.unlisted > 0 && <p><small>{d.unlisted} more on accounts that share only their totals.</small></p>}
            </section>
        </>
    );
}

/** The person's own shop orders of the month, with what each item was filed under. */
function Orders({ ws }) {
    const { sel, month, data: { categories, linked = [], canAddCategory } } = ws;
    const { data: d, error, reload } = useData(`/orgs/${sel}/orders`);
    const [msg, setMsg] = useState("");
    const [draft, setDraft] = useState({}); // item id -> the category the AI suggests or the person chose, until saved
    const [ai, setAi] = useState(null);
    const [refused, setRefused] = useState(() => JSON.parse(localStorage.notPayments || "[]")); // "order payment" pairs answered No
    const [sorted, setSorted] = useState(null); // {done, left, used, ideas, items}
    const [busy, setBusy] = useState("");
    const list = (d?.orders ?? []).filter((o) => o.date.startsWith(month)).map((o) => ({ ...o, items: o.items.map((i) => ({ ...i, saved: i.category, category: draft[i.id] ?? i.category })) }));
    const items = list.flatMap((o) => o.items);
    const others = items.filter((i) => i.category === "Other").slice(0, 500); // the server's limit
    const different = new Set(others.map((i) => i.name.toLowerCase())).size;
    const changes = items.filter((i) => i.category !== i.saved).map((i) => ({ id: i.id, category: i.category }));
    useEffect(() => {
        setDraft({});
        setSorted(null);
        setMsg("");
    }, [month, sel]);
    useEffect(() => {
        if (different) api(`/orgs/${sel}/sort?count=${different}`).then(setAi).catch(() => {});
    }, [sel, different]);
    if (error) return <p className="error">{error}</p>;
    if (!d) return <section className="card" aria-busy="true"><p>Loading your orders...</p></section>;
    const waiting = d.orders.filter((o) => !o.balance && o.items.some((i) => !i.entry)).length;
    const work = async (what, fn) => {
        setBusy(what);
        setMsg("");
        try {
            await fn();
        } catch (e) {
            setMsg(e.message);
        }
        setBusy("");
    };
    const save = () =>
        work("save", async () => {
            await api("/order-items", { changes }, "PATCH");
            reload();
            setSorted(null);
            ws.refresh();
        });
    const sort = () =>
        work("sort", async () => {
            const r = await api(`/orgs/${sel}/sort`, { month, rows: others.map((i) => ({ direction: "out", amount: i.amount, text: i.name })) });
            const found = {};
            others.forEach((i, k) => names.includes(r.categories[k]) && r.categories[k] !== "Other" && (found[i.id] = r.categories[k]));
            setDraft((old) => ({ ...old, ...found }));
            setSorted({ done: Object.keys(found).length, left: others.length - Object.keys(found).length, used: r.used ?? null, ideas: r.ideas ?? [], items: others });
        });
    const maybe = d.orders.filter((o) => o.maybe && !refused.includes(`${o.id} ${o.maybe.id}`)); // over all months
    const refuse = (o) => {
        const next = [...refused, `${o.id} ${o.maybe.id}`].slice(-500);
        localStorage.notPayments = JSON.stringify(next);
        setRefused(next);
    };
    const pay = (o, txnId) =>
        work("pay", async () => {
            await api(`/orders/${o.id}/payment`, { txnId }, "PATCH");
            reload();
            ws.refresh();
        });
    const names = categories.out.filter((n) => !linked.includes(n));
    // the month's total, and how much of it has a payment in the app (only that is in the expenses)
    const sum = (test) => list.reduce((n, o) => n + o.items.filter((i) => test(o, i)).reduce((k, i) => k + i.amount, 0), 0);
    const total = sum(() => true);
    const parts = [
        [sum((o, i) => i.entry), "matched to a payment"],
        [sum((o, i) => !i.entry && !o.balance), "waiting for a payment"],
        [sum((o, i) => !i.entry && o.balance), "paid from Amazon balance"],
    ].filter(([n]) => n > 0).map(([n, what]) => `${money(n)} ${what}`);
    return (
        <>
        {maybe.length > 0 && (
            <section className="card">
                <h2>Is this the payment?</h2>
                <p><small>These amounts are close but not equal, so the app asks first. Your expenses stay the same either way.</small></p>
                {maybe.map((o) => <NearMatch key={o.id} o={o} busy={!!busy} yes={() => pay(o, o.maybe.id)} no={() => refuse(o)} />)}
                {msg && <p className="error">{msg}</p>}
            </section>
        )}
        <section className="card">
            <h2>Amazon orders in {monthLong(month)}</h2>
            {list.length > 0 && (
                <>
                    <p className="insight-figure">{money(total)}</p>
                    <p>{list.length} {list.length === 1 ? "order" : "orders"}{parts.length > 0 && `: ${parts.join(", ")}`}.</p>
                </>
            )}
            <p><small>
                Only you see these. An order divides its payment between the categories of its items; the total stays the same.
                {waiting > 0 && ` ${waiting} ${waiting === 1 ? "order is" : "orders are"} waiting for a payment, over all months. They attach when you import the statement that shows it.`} Your monthly summary uses the ones that are paid.
            </small></p>
            {ai?.ready && others.length > 0 && !sorted && (
                <div className="ai-sort">
                    <button type="button" className="ghost" disabled={!!busy} onClick={sort}>{busy === "sort" ? "Sorting..." : "Sort \"Other\" items with AI"}</button>
                    <p><small>
                        {ai.cost && <><b>Uses about {credit(ai.cost.estimate, ai.cost)} of your Claude credit.</b> Used so far: {usedSoFar(ai.cost)}. </>}
                        Sends the names and prices of {others.length} {others.length === 1 ? "item" : "items"} and your category names to Anthropic's Claude. You check the result before it is saved.
                        {canAddCategory && " Descriptions under Other from the past six months go along, to spot a category worth adding."}
                    </small></p>
                </div>
            )}
            {sorted && (
                <>
                    <p role="status">
                        {sorted.done ? `Found a category for ${sorted.done} ${sorted.done === 1 ? "item" : "items"}. Open the orders to check, then save.` : "None of the names say clearly where they belong."}
                        {sorted.left > 0 && sorted.done > 0 && ` ${sorted.left} stay under Other.`}
                        {sorted.used != null && ai?.cost && <small> That used {credit(sorted.used, ai.cost)}.</small>}
                    </p>
                    <NewCategories ws={ws} ideas={sorted.ideas} use={(idea, name) => setDraft((old) => ({ ...old, ...Object.fromEntries(idea.rows.map((k) => [sorted.items[k].id, name])) }))} />
                </>
            )}
            {msg && <p className="error">{msg}</p>}
            {list.map((o) => {
                const paid = o.items.filter((i) => i.entry), at = paid[0]?.entry;
                const status = o.balance ? "Paid from Amazon balance, not counted" : !at ? "Waiting for its payment, not counted" : `${paid.length < o.items.length ? "Partly paid" : "Paid"} ${day(at.date)} from ${at.account}`;
                return <OrderItems key={o.id} order={o} status={status} off={!at} names={names} set={(i, c) => setDraft((old) => ({ ...old, [i.id]: c }))} undo={o.confirmed ? () => pay(o, null) : null} />;
            })}
            {changes.length > 0 && (
                <div className="form-actions order-save">
                    <button key="save" type="button" disabled={!!busy} onClick={save}>{busy === "save" ? "Saving..." : `Save ${changes.length} ${changes.length === 1 ? "change" : "changes"}`}</button>
                    <button key="cancel" type="button" className="ghost" disabled={!!busy} onClick={() => (setDraft({}), setSorted(null))}>Cancel</button>
                </div>
            )}
            {!list.length && <p>{d.orders.length ? "No orders this month." : "No orders yet. Import Amazon's Order History.csv with Import a statement on the Home tab."}</p>}
        </section>
        </>
    );
}

/** One order beside a payment that nearly equals it, with the difference in words. */
function NearMatch({ o, busy, yes, no }) {
    const p = o.maybe, off = Math.round((p.amount - (p.refund?.amount ?? 0) - o.total) * 100) / 100;
    return (
        <div className="near">
            <p>
                <b>Order of {day(o.date)}, {money(o.total)}</b>
                <small>{o.items[0].name}{o.items.length > 1 && ` and ${o.items.length - 1} more`}</small>
            </p>
            <p>
                <b>Payment of {day(p.date)}, {money(p.amount)}</b>
                <small>
                    {p.account}.{p.refund && ` Amazon refunded ${money(p.refund.amount)} on ${day(p.refund.date)}.`}{" "}
                    {off === 0 ? `${p.refund ? "Together they equal" : "The same as"} the order.` : `${p.refund ? "After that, it is" : "That is"} ${money(Math.abs(off))} ${off < 0 ? "less" : "more"} than the order.`}
                </small>
            </p>
            <div className="form-actions">
                <button key="yes" type="button" disabled={busy} onClick={yes}>Yes, attach it</button>
                <button key="no" type="button" className="ghost" disabled={busy} onClick={no}>No</button>
            </div>
        </div>
    );
}

/** One card bill: what it is and how it counts, in words. Corrections are in its menu. */
function Bill({ b, act }) {
    const path = `/txns/${b.id}/bill`;
    const paid = b.date.slice(0, 7);
    const status = b.counts
        ? `Counted as ${monthLong(b.month)} spending`
        : b.card
          ? `Not counted again: its purchases are on ${b.card}`
          : "Not counted";
    return (
        <div className="bill">
            <span className="bill-what">
                <b>{money(b.amount)}</b>
                <small>Paid {day(b.date)} from {b.account} ({b.holder})</small>
                <span className={b.counts ? "bill-status" : "bill-status off"}>{status}{b.fixed ? " (your choice)" : ""}</span>
                {!b.counts && b.statement && (
                    <small>
                        Pays the {day(b.statement.to)} statement, {money(b.statement.due)} in total.
                        {b.statement.missing > 0 && <b className="bill-gap"> {money(b.statement.missing)} of it is not in the app.</b>}
                    </small>
                )}
            </span>
            {b.canEdit && (
                <RowMenu
                    label={`Correct the ${money(b.amount)} bill`}
                    items={[
                        ...(b.counts ? [-1, 0].map((n) => shift(paid, n)).filter((m) => m !== b.month) : []).map((m) => [
                            `It pays for ${monthLong(m)}`,
                            () => act(path, { month: m === b.guess ? null : m }, "PATCH"),
                        ]),
                        b.counts ? ["Do not count it", () => act(path, { counts: false }, "PATCH")] : ["Count it as an expense", () => act(path, { counts: true }, "PATCH")],
                        b.fixed && ["Let the app decide", () => act(path, { counts: null }, "PATCH")],
                    ]}
                />
            )}
        </div>
    );
}
