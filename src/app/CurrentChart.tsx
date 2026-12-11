import type { CurrentPoint } from "./device";

interface Props {
  points: CurrentPoint[];
  now: number;
  windowMs: number;
}

const W = 300, H = 72;
const amps = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The two coil currents as the board samples them with each status frame. */
export function CurrentChart({ points, now, windowMs }: Props) {
  const latest = points[points.length - 1];
  if (!latest) {
    return (
      <figure className="currents">
        <figcaption><span>Coil currents</span></figcaption>
        <p className="temperatureNote">This motor doesn't report coil current.</p>
      </figure>
    );
  }
  const paired = latest.b !== null;
  const peak = Math.max(0.5, ...points.flatMap((p) => [Math.abs(p.a), Math.abs(p.b ?? 0)]));
  const top = Math.ceil(peak * 2) / 2, lo = paired ? -top : 0;
  const x = (t: number) => ((t - (now - windowMs)) / windowMs) * W;
  const y = (v: number) => H - ((v - lo) / (top - lo)) * H;
  const line = (pick: (p: CurrentPoint) => number | null) => {
    let path = "", previous = 0;
    for (const p of points) {
      const value = pick(p);
      if (value === null) continue;
      // A gap in the readings (unplugged, tab asleep) breaks the line.
      path += `${!path || p.t - previous > 2000 ? "M" : "L"}${x(p.t).toFixed(1)} ${y(value).toFixed(1)}`;
      previous = p.t;
    }
    return path;
  };
  return (
    <figure className="currents">
      <figcaption>
        <span>{paired ? "Coil currents" : "Motor current"}</span>
        <span className="currentsNow">
          {paired ? <><i className="isA" />A {amps(latest.a)}<i className="isB" />B {amps(latest.b!)}</> : amps(latest.a)}<small> A</small>
        </span>
      </figcaption>
      <div className="temperaturePlot">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
          aria-label={paired ? `Coil currents over the last ${windowMs / 1000} seconds, now ${amps(latest.a)} and ${amps(latest.b!)} amps`
            : `Motor current over the last ${windowMs / 1000} seconds, now ${amps(latest.a)} amps`}>
          <line className="temperatureGrid" x1="0" x2={W} y1={y(paired ? 0 : top / 2)} y2={y(paired ? 0 : top / 2)} />
          {paired ? <path className="currentsLine isB" d={line((p) => p.b)} /> : null}
          <path className="currentsLine isA" d={line((p) => p.a)} />
        </svg>
        <span className="temperatureAxis top">{top} A</span>
        <span className="temperatureAxis bottom">{lo} A</span>
      </div>
      <p className="temperatureNote">Last {windowMs / 1000} seconds</p>
    </figure>
  );
}
