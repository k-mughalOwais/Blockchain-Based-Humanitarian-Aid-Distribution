import { useEffect, useRef, useState } from "react";
import { CATEGORIES, sum, type Campaign, type LedgerEvent } from "./chain/model";
import { date, percent, pkr } from "./ui";

/** Where a campaign's money is. Colours follow the state of the money everywhere in the app. */
export function FundsBar({ campaigns, legend = true }: { campaigns: Campaign[]; legend?: boolean }) {
  const total = sum(campaigns.map((c) => c.raised));
  const parts = [
    { key: "spent", label: "Paid to shops", value: sum(campaigns.map((c) => c.spent)) },
    { key: "reserved", label: "Held in vouchers", value: sum(campaigns.map((c) => c.reserved)) },
    { key: "refunded", label: "Refunded to donors", value: sum(campaigns.map((c) => c.refunded)) },
  ];
  const free = total - sum(parts.map((p) => p.value));
  const all = [...parts, { key: "free", label: "Not yet allocated", value: free }].filter((p) => p.value > 0n);
  if (total === 0n) return <div className="funds"><div className="funds-bar empty-bar" /><p className="muted small">No donations yet.</p></div>;
  return (
    <div className="funds">
      <div className="funds-bar" role="img" aria-label={all.map((p) => `${p.label}: ${pkr(p.value)}, ${percent(p.value, total)}%`).join("; ")}>
        {all.map((p) => <i key={p.key} className={p.key} style={{ flexGrow: Number(p.value) }} title={`${p.label}: ${pkr(p.value)} (${percent(p.value, total)}%)`} />)}
      </div>
      {legend && (
        <ul className="legend">
          {all.map((p) => <li key={p.key}><i className={p.key} /><span>{p.label}</span><b>{pkr(p.value)}</b></li>)}
        </ul>
      )}
    </div>
  );
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

function niceStep(max: number) {
  const raw = max / 4;
  const base = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * base).find((s) => s >= raw)!;
}

/** Cumulative donations against cumulative payments to shops, by day. */
export function FlowChart({ events }: { events: LedgerEvent[] }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const flows = events.filter((e) => e.name === "Donated" || e.name === "VoucherRedeemed").reverse();
  if (flows.length < 2) return <p className="muted" ref={ref as any}>The chart appears after the first few transactions.</p>;

  const DAY = 86_400;
  const dayOf = (t: number) => Math.floor(t / DAY);
  const first = dayOf(flows[0].time) - 1;
  const days = Math.max(1, dayOf(Math.max(Date.now() / 1000, flows[flows.length - 1].time)) - first);
  const points = Array.from({ length: days + 1 }, (_, i) => ({ time: (first + i) * DAY, donated: 0, paid: 0 }));
  for (const e of flows) points[dayOf(e.time) - first][e.name === "Donated" ? "donated" : "paid"] += Number(e.args.amount) / 1e6;
  for (let i = 1; i < points.length; i++) {
    points[i].donated += points[i - 1].donated;
    points[i].paid += points[i - 1].paid;
  }

  const height = 260, left = 52, right = 14, top = 12, bottom = 28;
  const step = niceStep(points[days].donated);
  const max = Math.ceil(points[days].donated / step) * step;
  const x = (i: number) => left + (i / days) * (width - left - right);
  const y = (v: number) => top + (1 - v / max) * (height - top - bottom);
  const path = (key: "donated" | "paid") => points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join("");
  const money = (v: number) => pkr(BigInt(Math.round(v * 1e6)));
  const tick = (v: number) => v.toLocaleString("en-US", max >= 10_000 ? { notation: "compact" } : {});
  const labelEvery = Math.max(1, Math.ceil(days / Math.max(2, Math.floor((width - left) / 90))));
  const at = hover === null ? null : points[hover];
  const move = (clientX: number, target: Element) => {
    const px = clientX - target.getBoundingClientRect().left;
    setHover(Math.max(0, Math.min(days, Math.round(((px - left) / (width - left - right)) * days))));
  };

  return (
    <div className="chart" ref={ref}>
      <ul className="legend inline"><li><i className="donated" /><span>Donated</span></li><li><i className="spent" /><span>Paid to shops</span></li></ul>
      <div className="plot">
        <svg width={width} height={height} tabIndex={0} role="img"
          aria-label={`Total donated ${money(points[days].donated)}, total paid to shops ${money(points[days].paid)}. Use the arrow keys to read each day.`}
          onPointerMove={(e) => move(e.clientX, e.currentTarget)} onPointerLeave={() => setHover(null)} onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            setHover((h) => Math.max(0, Math.min(days, (h ?? days) + (h === null ? 0 : e.key === "ArrowLeft" ? -1 : 1))));
          }}>
          {Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step).map((v) => (
            <g key={v}><line className="grid" x1={left} x2={width - right} y1={y(v)} y2={y(v)} /><text x={left - 8} y={y(v) + 4} textAnchor="end">{tick(v)}</text></g>
          ))}
          {points.map((p, i) => i % labelEvery === 0 && i > 0 && x(i) < width - 30 && (
            <text key={i} x={x(i)} y={height - 6} textAnchor="middle">
              {new Date(p.time * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}
            </text>
          ))}
          <path className="line donated" d={path("donated")} />
          <path className="line spent" d={path("paid")} />
          {hover !== null && <line className="cross" x1={x(hover)} x2={x(hover)} y1={top} y2={height - bottom} />}
          {(["donated", "paid"] as const).map((k) => (
            <circle key={k} className={k === "paid" ? "spent" : k} cx={x(hover ?? days)} cy={y(points[hover ?? days][k])} r={5} />
          ))}
        </svg>
        {at && hover !== null && (
          <div className="tip" style={{ left: Math.min(Math.max(x(hover), 95), width - 95) }}>
            <b>{date(at.time)}</b>
            <span><i className="donated" />Donated<b>{money(at.donated)}</b></span>
            <span><i className="spent" />Paid to shops<b>{money(at.paid)}</b></span>
          </div>
        )}
      </div>
      <details className="table-view"><summary>View as table</summary>
        <div className="table-wrap"><table>
          <thead><tr><th>Day</th><th className="num">Donated (total)</th><th className="num">Paid to shops (total)</th></tr></thead>
          <tbody>{points.map((p) => <tr key={p.time}><td>{date(p.time)}</td><td className="num">{money(p.donated)}</td><td className="num">{money(p.paid)}</td></tr>)}</tbody>
        </table></div>
      </details>
    </div>
  );
}

/** Money paid to shops, by type of aid. One hue, because length carries the value. */
export function CategoryChart({ events }: { events: LedgerEvent[] }) {
  const rows = CATEGORIES.map((label, id) => ({
    label, value: sum(events.filter((e) => e.name === "VoucherRedeemed" && e.args.category === id).map((e) => e.args.amount as bigint)),
  })).sort((a, b) => Number(b.value - a.value));
  const max = Number(rows[0].value) || 1;
  return (
    <ul className="bars">
      {rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${pkr(r.value)}`}>
          <span>{r.label}</span>
          <div><i style={{ width: `${(Number(r.value) / max) * 100}%` }} /><b>{pkr(r.value)}</b></div>
        </li>
      ))}
    </ul>
  );
}
