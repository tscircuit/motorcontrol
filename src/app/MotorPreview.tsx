import type { Family } from "./boards";

interface Props {
  family: Family;
  /** Commanded position in full steps; omitted on the "add motor" buttons. */
  position?: number | null;
  stepsPerRevolution?: number;
  dimmed?: boolean;
  /** The board's status LED as telemetry reports it: "off", a colour name,
   *  or "on" for a single-colour LED. Omitted when the board doesn't say. */
  led?: string | null;
}

const ledColors: Record<string, string> = {
  red: "#e5352b", green: "#22b45f", blue: "#2f6df0", yellow: "#f0c21c",
  cyan: "#1fc4d6", magenta: "#d63fc0", white: "#ffffff", on: "#f0c21c",
};

const formatSteps = (value: number) =>
  value.toLocaleString("en-US", { maximumFractionDigits: 2, signDisplay: "exceptZero" });

/** A front view of the motor. The shaft mark turns with the commanded
 *  position, and the step count sits on top of the drawing. */
export function MotorPreview({ family, position, stepsPerRevolution = 200, dimmed, led }: Props) {
  const large = family === "nema23";
  const face = large ? { inset: 10, corner: 10, hole: 9, holeAt: 30, boss: 54, shaft: 18 }
    : { inset: 22, corner: 16, hole: 6, holeAt: 42, boss: 42, shaft: 13 };
  const known = typeof position === "number" && Number.isFinite(position);
  const angle = known ? (position / stepsPerRevolution) * 360 : 0;
  const holes = [face.holeAt, 200 - face.holeAt];
  const lit = led ? ledColors[led] : undefined;
  return (
    <div className={"preview" + (dimmed ? " isDimmed" : "")}>
      <svg viewBox="0 0 200 200" role="img" aria-label={`${family === "stepper" ? "Stepper" : family.toUpperCase()} motor, front view`}>
        <rect className="previewFace" x={face.inset} y={face.inset} width={200 - 2 * face.inset} height={200 - 2 * face.inset} rx={face.corner} />
        {holes.flatMap((x) => holes.map((y) => <circle key={`${x}-${y}`} className="previewHole" cx={x} cy={y} r={face.hole} />))}
        <circle className="previewBoss" cx="100" cy="100" r={face.boss} />
        {Array.from({ length: 12 }, (_, i) => (
          <line key={i} className="previewTick" x1="100" y1={100 - face.boss + 4} x2="100" y2={100 - face.boss + (i % 3 ? 9 : 13)}
            transform={`rotate(${i * 30} 100 100)`} />
        ))}
        <g className="previewShaft" style={{ transform: `rotate(${angle}deg)` }}>
          <line x1="100" y1="100" x2="100" y2={100 - face.boss + 16} />
          <circle cx="100" cy="100" r={face.shaft} />
          <path d={`M ${100 - face.shaft * 0.72} ${100 - face.shaft * 0.69} H ${100 + face.shaft * 0.72}`} />
        </g>
        {led ? (
          <g className={"previewLed" + (lit ? " isLit" : "")} style={{ color: lit }}>
            <title>{`Status light: ${led}`}</title>
            {lit ? <circle cx="130" cy={face.inset + 12} r="9" opacity=".22" /> : null}
            <circle cx="130" cy={face.inset + 12} r="5" />
          </g>
        ) : null}
      </svg>
      {position !== undefined ? (
        <p className="previewSteps">
          <strong>{known ? formatSteps(position) : "—"}</strong>
          <span>steps</span>
        </p>
      ) : null}
    </div>
  );
}
