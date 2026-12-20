// The printable earnings statement: this month and this quarter side by side.
import { Legend, Trend } from "../components/Charts.jsx";
import { money, day, change } from "../format.js";

function Statement({ r, name }) {
    const cols = [r.month, r.quarter];
    const hasIncome = r.owner || cols.some((c) => c.revenue); // members with no income see no income section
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
                {r.owner ? "Earnings statement" : "Your statement"}. Expenses{" "}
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
                            {head(r.owner ? "Revenue" : "Your income")}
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
                    {r.owner && (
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
        </article>
    );
}

export default function ReportView({ ws }) {
    if (!ws.report) return null;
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
