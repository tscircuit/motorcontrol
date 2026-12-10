interface Props {
  points: { t: number; v: number }[];
  now: number;
  /** Motion will not start at or above this temperature. */
  startBelow: number;
  /** The board cuts motor power at this temperature. */
  shutdown: number;
  windowMs?: number;
}

const W = 300, H = 72;

export function TemperatureChart({ points, now, startBelow, shutdown, windowMs = 180_000 }: Props) {
  const latest = points[points.length - 1];
  const values = points.map((p) => p.v);
  let lo = Math.floor(Math.min(...values, 24) - 2), hi = Math.ceil(Math.max(...values, 34) + 2);
  if (hi - lo < 12) hi = lo + 12;
  const x = (t: number) => ((t - (now - windowMs)) / windowMs) * W;
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  let path = "", previous = 0;
  for (const p of points) {
    // A gap in the readings (unplugged, tab asleep) breaks the line.
    path += `${!path || p.t - previous > 5000 ? "M" : "L"}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`;
    previous = p.t;
  }
  const level = !latest ? "" : latest.v >= shutdown ? " isHot" : latest.v >= startBelow ? " isWarm" : "";
  return (
    <figure className={"temperature" + level}>
      <figcaption>
        <span>Temperature</span>
        <strong>{latest ? latest.v.toFixed(1) : "—"}<small> °C</small></strong>
      </figcaption>
      <div className="temperaturePlot">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
          aria-label={latest ? `Temperature over the last three minutes, now ${latest.v.toFixed(1)} degrees Celsius` : "Waiting for temperature readings"}>
          <line className="temperatureGrid" x1="0" x2={W} y1={H / 2} y2={H / 2} />
          {shutdown < hi ? <line className="temperatureLimit" x1="0" x2={W} y1={y(shutdown)} y2={y(shutdown)} /> : null}
          {path ? <path className="temperatureLine" d={path} /> : null}
        </svg>
        <span className="temperatureAxis top">{hi}°</span>
        <span className="temperatureAxis bottom">{lo}°</span>
      </div>
      <p className="temperatureNote">Last 3 minutes</p>
    </figure>
  );
}
