// The main screen: headline tiles, charts, the add-entry form, the entries list and contributions.
import { useEffect, useRef, useState, Fragment } from "react";
import Form from "../components/Form.jsx";
import { api } from "../api.js";
import Chat from "../components/Chat.jsx";
import { accountLabel, coveredNote } from "../components/DraftCard.jsx";
import Modal from "../components/Modal.jsx";
import Recategorise from "../components/Recategorise.jsx";
import SortEveryMonth from "../components/SortEveryMonth.jsx";
import ImportStatement from "../components/ImportStatement.jsx";
import { Legend, Trend, Spend } from "../components/Charts.jsx";
import { money, moneyIn, rupees, share, same, day, change } from "../format.js";

/** Square tiles: revenue / expenses / net (depending on what this user may see) and where it went, then the six-month chart. */
const STEPS = [
    ["week", "Weekly", "Cash flow, last eight weeks"],
    ["month", "Monthly", "Cash flow, last six months"],
    ["quarter", "Quarterly", "Cash flow, last six quarters"],
];

/** Income and expense trend, by week, month or quarter. Months come with the overview; the others are fetched. */
function TrendCard({ ws }) {
    const { data, sel, month } = ws;
    const [step, setStep] = useState(() => localStorage.trendStep || "month");
    const [points, setPoints] = useState(null);
    const [error, setError] = useState("");
    useEffect(() => {
        localStorage.trendStep = step;
        if (step === "month") return setPoints(null);
        let live = true;
        setError("");
        api(`/orgs/${sel}/trend?month=${month}&step=${step}&scope=${data.scope}`)
            .then((p) => live && setPoints(p))
            .catch((e) => live && setError(e.message));
        return () => (live = false);
    }, [step, sel, month, data]);
    const series = step === "month" ? data.history : points;
    const owner = (series || data.history).some((h) => h.revenue);
    return (
        <section className="card trend-card">
            <h2>
                {STEPS.find((s) => s[0] === step)[2]} <Legend owner={owner} />
            </h2>
            <div className="segmented" role="group" aria-label="Show the trend by">
                {STEPS.map(([key, label]) => (
                    <button key={key} type="button" aria-pressed={step === key} onClick={() => setStep(key)}>
                        {label}
                    </button>
                ))}
            </div>
            {error ? <p className="error">{error}</p> : series ? <Trend history={series} owner={owner} /> : <div className="chart bone" role="status" aria-label="Loading the chart" />}
        </section>
    );
}

/** The balance sheet in one line, for owners. Opens the Balance sheet screen. */
function BalanceCard({ ws }) {
    const b = ws.data.balance;
    return (
        <section className="card balance-card">
            <div>
                <span className="dim">{ws.data.scope === "mine" ? "Your net assets (book value)" : "Net assets (book value)"}</span>
                <b>{rupees(b.total)}</b>
            </div>
            <div className="balance-parts">
                <span>
                    Cash and bank <b>{rupees(b.cash)}</b>
                </span>
                <span>
                    Investments <b>{rupees(b.assets)}</b>
                </span>
                <span>
                    Borrowings <b>{rupees(b.liabilities)}</b>
                </span>
            </div>
            <button className="ghost" onClick={() => ws.setView("Balance sheet")}>
                Balance sheet
            </button>
        </section>
    );
}

