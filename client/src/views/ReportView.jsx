// The printable report: the income statement for this month and this quarter side by side, then the balance
// sheet at the end of each. "Mine" (ws.scope) narrows both to the accounts the user holds.
import { Legend, Trend } from "../components/Charts.jsx";
import { Loading } from "../components/Loading.jsx";
import { money, day, change } from "../format.js";

function Statement({ r, name }) {
    const cols = [r.month, r.quarter];
    const mine = r.scope === "mine";
    const full = r.owner || mine; // sees all the income in these figures
    const hasIncome = full || cols.some((c) => c.revenue); // members with no income see no income section
    const showIncomeBars = r.history.some((h) => h.revenue);

    const line = (label, values, cls) => (
        <tr key={label} className={cls}>
            <td>{label}</td>
            {values.map((v, i) => (
                <td key={i}>{money(v)}</td>
            ))}
        </tr>
    );
    const head = (label) => (
        <tr className="head">
            <td colSpan="3">{label}</td>
        </tr>
    );
    /** One row per category for a direction ('in' or 'out'), with a value for the month and the quarter. */
    const categories = (dir) =>
        [
            ...new Set(
                cols.flatMap((c) =>
                    c.lines
                        .filter((l) => l.direction === dir)
                        .map((l) => l.category),
                ),
            ),
        ].map((cat) =>
            line(
                cat,
                cols.map(
                    (c) =>
                        c.lines.find(
                            (l) => l.direction === dir && l.category === cat,
                        )?.amount || 0,
                ),
            ),
        );
    const names = [
        ...new Set(cols.flatMap((c) => c.people.map((p) => p.name))),
    ];
    /** One row per person; key is 'income' or 'expense'. */
    const byPerson = (key) =>
        names.map((n) =>
            line(
                n,
                cols.map((c) => c.people.find((p) => p.name === n)?.[key] || 0),
            ),
        );
    const margin = (c) =>
        c.revenue ? Math.round((c.net * 100) / c.revenue) + "%" : "n/a";

    return (
        <article className="paper">
            <h1>{name}</h1>
            <p>
                {mine ? "Your income statement (accounts you hold)" : r.owner ? "Income statement" : "Your statement"}. Expenses{" "}
                {change(r.history)}
            </p>
            <Trend history={r.history} owner={showIncomeBars} />
            <Legend owner={showIncomeBars} full />
            <table>
                <thead>
                    <tr>
                        <th></th>
                        {cols.map((c, i) => (
                            <th key={i}>
                                {i ? "Quarter" : "Month"}
                                <br />
                                <small>
                                    {day(c.from)} to {day(c.to)}
                                </small>
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {hasIncome && (
                        <>
                            {head(r.owner && !mine ? "Revenue" : "Your income")}
                            {categories("in")}
                            {line(
                                "Total income",
                                cols.map((c) => c.revenue),
                                "total",
                            )}
                        </>
                    )}
                    {head("Expenses")}
                    {categories("out")}
                    {line(
                        "Total expenses",
                        cols.map((c) => c.costs),
                        "total",
                    )}
                    {full && (
                        <>
                            {line(
                                "Net surplus",
                                cols.map((c) => c.net),
                                "total",
                            )}
                            <tr>
                                <td>Surplus margin</td>
                                {cols.map((c, i) => (
                                    <td key={i}>{margin(c)}</td>
                                ))}
                            </tr>
                            {head("Income by person")}
                            {byPerson("income")}
                        </>
                    )}
                    {head("Expense by person")}
                    {byPerson("expense")}
                </tbody>
            </table>
            {r.balance && <BalanceTable b={r.balance} mine={mine} />}
        </article>
    );
}

/** The balance sheet at the end of the month and of the quarter (or today, when that comes first). */
function BalanceTable({ b, mine }) {
    // in the last month of a quarter (or when both end today) the two dates are the same: show one column
    const cols = b.month.at === b.quarter.at ? [b.month] : [b.month, b.quarter];
    const span = cols.length + 1;
    const row = (label, values, key, cls) => (
        <tr key={key ?? label} className={cls}>
            <td>{label}</td>
            {values.map((v, i) => (
                <td key={i}>{money(v)}</td>
            ))}
        </tr>
    );
    // one row per investment or loan (by id: two can share a name)
    const items = (type) => [...new Map(cols.flatMap((c) => c.holdings.filter((h) => h.type === type).map((h) => [h.id, h.name]))).entries()];
    const valueOf = (c, id) => c.holdings.find((h) => h.id === id)?.value ?? 0;
    return (
        <table className="balance-table">
            <thead>
                <tr>
                    <th>{mine ? "Your balance sheet" : "Balance sheet"}</th>
                    {cols.map((c, i) => (
                        <th key={i}>
                            At {day(c.at)}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                <tr className="head">
                    <td colSpan={span}>Assets</td>
                </tr>
                {row("Cash and bank", cols.map((c) => c.cash))}
                {items("asset").map(([id, n]) => row(n, cols.map((c) => valueOf(c, id)), id))}
                {row("Total assets", cols.map((c) => c.cash + c.assets), null, "total")}
                <tr className="head">
                    <td colSpan={span}>Borrowings</td>
                </tr>
                {items("liability").length ? (
                    items("liability").map(([id, n]) => row(n, cols.map((c) => valueOf(c, id)), id))
                ) : (
                    <tr>
                        <td colSpan={span} className="dim">None</td>
                    </tr>
                )}
                {row("Total borrowings", cols.map((c) => c.liabilities), null, "total")}
                {row("Net assets (book value)", cols.map((c) => c.total), null, "total")}
            </tbody>
        </table>
    );
}

export default function ReportView({ ws }) {
    if (!ws.report) return ws.error ? null : <Loading label="Loading the report" lines={8} />;
    return (
        <>
            <p className="actions">
                <button onClick={() => window.print()}>
                    Print or save as PDF
                </button>
            </p>
            <Statement r={ws.report} name={ws.org?.name} />
        </>
    );
}
