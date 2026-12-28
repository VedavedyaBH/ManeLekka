// The Balance sheet: what the selected house (or the whole family) owns and owes, laid out like a company's.
//   Cash and bank  = each account's starting balance + all income - all expenses recorded so far
//   Investments    = their starting value + what was put in through their category - what came out
//   Borrowings     = the amount owed at the start - repayments in their category + new borrowing
//   Net assets (book value) = cash and bank + investments - borrowings
// The figures come from the server (netWorthService); this screen only lays them out and edits the inputs.
import { Loading } from "../components/Loading.jsx";
import Form from "../components/Form.jsx";
import RowMenu from "../components/RowMenu.jsx";
import { day, money, moneyIn, rupees, homeCurrency } from "../format.js";
import { useEffect, useRef, useState } from "react";

const TYPE = {
    asset: { title: "Investments", one: "investment", an: "an investment", value: "Current value" },
    liability: { title: "Borrowings", one: "loan", an: "a loan", value: "Amount owed" },
};
const DEFAULT_CATEGORY = { asset: "Investments", liability: "Loan payment" };

/** What the entries in a category have moved so far on this sheet: paid in (out) minus taken back (in). */
const moved = (sheet, category) => {
    const f = sheet.flows?.[category];
    return f ? f.out - f.in : 0;
};

/** One investment or loan: its figures, and (for house owners) a menu to edit or delete it. */
function HoldingRow({ h, ws, categories }) {
    const [editing, setEditing] = useState(false);
    const t = TYPE[h.type];
    if (editing)
        return (
            <div className="sheet-edit">
                <Form
                    action="Save"
                    onCancel={() => setEditing(false)}
                    onSubmit={async (v) => {
                        // asked as today's figure; stored as the starting figure the entries build on
                        const now = Number(v.value);
                        const opening = v.value === "" ? "" : h.type === "asset" ? now - h.paid : now + h.paid;
                        await ws.send(`/holdings/${h.id}`, { name: v.name, category: v.category, opening }, "PATCH");
                        setEditing(false);
                    }}
                    fields={[
                        ["name", "Name", null, "text", h.name],
                        ["value", t.value + " today", null, "number", h.value],
                        ["category", "Linked category", [["", "No linked category"], ...categories.map((c) => [c, c])], null, h.category || ""],
                    ]}
                />
            </div>
        );
    return (
        <div className="sheet-row">
            <div>
                <b>{h.name}</b>
                <small>
                    {h.category ? `Linked to ${h.category}` : "No linked category"} · started at {rupees(h.opening)}
                    {h.paid ? `, ${h.type === "asset" ? "added" : "repaid"} ${rupees(h.paid)} through entries` : ""}
                    {h.house ? ` · ${h.house}` : ""}
                </small>
            </div>
            <span className="sheet-amt">{money(h.value)}</span>
            {h.canEdit && (
                <RowMenu
                    label={`Actions for ${h.name}`}
                    items={[
                        ["Edit", () => setEditing(true)],
                        [
                            "Delete",
                            () =>
                                ws.confirmDo(`Remove ${h.name} from the balance sheet? Its entries stay.`, () =>
                                    ws.send(`/holdings/${h.id}`, null, "DELETE"),
                                ),
                            true,
                        ],
                    ]}
                />
            )}
        </div>
    );
}

/** Asks for today's value and stores the starting value the category's entries build on, so they count once. */
function AddHolding({ type, ws, sheet, category, onDone }) {
    const t = TYPE[type];
    const fallback = sheet.categories.includes(DEFAULT_CATEGORY[type]) ? DEFAULT_CATEGORY[type] : "";
    return (
        <>
            <Form
                toggle={onDone ? undefined : `Add ${t.an}`}
                onCancel={onDone}
                action="Add"
                onSubmit={async (v) => {
                    const now = Number(v.value);
                    const net = moved(sheet, v.category);
                    const opening = v.value === "" ? "" : type === "asset" ? now - net : now + net;
                    await ws.send(`/orgs/${ws.sel}/holdings`, { name: v.name, category: v.category, opening, type, scope: sheet.scope });
                    onDone?.();
                }}
                fields={[
                    ["name", type === "asset" ? "Name, like Mutual funds" : "Name, like Home loan"],
                    ["value", t.value + " today", null, "number"],
                    [
                        "category",
                        "Linked category",
                        [["", "No linked category"], ...sheet.categories.map((c) => [c, c])],
                        null,
                        category ?? fallback,
                    ],
                ]}
            />
            {onDone && (
                <p className="dim small-print">
                    {type === "asset" ? "Enter what it is worth today." : "Enter what you owe today."} The entries already in
                    its category are part of that figure, so they are not added again.
                </p>
            )}
        </>
    );
}