function Tiles({ data, ws }) {
    const mine = data.scope === "mine";
    return (
        <>
        <div className="tiles">
            {(data.owner || data.canIncome || mine) && (
                <div className="card tile stat in">
                    <span>{mine ? "Your income" : data.owner ? "Revenue" : "Your income"}</span>
                    <b>{rupees(data.totals.revenue)}</b>
                    <small>{change(data.history, "revenue")}</small>
                </div>
            )}
            <div className="card tile stat out">
                <span>{mine ? "Your expenses" : data.owner ? "Expenses" : "House expenses"}</span>
                <b>{rupees(data.totals.costs)}</b>
                <small>{change(data.history)}</small>
            </div>
            {(data.owner || mine) && (
                <div className="card tile stat net">
                    <span>{mine ? "Your surplus" : "Net surplus"}</span>
                    <b>{rupees(data.totals.net)}</b>
                    <small>
                        {share(data.totals.net, data.totals.revenue)} of revenue
                    </small>
                </div>
            )}
            <section className="card tile">
                <h2>Where it went</h2>
                <Spend rows={data.spend} />
            </section>
        </div>
        {data.balance && <BalanceCard ws={ws} />}
        <TrendCard ws={ws} />
        </>
    );
}

/** Form for a new income or expense. `kind` is 'in' or 'out'. */
function AddEntry({ ws, kind, close }) {
    const { data, others, send, sel } = ws;
    const usable = data.accounts.filter((a) => a.usable);
    // accounts in another currency: the amount is in the account's currency, converted at that day's rate
    // unless a rate is typed here
    const foreign = [...new Set(usable.map((a) => a.currency).filter((c) => c && c !== data.currency))];
    return (
        <section className="card">
            <h2>Add {kind === "in" ? "income" : "expense"}</h2>
            {usable.length ? (
                <Form
                    key={sel + kind}
                    action="Save"
                    onCancel={close}
                    onSubmit={async (v) => {
                        const reply = await send("/txns", { ...v, direction: kind });
                        close();
                        if (reply.covered) window.alert(coveredNote(reply.covered));
                    }}
                    fields={[
                        [
                            "accountId",
                            "Account",
                            usable.map((a) => [a.id, accountLabel(a, data.currency)]),
                        ],
                        ["date", "Date", null, "date"],
                        ["amount", foreign.length ? "Amount, in the account's currency" : "Amount", null, "number"],
                        ...(foreign.length
                            ? [["rate", `Rate to ${data.currency} for ${foreign.join(" / ")} accounts (blank: that day's rate)`, null, "number"]]
                            : []),
                        ["category", "Category", same(data.categories[kind])],
                        ["note", "Description (optional)"],
                        [
                            "kind",
                            "Type",
                            [
                                [
                                    "normal",
                                    kind === "in" ? "Income" : "Expense",
                                ],
                                ["transfer", "Own transfer"],
                                ["interhouse", "Between houses"],
                            ],
                        ],
                        [
                            "counterOrgId",
                            "Other house",
                            [["", "No other house"], ...others],
                        ],
                    ]}
                />
            ) : (
                <>
                    <p>Add an account in Settings first.</p>
                    <button className="ghost" onClick={close}>
                        Close
                    </button>
                </>
            )}
        </section>
    );
}

