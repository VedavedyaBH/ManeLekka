// Small hand-drawn SVG charts, so no chart library is needed.
import { useLayoutEffect, useRef, useState } from "react";
import { rupees, monthShort, homeCurrency } from "../format.js";

/** Colour key. `owner` = the income line is shown too. `full` = labelled version for the printed report. */
export const Legend = ({ owner, full }) =>
    full ? (
        <p className="legend">
            {owner && <span className="in">Income</span>}
            <span className="out">Expense</span>
        </p>
    ) : (
        <span className="key">
            {owner && <i className="in">Income</i>}
            <i className="out">Expense</i>
        </span>
    );

// "₹1.2L"-style axis labels, in the family's home currency
const compactFormats = new Map();
const compactFor = (code) => {
    if (!compactFormats.has(code))
        compactFormats.set(
            code,
            new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-US", { style: "currency", currency: code, notation: "compact", maximumFractionDigits: 1 }),
        );
    return compactFormats.get(code);
};
const compact = { format: (n) => compactFor(homeCurrency()).format(n) };

/** A round top for the y-axis: 1, 2, 2.5 or 5 times a power of ten. */
function niceMax(v) {
    if (!(v > 0)) return 1000;
    const p = 10 ** Math.floor(Math.log10(v));
    const f = v / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

/** Width and height of an element, kept up to date as it resizes. */
function useSize(ref) {
    const [size, setSize] = useState({ w: 0, h: 0 });
    useLayoutEffect(() => {
        const watch = new ResizeObserver(([e]) =>
            setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }),
        );
        watch.observe(ref.current);
        return () => watch.disconnect();
    }, []);
    return size;
}

/**
 * Six months as a line chart: months along the x-axis, rupees up the y-axis, one line for expenses
 * and, with `owner`, one for income. Hover (or tap) a month for its exact figures.
 */
const name = (p) => p.label ?? monthShort(p.month);

/** A line chart of income and expenses. Points are months ({month}) or any buckets ({key, label, tip}). */
export function Trend({ history, owner }) {
    const box = useRef(null);
    const { w, h } = useSize(box);
    const [hover, setHover] = useState(null);
    const series = [
        owner && { key: "revenue", cls: "in", name: "Income" },
        { key: "costs", cls: "out", name: "Expense" },
    ].filter(Boolean);
    const top = niceMax(Math.max(0, ...history.flatMap((m) => series.map((s) => m[s.key] || 0))));
    const pad = { l: 46, r: 12, t: 10, b: 22 };
    const iw = Math.max(0, w - pad.l - pad.r);
    const ih = Math.max(0, h - pad.t - pad.b);
    const n = history.length;
    const x = (i) => pad.l + (n < 2 ? iw / 2 : (i * iw) / (n - 1));
    const y = (v) => pad.t + ih - ((v || 0) / top) * ih;
    const pick = (e) => {
        const left = e.clientX - box.current.getBoundingClientRect().left;
        setHover(Math.min(n - 1, Math.max(0, Math.round(((left - pad.l) / (iw || 1)) * (n - 1)))));
    };
    const m = hover == null ? null : history[hover];
    const summary = series
        .map((s) => `${s.name}: ${history.map((h2) => `${name(h2)} ${rupees(h2[s.key] || 0)}`).join(", ")}`)
        .join(". ");
    return (
        <div className="chart" ref={box} onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setHover(null)}>
            {w > 0 && h > 0 && (
                <svg width={w} height={h} role="img" aria-label={`Trend. ${summary}`}>
                    {[0, top / 2, top].map((v) => (
                        <g key={v}>
                            <line className="grid" x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} />
                            <text className="lbl" x={pad.l - 6} y={y(v)} dy="0.32em" textAnchor="end">
                                {compact.format(v)}
                            </text>
                        </g>
                    ))}
                    {history.map((h2, i) => (
                        <text
                            key={h2.key ?? h2.month}
                            className="lbl"
                            x={x(i)}
                            y={h - 5}
                            textAnchor={i === n - 1 && name(h2).length > 4 ? "end" : "middle"} // long last label stays inside
                        >
                            {/* on narrow charts, label every other point so the labels don't touch */}
                            {iw / Math.max(1, n - 1) < 44 && i % 2 !== (n - 1) % 2 ? "" : name(h2)}
                        </text>
                    ))}
                    {m && <line className="cross" x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} />}
                    {series.map((s) => (
                        <g key={s.key} className={"series " + s.cls}>
                            <path
                                className="line"
                                d={history.map((h2, i) => `${i ? "L" : "M"}${x(i)},${y(h2[s.key])}`).join(" ")}
                            />
                            {history.map((h2, i) => (
                                <circle key={i} className="pt" cx={x(i)} cy={y(h2[s.key])} r={hover === i ? 5 : 4} />
                            ))}
                        </g>
                    ))}
                </svg>
            )}
            {m && (
                <div className={"tip" + (hover > n / 2 ? " flip" : "")} style={{ left: x(hover) }}>
                    <b>{m.tip ?? name(m)}</b>
                    {series.map((s) => (
                        <span key={s.key} className={s.cls}>
                            {s.name} <b>{rupees(m[s.key] || 0)}</b>
                        </span>
                    ))}
                </div>
            )}
        </div>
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