function HoldingsCard({ type, ws, sheet, prefill, setPrefill }) {
    const t = TYPE[type];
    const ref = useRef(null);
    const open = prefill?.type === type;
    useEffect(() => {
        if (open) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, [open]);
    const list = sheet.holdings.filter((h) => h.type === type);
    const total = type === "asset" ? sheet.assets : sheet.liabilities;
    return (
        <section className="card">
            <h2>
                {t.title} <span className="sheet-total">{money(total)}</span>
            </h2>
            {list.length ? (
                list.map((h) => <HoldingRow key={h.id} h={h} ws={ws} categories={sheet.categories} />)
            ) : (
                <p className="dim">
                    {type === "asset"
                        ? "None yet. Add mutual funds, shares, fixed deposits, gold or property, and link each to the category you use when you put money in."
                        : "None yet. Add a home, car or personal loan, and link it to the category you use for its repayments."}
                </p>
            )}
            {sheet.canManage && (
                <div ref={ref}>
                    {open ? (
                        <AddHolding key={prefill.category} type={type} ws={ws} sheet={sheet} category={prefill.category} onDone={() => setPrefill(null)} />
                    ) : (
                        <AddHolding type={type} ws={ws} sheet={sheet} />
                    )}
                </div>
            )}
        </section>
    );
}

/** Investment- or loan-like categories whose entries no investment or loan is linked to yet. */
function Unlinked({ sheet, onLink }) {
    if (!sheet.unlinked?.length) return null;
    return (
        <section className="card sheet-unlinked">
            <h2>Not on the balance sheet yet</h2>
            {sheet.unlinked.map((u) => {
                const net = u.out - u.in;
                const t = TYPE[u.type];
                return (
                    <div className="sheet-row" key={u.category}>
                        <div>
                            <b>{u.category}</b>
                            <small>
                                {u.count} {u.count === 1 ? "entry" : "entries"}, {rupees(Math.abs(net))}{" "}
                                {net >= 0 ? (u.type === "asset" ? "put in" : "repaid") : "taken out"}. No {t.one} is linked to
                                this category, so {u.count === 1 ? "it counts" : "they count"} as {net >= 0 ? "expenses" : "income"}.
                            </small>
                        </div>
                        {sheet.canManage && (
                            <button type="button" className="ghost" onClick={() => onLink(u)}>
                                Add {t.an}
                            </button>
                        )}
                    </div>
                );
            })}
            {!sheet.canManage && <p className="dim small-print">A house owner can link these on the house's balance sheet.</p>}
        </section>
    );
}

export default function BalanceSheet({ ws }) {
    const { sheet } = ws;
    const [prefill, setPrefill] = useState(null);
    if (!sheet) return <Loading label="Loading the balance sheet" lines={6} />;
    const mine = sheet.scope === "mine";
    return (
        <>
            <section className="card sheet-head">
                <span>{mine ? "Your net assets (book value)" : "Net assets (book value)"}</span>
                <b className={sheet.total < 0 ? "neg" : ""}>{money(sheet.total)}</b>
                <div className="sheet-sum">
                    <span>
                        Cash and bank <b>{rupees(sheet.cash)}</b>
                    </span>
                    <span>+</span>
                    <span>
                        Investments <b>{rupees(sheet.assets)}</b>
                    </span>
                    <span>−</span>
                    <span>
                        Borrowings <b>{rupees(sheet.liabilities)}</b>
                    </span>
                </div>
            </section>

            <section className="card">
                <h2>
                    Cash and bank <span className="sheet-total">{money(sheet.cash)}</span>
                </h2>
                <p className="dim">
                    What each account holds: the closing balance of its latest imported statement (or the starting balance you
                    set), plus every entry since. Income {rupees(sheet.earned)} and expenses {rupees(sheet.spent)} recorded so far.
                </p>
                {sheet.accounts.map((a) => {
                    // an account in another currency: its own balance, and what that is worth at today's rate
                    const foreign = a.currency && a.currency !== homeCurrency();
                    const own = (n) => (foreign ? moneyIn(n, a.currency) : rupees(n));
                    return (
                    <div className="sheet-row" key={a.id}>
                        <div>
                            <b>{a.name}</b>
                            <small>
                                {a.owner} ·{" "}
                                {a.statement
                                    ? `matches its statement of ${day(a.statement)}, plus entries since`
                                    : `starting balance ${own(a.opening)}, plus entries`}
                                {foreign && ` · ${moneyIn(a.balance, a.currency)} at ${a.rate || "no rate yet"}`}
                            </small>
                        </div>
                        <span className="sheet-amt">{money(foreign ? a.value : a.balance)}</span>
                        {a.canEdit && !a.statement && (
                            <Form
                                toggle="Set"
                                action="Save"
                                onSubmit={(v) => ws.send(`/accounts/${a.id}/opening`, v, "PATCH")}
                                fields={[["opening", foreign ? `Starting balance in ${a.currency}` : "Starting balance", null, "number", a.opening]]}
                            />
                        )}
                    </div>
                    );
                })}
            </section>

            <Unlinked sheet={sheet} onLink={(u) => setPrefill({ type: u.type, category: u.category })} />

            {mine ? (
                <p className="dim small-print">
                    Your own balance sheet: only accounts you hold (not joint ones) and the investments and loans you add
                    here. Nobody else sees these figures.
                </p>
            ) : (
                <p className="dim small-print">
                    The house's balance sheet: its accounts as you can see them, and the investments and loans added for the
                    house. Personal ones stay on each person's own sheet.
                </p>
            )}
            <HoldingsCard type="asset" ws={ws} sheet={sheet} prefill={prefill} setPrefill={setPrefill} />
            <HoldingsCard type="liability" ws={ws} sheet={sheet} prefill={prefill} setPrefill={setPrefill} />

            <p className="dim small-print">
                How it adds up: spending in an investment's linked category moves money from cash into that investment, and
                paying in a loan's linked category moves cash into paying it off, so neither changes your net assets. Interest
                and fees belong in ordinary expense categories. Market prices are not tracked: edit an investment and enter its
                current value to bring it up to date.
            </p>
        </>
    );
}
