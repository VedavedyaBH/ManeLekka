// The Balance sheet: what the selected house (or the whole family) owns and owes, laid out like a company's.
//   Cash and bank  = each account's starting balance + all income - all expenses recorded so far
//   Investments    = their starting value + what was put in through their category - what came out
//   Borrowings     = the amount owed at the start - repayments in their category + new borrowing
//   Net assets (book value) = cash and bank + investments - borrowings
// The figures come from the server (netWorthService); this screen only lays them out and edits the inputs.
import Form from "../components/Form.jsx";
import RowMenu from "../components/RowMenu.jsx";
import { money, rupees } from "../format.js";
import { useState } from "react";

const TYPE = {
    asset: { title: "Investments", one: "investment", value: "Current value", start: "Value when you started tracking it" },
    liability: { title: "Borrowings", one: "loan", value: "Amount owed", start: "Amount owed when you started tracking it" },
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

function HoldingsCard({ type, ws, sheet }) {
    const t = TYPE[type];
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
                <Form
                    toggle={`Add ${type === "asset" ? "an investment" : "a loan"}`}
                    action="Add"
                    onSubmit={(v) => ws.send(`/orgs/${ws.sel}/holdings`, { ...v, type, scope: sheet.scope })}
                    fields={[
                        ["name", type === "asset" ? "Name, like Mutual funds" : "Name, like Home loan"],
                        ["opening", t.start, null, "number"],
                        [
                            "category",
                            "Linked category",
                            [
                                ["", "No linked category"],
                                ...sheet.categories.map((c) => [c, c]),
                            ],
                            null,
                            sheet.categories.includes(type === "asset" ? "Investments" : "Loan payment")
                                ? type === "asset"
                                    ? "Investments"
                                    : "Loan payment"
                                : "",
                        ],
                    ]}
                />
            )}
        </section>
    );
}

export default function BalanceSheet({ ws }) {
    const { sheet } = ws;
    if (!sheet) return <p className="dim">Loading the balance sheet…</p>;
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
                    Starting balances {rupees(sheet.accounts.reduce((s, a) => s + a.opening, 0))}, plus income{" "}
                    {rupees(sheet.earned)}, minus expenses {rupees(sheet.spent)} recorded so far
                    {sheet.holdings.some((h) => h.category) ? ", minus transfers into investments and loans" : ""}.
                </p>
                {sheet.accounts.map((a) => (
                    <div className="sheet-row" key={a.id}>
                        <div>
                            <b>{a.name}</b>
                            <small>{a.owner} · starting balance, before its first entry here</small>
                        </div>
                        <span className="sheet-amt">{money(a.opening)}</span>
                        {a.canEdit && (
                            <Form
                                toggle="Set"
                                action="Save"
                                onSubmit={(v) => ws.send(`/accounts/${a.id}/opening`, v, "PATCH")}
                                fields={[["opening", "Starting balance", null, "number", a.opening]]}
                            />
                        )}
                    </div>
                ))}
            </section>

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
            <HoldingsCard type="asset" ws={ws} sheet={sheet} />
            <HoldingsCard type="liability" ws={ws} sheet={sheet} />

            <p className="dim small-print">
                How it adds up: spending in an investment's linked category moves money from cash into that investment, and
                paying in a loan's linked category moves cash into paying it off, so neither changes your net assets. Interest
                and fees belong in ordinary expense categories. Market prices are not tracked: edit an investment and enter its
                current value to bring it up to date.
            </p>
        </>
    );
}
