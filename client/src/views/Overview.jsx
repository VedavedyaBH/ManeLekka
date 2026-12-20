// The main screen: headline tiles, charts, the add-entry form, the entries list and contributions.
import { useState } from "react";
import Form from "../components/Form.jsx";
import { Legend, Trend, Spend } from "../components/Charts.jsx";
import { money, rupees, share, same, day, change } from "../format.js";
import { parseEntry } from "../quickAdd.js";

/** Square tiles: revenue / expenses / net (depending on what this user may see) plus two charts. */
function Tiles({ data }) {
    const showIncomeBars = data.history.some((h) => h.revenue);
    return (
        <div className="tiles">
            {(data.owner || data.canIncome) && (
                <div className="card tile stat in">
                    <span>{data.owner ? "Revenue" : "Your income"}</span>
                    <b>{rupees(data.totals.revenue)}</b>
                </div>
            )}
            <div className="card tile stat out">
                <span>{data.owner ? "Expenses" : "House expenses"}</span>
                <b>{rupees(data.totals.costs)}</b>
                <small>{change(data.history)}</small>
            </div>
            {data.owner && (
                <div className="card tile stat net">
                    <span>Net surplus</span>
                    <b>{rupees(data.totals.net)}</b>
                    <small>
                        {share(data.totals.net, data.totals.revenue)} of revenue
                    </small>
                </div>
            )}
            <section className="card tile">
                <h2>
                    Six months <Legend owner={showIncomeBars} />
                </h2>
                <Trend history={data.history} owner={showIncomeBars} />
            </section>
            <section className="card tile">
                <h2>Where it went</h2>
                <Spend rows={data.spend} />
            </section>
        </div>
    );
}

/** Form for a new income or expense. `kind` is 'in' or 'out'. */
function AddEntry({ ws, kind, close }) {
    const { data, others, send, sel } = ws;
    const usable = data.accounts.filter((a) => a.usable);
    return (
        <section className="card">
            <h2>Add {kind === "in" ? "income" : "expense"}</h2>
            {usable.length ? (
                <Form
                    key={sel + kind}
                    action="Save"
                    onSubmit={async (v) => {
                        await send("/txns", { ...v, direction: kind });
                        close();
                    }}
                    fields={[
                        [
                            "accountId",
                            "Account",
                            usable.map((a) => [a.id, `${a.name} (${a.owner})`]),
                        ],
                        ["date", "Date", null, "date"],
                        ["amount", "Amount", null, "number"],
                        ["category", "Category", same(data.categories[kind])],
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
                <p>Add an account in Settings first.</p>
            )}
            <button className="ghost" onClick={close}>
                Cancel
            </button>
        </section>
    );
}

/**
 * Quick add: type "Spent 300 on groceries", check the filled-in card, save. Rule based (see quickAdd.js);
 * nothing is saved until the user clicks Save, and the server checks it like any other entry.
 */
function QuickAdd({ ws }) {
    const { data, send } = ws;
    const [draft, setDraft] = useState(null);
    const [note, setNote] = useState({ text: "", error: false });
    const usable = data.accounts.filter((a) => a.usable);
    if (!usable.length) return null;
    const read = (e) => {
        e.preventDefault();
        const r = parseEntry(new FormData(e.target).get("text"), {
            categories: data.categories,
            accounts: usable,
            canIncome: data.canIncome,
            lastAccountId: localStorage.lastAccount,
        });
        setDraft(r.error ? null : r);
        setNote(r.error ? { text: r.error, error: true } : { text: "", error: false });
    };
    const flip = () => {
        const direction = draft.direction === "in" ? "out" : "in";
        const names = data.categories[direction];
        setDraft({ ...draft, direction, category: names.includes("Other") ? "Other" : names[0], categoryGuessed: true });
    };
    return (
        <section className="card">
            <h2>Quick add</h2>
            <form onSubmit={read}>
                <input
                    name="text"
                    maxLength={200}
                    aria-label="Describe the entry"
                    placeholder='e.g. "Spent 300 on groceries" or "450 dinner yesterday"'
                />
                <button>Read it</button>
            </form>
            {note.text && <p className={note.error ? "error" : "ok"}>{note.text}</p>}
            {draft && (
                <>
                    <p>
                        Check it and save{draft.categoryGuessed ? ". Couldn't tell the category, so pick one" : ""}:
                    </p>
                    <Form
                        key={JSON.stringify(draft)}
                        action={`Save ${draft.direction === "in" ? "income" : "expense"}`}
                        onSubmit={async (v) => {
                            await send("/txns", { ...v, direction: draft.direction, kind: "normal" });
                            localStorage.lastAccount = v.accountId;
                            setDraft(null);
                            setNote({ text: "Saved.", error: false });
                        }}
                        fields={[
                            ["accountId", "Account", usable.map((a) => [a.id, `${a.name} (${a.owner})`]), null, draft.accountId],
                            ["date", "Date", null, "date", draft.date],
                            ["amount", "Amount", null, "number", draft.amount],
                            ["category", "Category", same(data.categories[draft.direction]), null, draft.category],
                        ]}
                    />
                    {data.canIncome && (
                        <button className="ghost" onClick={flip}>
                            Make it {draft.direction === "in" ? "an expense" : "income"}
                        </button>
                    )}{" "}
                    <button className="ghost" onClick={() => setDraft(null)}>
                        Cancel
                    </button>
                </>
            )}
        </section>
    );
}

/** This month's entries. The ✕ shows only where the server says the user may delete. */
function Entries({ ws }) {
    const { data, send, confirmDo } = ws;
    return (
        <section className="card">
            <h2>Income and expenses</h2>
            {data.entries.length ? (
                <div className="scroll">
                    <table>
                        <thead>
                            <tr>
                                <th>Date</th>
                                <th>Category</th>
                                <th>Account</th>
                                <th>Income</th>
                                <th>Expense</th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.entries.map((t) => (
                                <tr key={t.id}>
                                    <td>{day(t.date)}</td>
                                    <td>{t.category}</td>
                                    <td>{t.account}</td>
                                    <td>
                                        {t.direction === "in" &&
                                            money(t.amount)}
                                    </td>
                                    <td>
                                        {t.direction === "out" &&
                                            money(t.amount)}
                                    </td>
                                    <td>
                                        {t.canDelete && (
                                            <button
                                                className="x"
                                                aria-label="Delete entry"
                                                onClick={() =>
                                                    confirmDo(
                                                        "Delete this entry?",
                                                        () =>
                                                            send(
                                                                `/txns/${t.id}`,
                                                                null,
                                                                "DELETE",
                                                            ),
                                                    )
                                                }
                                            >
                                                ✕
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                <p>No entries to show for this month.</p>
            )}
        </section>
    );
}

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
            {data.canAdd && <QuickAdd ws={ws} />}
            <Tiles data={data} />
            {data.canAdd && (
                <p className="actions">
                    {data.canIncome && (
                        <button onClick={() => setAdding("in")}>
                            Add income
                        </button>
                    )}{" "}
                    <button onClick={() => setAdding("out")}>
                        Add expense
                    </button>
                </p>
            )}
            {adding && (
                <AddEntry ws={ws} kind={adding} close={() => setAdding("")} />
            )}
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
