// Insights: the AI's summary of the month (people who run the house) and credit card spending by the month it belongs
// to (everyone). Neither changes any total: the Overview and the Report keep going by the date money moved.
import { useEffect, useState } from "react";
import { api } from "../api.js";
import { Spend, Trend } from "../components/Charts.jsx";
import { day, money, moneyIn, rupees } from "../format.js";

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
    const show = data.canManage ? tab : "cards"; // the summary is for the people who run the house
    return (
        <>
            {data.canManage && (
                <div className="segmented insight-tabs" role="group" aria-label="Show">
                    <button type="button" aria-pressed={show === "summary"} onClick={() => setTab("summary")}>Monthly summary</button>
                    <button type="button" aria-pressed={show === "cards"} onClick={() => setTab("cards")}>Credit cards</button>
                </div>
            )}
            {show === "summary" ? <Summary ws={ws} /> : <Cards ws={ws} />}
        </>
    );
}

/** US dollars as Claude bills them, with the family's currency next to it: "$0.06 (about ₹5)". */
const credit = (usd, c) => {
    const dollars = "$" + usd.toFixed(usd > 0 && usd < 0.1 ? 3 : 2);
    return c.rate && c.currency !== "USD" ? `${dollars} (about ${moneyIn(Math.round(usd * c.rate * 100) / 100, c.currency)})` : dollars;
};
const count = (n) => `${n} ${n === 1 ? "summary" : "summaries"}`;
const usedSoFar = (c) => !c.total.count ? "nothing yet" : `${credit(c.month.cost, c)} this month for ${count(c.month.count)}, ${credit(c.total.cost, c)} in all`;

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
                Claude credit used: {usedSoFar(d.cost)}. This covers everyone's summaries and the emailed ones.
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
                                Sends this house's totals, category names and largest entries' descriptions to Anthropic's Claude. Account names, people's names on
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
                    <p><small>Each category against its average in the months before. Card bills count in the month they pay for.</small></p>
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
                    <small>{rupees(r.amount)} against {rupees(r.typical)}</small>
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
    const forNow = d.bills.filter((b) => b.month === month);
    const change = async (b, body) => {
        setMsg("");
        try {
            await api(`/txns/${b.id}/bill`, body, "PATCH");
        } catch (e) {
            setMsg(e.message);
        }
        reload();
    };
    if (!d.months.some((m) => m.card) && !d.bills.length && !d.unlisted)
        return (
            <section className="card">
                <h2>Credit cards</h2>
                <p>No credit card spending in these six months. There are two ways to track it:</p>
                <ul className="insight-list">
                    <li><b>Only the bill</b><span>Add the payment as an expense in the category Credit card bill. It is counted here in the month whose spending it pays, even if you pay early next month.</span></li>
                    <li><b>Every purchase</b><span>Add the card as an account of type Credit card in Settings and import its statement. Mark the bill payment as a transfer, so nothing counts twice.</span></li>
                </ul>
            </section>
        );
    return (
        <>
            <section className="card">
                <h2>Credit card spending, {monthLong(month)}</h2>
                <p className="insight-figure">{rupees(now.card)}</p>
                <p>
                    {now.purchases > 0 && `${rupees(now.purchases)} in purchases on ${d.cardAccounts.join(", ")}. `}
                    {now.card - now.purchases > 0.5 && `${rupees(now.card - now.purchases)} from card bills that pay for this month. `}
                    {now.card === 0 && "Nothing yet. If the bill is still to come, it will be counted here when you add it. "}
                    This is part of your expenses, not on top of them.
                </p>
                {d.twice && (
                    <p className="insight-warn">
                        This month has {rupees(d.twice.purchases)} of card purchases and {rupees(d.twice.bills)} of card bills, both counted as
                        expenses. If the bill pays for those purchases, mark it below as a transfer so it is not counted twice.
                    </p>
                )}
                {d.missing > 0 && (
                    <p className="insight-warn">
                        {rupees(d.missing)} of card bills for this month are recorded as transfers and no card purchases are entered, so this
                        spending is in none of your totals. Import the card statement, or count the bill as an expense below.
                    </p>
                )}
            </section>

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
                <p><small>
                    A bill paid by the 15th is taken to pay for the month before, a later one for its own month. Change the month if that is wrong.
                    Changing it never alters the Overview or the Report.
                </small></p>
                {msg && <p className="error">{msg}</p>}
                {d.bills.map((b) => (
                    <div className="bill" key={b.id}>
                        <span className="bill-what">
                            <b>{money(b.amount)}</b>
                            <small>Paid {day(b.date)} from {b.account} ({b.holder}). {b.note}</small>
                        </span>
                        <label>
                            <small>Pays for</small>
                            <select value={b.month} disabled={!b.canEdit} onChange={(e) => change(b, { month: e.target.value === b.guess ? null : e.target.value })}>
                                {[-2, -1, 0, 1, 2].map((n) => shift(b.date.slice(0, 7), n)).map((m) => <option key={m} value={m}>{monthLong(m)}</option>)}
                            </select>
                        </label>
                        <label>
                            <small>Counts as</small>
                            <select
                                value={b.counts ? "expense" : "transfer"}
                                disabled={!b.canEdit}
                                onChange={(e) => {
                                    const counts = e.target.value === "expense";
                                    // unlike the month, this one does change the totals
                                    if (window.confirm(counts
                                        ? `Count this bill as an expense? Expenses for ${monthLong(b.date.slice(0, 7))} go up by ${money(b.amount)} everywhere.`
                                        : `Record this bill as a transfer? Expenses for ${monthLong(b.date.slice(0, 7))} go down by ${money(b.amount)} everywhere.`))
                                        change(b, { counts }).then(ws.refresh);
                                }}
                            >
                                <option value="expense">Expense</option>
                                <option value="transfer">Transfer</option>
                            </select>
                        </label>
                    </div>
                ))}
                {!d.bills.length && <p>No card bills to list in these six months.</p>}
                {d.unlisted > 0 && <p><small>{d.unlisted} more on accounts that share only their totals.</small></p>}
                {forNow.length === 0 && d.bills.length > 0 && now.purchases === 0 && <p><small>None of these pays for {monthLong(month)}.</small></p>}
            </section>
        </>
    );
}
