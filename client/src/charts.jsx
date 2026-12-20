const fmt = d => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: d });
export const money = n => n == null ? 'Hidden' : fmt(2).format(n);
export const rupees = n => n == null ? 'Hidden' : fmt(0).format(n);
const short = m => new Date(m + '-01').toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' });
export function change(history) {
  const [prev, now] = history.slice(-2).map(h => h.costs);
  if (!prev) return 'No spending last month';
  const pct = Math.round((now - prev) * 100 / prev);
  return `${pct > 0 ? '▲' : pct < 0 ? '▼' : ''} ${Math.abs(pct)}% vs last month`;
}
export const Legend = ({ owner, full }) => full
  ? <p className="legend">{owner && <span className="in">Income</span>}<span className="out">Expense</span></p>
  : <span className="dots">{owner && <i className="in" />}<i className="out" /></span>;
export function Trend({ history, owner }) {
  const max = Math.max(1, ...history.flatMap(h => [h.costs, h.revenue || 0])), step = 120 / history.length, H = 56;
  const bw = owner ? step * .32 : step * .5;
  return <svg viewBox="0 0 120 70" className="trend" role="img" aria-label="Spending over six months">
    {history.map((h, i) => { const x = i * step + step / 2;
      return <g key={h.month}>{(owner ? [[h.revenue, 'in', -bw], [h.costs, 'out', 0]] : [[h.costs, 'out', -bw / 2]]).map(([n, c, dx]) => {
        const ht = n ? Math.max(n * H / max, 1) : 0;
        return <rect key={c} className={'bar ' + c} x={x + dx} y={H - ht} width={bw} height={ht} rx="1.5" style={{ animationDelay: i * 60 + 'ms' }}>
          <title>{short(h.month)}: {money(n)}</title></rect>; })}
        <text x={x} y="67" textAnchor="middle" className="lbl">{short(h.month)}</text></g>; })}
  </svg>;
}
export function Spend({ rows }) {
  const top = rows.length > 4 ? [...rows.slice(0, 3), { name: 'Others', amount: rows.slice(3).reduce((s, r) => s + r.amount, 0) }] : rows;
  const max = Math.max(1, ...top.map(r => r.amount));
  return top.length ? <div>{top.map((r, i) => <div className="spend" key={r.name}><span>{r.name}</span><b>{rupees(r.amount)}</b>
    <i className={'c' + i % 4} style={{ '--w': r.amount * 100 / max + '%', animationDelay: i * 80 + 'ms' }} /></div>)}</div> : <p>No spending this month.</p>;
}