const KIND = { normal: null, transfer: "Own transfer", interhouse: "Between houses" };
const longDay = (d) =>
    new Date(d + "T00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** Everything about one entry, in a window. Edit and Delete show only where the server says the user may. */
function EntryDetails({ t, ws, close }) {
    const isIn = t.direction === "in";
    const [editing, setEditing] = useState(false);
    const [category, setCategory] = useState(t.category);
    const [note, setNote] = useState(t.note || "");
    const [date, setDate] = useState(t.date);
    const [accountId, setAccountId] = useState(t.accountId);
    const accounts = ws.data.accounts.filter((a) => a.usable || a.id === t.accountId);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const names = ws.data.categories[t.direction] || [];
    const save = async (e) => {
        e.preventDefault();
        setError("");
        setBusy(true);
        try {
            await ws.send(`/txns/${t.id}`, { date, accountId, category, note }, "PATCH");
            close();
        } catch (err) {
            setError(err.message);
            setBusy(false);
        }
    };
    if (editing)
        return (
            <Modal
                title={`Edit ${isIn ? "income" : "expense"}`}
                onClose={close}
                footer={
                    <>
                        {/* keys: without them React turns the Edit button into Save mid-click and the form saves at once */}
                        <button key="cancel" type="button" className="ghost" onClick={() => setEditing(false)}>
                            Cancel
                        </button>
                        <button key="save" type="submit" form="edit-entry" aria-busy={busy} disabled={busy}>
                            Save
                        </button>
                    </>
                }
            >
                <p className={"entry-amount " + t.direction}>
                    {isIn ? "+" : "-"} {money(t.amount)}
                </p>
                <form id="edit-entry" className="edit-entry" onSubmit={save}>
                    <label>
                        Date
                        <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
                    </label>
                    <label>
                        Account
                        <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                            {!accounts.some((a) => a.id === t.accountId) && <option value={t.accountId}>{t.account}</option>}
                            {accounts.map((a) => (
                                <option key={a.id} value={a.id}>
                                    {a.name} ({a.owner})
                                </option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Category
                        <select value={category} onChange={(e) => setCategory(e.target.value)}>
                            {(names.includes(category) ? names : [category, ...names]).map((n) => (
                                <option key={n}>{n}</option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Description
                        <input value={note} maxLength={200} placeholder="What was it for?" onChange={(e) => setNote(e.target.value)} />
                    </label>
                    {error && <p className="error">{error}</p>}
                </form>
            </Modal>
        );
    const rows = [
        ["Date", longDay(t.date)],
        ["Category", t.split ? t.split.map((s) => `${s.name} ${money(s.amount)}`).join(", ") : t.category || "Other"],
        ["Description", t.note || <span className="dim">No description</span>],
        t.orig && ["In " + t.orig.currency, `${moneyIn(t.orig.amount, t.orig.currency)} at ${t.orig.rate} each`],
        ["Account", `${t.account} (${t.holder})`],
        t.imported && ["Imported", `${t.imported.source || "From a statement"}, on ${day(t.imported.at)}`],
        ["House", t.house],
        t.kind === "interhouse" && ["Other house", t.otherHouse || <span className="dim">Removed</span>],
    ].filter(Boolean);
    return (
        <Modal
            title={isIn ? "Income" : "Expense"}
            onClose={close}
            footer={
                <>
                    {t.canDelete && t.imported && (
                        <button
                            key="delete-import"
                            type="button"
                            className="ghost danger-text"
                            onClick={() =>
                                ws.confirmDo(
                                    `Delete all ${t.imported.count} ${t.imported.count === 1 ? "entry" : "entries"} from this import? Use this if the statement was read wrongly.`,
                                    async () => {
                                        await ws.send(`/imports/${t.imported.id}`, null, "DELETE");
                                        close();
                                    },
                                )
                            }
                        >
                            Delete whole import
                        </button>
                    )}
                    {t.canDelete && (
                        <button key="edit" type="button" className="ghost" onClick={() => setEditing(true)}>
                            Edit
                        </button>
                    )}
                    {t.canDelete && (
                        <button
                            key="delete"
                            type="button"
                            className="ghost danger-text"
                            onClick={() =>
                                ws.confirmDo("Delete this entry?", async () => {
                                    await ws.send(`/txns/${t.id}`, null, "DELETE");
                                    close();
                                })
                            }
                        >
                            Delete
                        </button>
                    )}
                    <button key="close" type="button" onClick={close}>
                        Close
                    </button>
                </>
            }
        >
            <p className={"entry-amount " + t.direction}>
                {isIn ? "+" : "-"} {money(t.amount)}
            </p>
            {KIND[t.kind] && <span className="badge">{KIND[t.kind]}</span>}
            {t.imported && <span className="badge imported">Imported</span>}
            <dl className="entry-facts">
                {rows.map(([k, v]) => (
                    <div key={k}>
                        <dt>{k}</dt>
                        <dd>{v}</dd>
                    </div>
                ))}
            </dl>
            {t.order && (
                <>
                    <h3>What you bought</h3>
                    <ul className="order-list">
                        {t.order.items.map((i) => (
                            <li key={i.id}><span>{i.name}<small>{i.quantity > 1 && `${i.quantity} of these, `}{i.category}</small></span><b>{money(i.amount)}</b></li>
                        ))}
                    </ul>
                    <p className="dim"><small>Only you see the items. Change their categories in Insights, Orders.</small></p>
                </>
            )}
        </Modal>
    );
}

/** This month's entries. Tap (or press Enter on) a row to see all its details. */
const PAGE = 25; // entries per page

/** Page buttons: Previous, a few page numbers around the current one, Next. */
function Pager({ page, pages, setPage, count }) {
    if (pages < 2) return null;
    const near = [...new Set([0, page - 1, page, page + 1, pages - 1])].filter((p) => p >= 0 && p < pages).sort((a, b) => a - b);
    return (
        <nav className="pager" aria-label="Pages of entries">
            <span className="dim pager-count">
                {page * PAGE + 1}–{Math.min(count, (page + 1) * PAGE)} of {count}
            </span>
            <button className="ghost" aria-label="Previous page" disabled={page === 0} onClick={() => setPage(page - 1)}>
                <span aria-hidden="true">‹</span><span className="pager-word"> Previous</span>
            </button>
            {near.map((p, i) => (
                <Fragment key={p}>
                    {i > 0 && p - near[i - 1] > 1 && <span className="dim gap" aria-hidden="true">…</span>}
                    <button className="ghost" aria-current={p === page ? "page" : undefined} onClick={() => setPage(p)}>
                        {p + 1}
                    </button>
                </Fragment>
            ))}
            <button className="ghost" aria-label="Next page" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
                <span className="pager-word">Next </span><span aria-hidden="true">›</span>
            </button>
        </nav>
    );
}

const DIRS = [["all", "All"], ["in", "Income"], ["out", "Expenses"]];

/** True when the entry has every word of the search in its category, description, account or amount. */
function matches(t, words) {
    const hay = [t.category, ...(t.split ?? []).map((s) => s.name), ...(t.order?.items ?? []).map((i) => i.name), t.note, t.account, t.holder, t.imported?.source, String(t.amount), t.orig && String(t.orig.amount)]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
    return words.every((w) => hay.includes(w));
}

const inCategory = (t, name) => (t.split ? t.split.some((s) => s.name === name) : t.category === name);

function Entries({ ws }) {
    const { data } = ws;
    const [open, setOpen] = useState(null);
    const [sorting, setSorting] = useState(null); // the entries being sorted with AI: {from, entries, skipped}
    const [everyMonth, setEveryMonth] = useState(false); // the run over all months is open
    const [page, setPage] = useState(0);
    // filters: direction, one category, and search words; they apply to this month's entries in the browser
    const [dir, setDir] = useState("all");
    const [cat, setCat] = useState("");
    const [q, setQ] = useState("");
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const list = data.entries.filter(
        (t) => (dir === "all" || t.direction === dir) && (!cat || inCategory(t, cat)) && (!words.length || matches(t, words)),
    );
    const cats = [...new Set(data.entries.filter((t) => dir === "all" || t.direction === dir).flatMap((t) => t.split?.map((s) => s.name) ?? [t.category || "Other"]))].sort();
    const filtered = dir !== "all" || !!cat || words.length > 0;
    const pages = Math.ceil(list.length / PAGE);
    useEffect(() => setPage(0), [ws.month, ws.sel, dir, cat, q]);
    const at = Math.min(page, Math.max(0, pages - 1)); // the list can shrink after a delete
    const shown = list.slice(at * PAGE, (at + 1) * PAGE);
    const total = (d) => list.filter((t) => t.direction === d).reduce((s, t) => s + t.amount, 0);
    // Sort with AI works on what the filters show: the chosen category, or "Other" when none is chosen
    const from = cat || "Other";
    const toSort = list.filter((t) => t.canDelete && !t.split && (t.category || "Other") === from);
    // sorting every month covers the entries this person may change
    const canSortAll = data.ai && data.canAdd && data.accounts.some((a) => a.usable);
    const startSort = () => {
        const entries = toSort.filter((t) => t.note?.trim());
        setSorting({ from, entries, skipped: toSort.length - entries.length });
    };
    const turn = (p) => {
        setPage(p);
        document.getElementById("entries")?.scrollIntoView({ block: "start", behavior: "smooth" });
    };
    return (
        <section className="card" id="entries">
            <h2>Income and expenses</h2>
            {data.entries.length > 0 && (
                <div className="entry-filters">
                    <div className="segmented" role="group" aria-label="Show">
                        {DIRS.map(([v, label]) => (
                            <button key={v} type="button" aria-pressed={dir === v} onClick={() => (setDir(v), setCat(""))}>
                                {label}
                            </button>
                        ))}
                    </div>
                    <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">
                        <option value="">All categories</option>
                        {cats.map((c) => (
                            <option key={c}>{c}</option>
                        ))}
                    </select>
                    <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search descriptions" aria-label="Search entries" />
                    {filtered && (
                        <p className="dim filter-sum">
                            {list.length} of {data.entries.length} entries
                            {dir !== "out" && total("in") > 0 && <> · income {money(total("in"))}</>}
                            {dir !== "in" && total("out") > 0 && <> · expenses {money(total("out"))}</>}
                            {" "}
                            <button type="button" className="link" onClick={() => (setDir("all"), setCat(""), setQ(""))}>
                                Clear
                            </button>
                        </p>
                    )}
                </div>
            )}
            {(toSort.length > 0 || canSortAll) && (
                <div className="recat-start">
                    {toSort.length > 0 && <button type="button" className="ghost" onClick={startSort}>Sort "{from}" with AI</button>}
                    {canSortAll && <button type="button" className="ghost" onClick={() => setEveryMonth(true)}>Sort every month</button>}
                    {toSort.length > 0 && <small className="dim">{toSort.length} {toSort.length === 1 ? "entry" : "entries"} under {from} this month. You check the new categories first.</small>}
                </div>
            )}
            {everyMonth && <SortEveryMonth ws={ws} close={() => setEveryMonth(false)} />}
            {list.length ? (
                <>
                <div className="scroll">
                    <table className="entries">
                        <thead>
                            <tr>
                                <th>Date</th>
                                <th className="left">Category and description</th>
                                <th>Account</th>
                                <th>Income</th>
                                <th>Expense</th>
                                <th aria-label="Details"></th>
                            </tr>
                        </thead>
                        <tbody>
                            {shown.map((t) => (
                                <tr
                                    key={t.id}
                                    tabIndex={0}
                                    aria-label={`${t.direction === "in" ? "Income" : "Expense"} ${money(t.amount)}, ${t.category}, ${day(t.date)}. Show details`}
                                    onClick={() => setOpen(t)}
                                    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setOpen(t))}
                                >
                                    <td>{day(t.date)}</td>
                                    <td className="left">
                                        {t.split ? t.split.map((s) => s.name).join(", ") : t.category}
                                        {t.imported && <span className="badge imported" title={t.imported.source || "From a statement"}>Imported</span>}
                                        {(ws.data.linked || []).includes(t.category) && (
                                            <span className="badge imported" title="Moves money on the balance sheet. Not counted as income or expense.">
                                                Balance sheet
                                            </span>
                                        )}
                                        {t.note && <small className="note-line">{t.note}</small>}
                                    </td>
                                    <td>{t.account}</td>
                                    <td>{t.direction === "in" && <Amount t={t} />}</td>
                                    <td>{t.direction === "out" && <Amount t={t} />}</td>
                                    <td className="chev" aria-hidden="true">
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M9 6l6 6-6 6" />
                                        </svg>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <Pager page={at} pages={pages} setPage={turn} count={list.length} />
                </>
            ) : (
                <p>{data.entries.length ? "No entries match these filters." : "No entries to show for this month."}</p>
            )}
            {sorting && <Recategorise ws={ws} {...sorting} close={() => setSorting(null)} />}
            {open && <EntryDetails t={open} ws={ws} close={() => setOpen(null)} />}
        </section>
    );
}

/** The home-currency amount, with the bank's own amount under it for an account in another currency. */
const Amount = ({ t }) => (
    <>
        {money(t.amount)}
        {t.orig && <small className="orig">{moneyIn(t.orig.amount, t.orig.currency)}</small>}
    </>
);

/** Each person's income and expense for the month and their share of the total. */
function Contributions({ data }) {
    if (!data.people.length) return null;
    return (
        <section className="card">
            <h2>Contributions by person</h2>
            <div className="scroll">
                <table>
                    <thead>
                        <tr>
                            <th>Person</th>
                            {data.owner && (
                                <>
                                    <th>Income</th>
                                    <th>Share</th>
                                </>
                            )}
                            <th>Expense</th>
                            <th>Share</th>
                        </tr>
                    </thead>
                    <tbody>
                        {data.people.map((x, i) => (
                            <tr key={i}>
                                <td>{x.name}</td>
                                {data.owner && (
                                    <>
                                        <td>{money(x.income)}</td>
                                        <td>
                                            {share(
                                                x.income,
                                                data.totals.revenue,
                                            )}
                                        </td>
                                    </>
                                )}
                                <td>{money(x.expense)}</td>
                                <td>{share(x.expense, data.totals.costs)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );
}

/** Points new people to Getting started until they open it or dismiss this. */
function GuideHint({ ws }) {
    const [hidden, setHidden] = useState(() => !!localStorage.guideSeen);
    if (hidden) return null;
    const close = () => {
        localStorage.guideSeen = "1";
        setHidden(true);
    };
    return (
        <section className="card hint">
            <p>
                <b>New to ManeLekka?</b> Getting started shows how to add houses and bank accounts, bring in family
                members, and share with another family.
            </p>
            <p className="actions">
                <button
                    onClick={() => {
                        close();
                        ws.setView("Guide");
                    }}
                >
                    Open Getting started
                </button>{" "}
                <button className="ghost" onClick={close}>
                    Not now
                </button>
            </p>
        </section>
    );
}

export default function Overview({ ws }) {
    const { data, shared } = ws;
    const [adding, setAdding] = useState(""); // '', 'in' or 'out': which form is open
    return (
        <>
            {!data.canAdd && (
                <p>
                    View only: {data.owner ? "expenses and income" : "expenses"}{" "}
                    of this house.
                </p>
            )}
            <GuideHint ws={ws} />
            <Chat ws={ws} />
            {data.canAdd && (
                <div className="add-row">
                    {data.canIncome && (
                        <button className="add in" onClick={() => setAdding("in")}>
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M12 5v14M5 12h14" />
                            </svg>
                            Add income
                        </button>
                    )}
                    <button className="add out" onClick={() => setAdding("out")}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                            <path d="M5 12h14" />
                        </svg>
                        Add expense
                    </button>
                    <button className="add import" onClick={() => setAdding("import")}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                            <path d="M14 3v5h5M12 18v-6M9 15l3-3 3 3" />
                        </svg>
                        Import a statement
                    </button>
                </div>
            )}
            {adding === "import" ? (
                <ImportStatement ws={ws} close={() => setAdding("")} />
            ) : (
                adding && <AddEntry ws={ws} kind={adding} close={() => setAdding("")} />
            )}
            <Tiles data={data} ws={ws} />
            <Entries ws={ws} />
            <Contributions data={data} />
            {shared.map((s) => (
                <p key={s.id}>
                    {s.name}: revenue {money(s.revenue)}, costs {money(s.costs)}
                    , net {money(s.net)}
                </p>
            ))}
        </>
    );
}
