// Small hand-drawn SVG charts, so no chart library is needed.
import { money, rupees, monthShort } from "../format.js";

/** Colour key. `owner` = income bars are shown too. `full` = labelled version for the printed report. */
export const Legend = ({ owner, full }) =>
    full ? (
        <p className="legend">
            {owner && <span className="in">Income</span>}
            <span className="out">Expense</span>
        </p>
    ) : (
        <span className="dots">
            {owner && <i className="in" />}
            <i className="out" />
        </span>
    );

/** Six months of bars. `owner` = draw income next to expenses; otherwise expenses only. */
export function Trend({ history, owner }) {
    const max = Math.max(
        1,
        ...history.flatMap((h) => [h.costs, h.revenue || 0]),
    );
    const step = 120 / history.length,
        H = 56;
    const bw = owner ? step * 0.32 : step * 0.5;
    return (
        <svg
            viewBox="0 0 120 70"
            className="trend"
            role="img"
            aria-label="Spending over six months"
        >
            {history.map((h, i) => {
                const x = i * step + step / 2;
                const bars = owner
                    ? [
                          [h.revenue, "in", -bw],
                          [h.costs, "out", 0],
                      ]
                    : [[h.costs, "out", -bw / 2]];
                return (
                    <g key={h.month}>
                        {bars.map(([n, kind, dx]) => {
                            const height = n ? Math.max((n * H) / max, 1) : 0;
                            return (
                                <rect
                                    key={kind}
                                    className={"bar " + kind}
                                    x={x + dx}
                                    y={H - height}
                                    width={bw}
                                    height={height}
                                    rx="1.5"
                                    style={{ animationDelay: i * 60 + "ms" }}
                                >
                                    <title>
                                        {monthShort(h.month)}: {money(n)}
                                    </title>
                                </rect>
                            );
                        })}
                        <text x={x} y="67" textAnchor="middle" className="lbl">
                            {monthShort(h.month)}
                        </text>
                    </g>
                );
            })}
        </svg>
    );
}

/** Top spending categories as bars. More than four categories are folded into "Others". */
export function Spend({ rows }) {
    const top =
        rows.length > 4
            ? [
                  ...rows.slice(0, 3),
                  {
                      name: "Others",
                      amount: rows.slice(3).reduce((s, r) => s + r.amount, 0),
                  },
              ]
            : rows;
    const max = Math.max(1, ...top.map((r) => r.amount));
    if (!top.length) return <p>No spending this month.</p>;
    return (
        <div>
            {top.map((r, i) => (
                <div className="spend" key={r.name}>
                    <span>{r.name}</span>
                    <b>{rupees(r.amount)}</b>
                    <i
                        className={"c" + (i % 4)}
                        style={{
                            "--w": (r.amount * 100) / max + "%",
                            animationDelay: i * 80 + "ms",
                        }}
                    />
                </div>
            ))}
        </div>
    );
}
