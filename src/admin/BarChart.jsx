import { useState } from "react";

/** Rounds up to 1, 2 or 5 × 10^n so axis ticks are clean numbers. */
function niceStep(raw) {
  if (raw <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
}

/**
 * Single-series column chart.
 * data: [{ label, value }]; format: value -> display string;
 * axisFormat: value -> tick string; xLabel: label -> short axis label.
 */
export default function BarChart({
  title,
  subtitle,
  data,
  format = String,
  axisFormat = format,
  xLabel = (l) => l,
  minStep = 1,
}) {
  const [hover, setHover] = useState(null);
  const max = Math.max(0, ...data.map((d) => d.value));
  const step = Math.max(minStep, niceStep(max / 4));
  const top = Math.max(step, Math.ceil(max / step) * step);
  const ticks = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);

  // Only label the tallest column; the rest live in the tooltip and table.
  const peak = max > 0 ? data.findLastIndex((d) => d.value === max) : -1;
  // At most ~5 evenly spaced x labels plus the last one, never crowding it,
  // so they fit even at phone width.
  const last = data.length - 1;
  const every = Math.max(1, Math.ceil(data.length / 5));
  const showX = (i) => i === last || (i % every === 0 && last - i >= every);

  return (
    <figure className="chart">
      <figcaption>
        <h3>{title}</h3>
        {subtitle && <p>{subtitle}</p>}
      </figcaption>

      <div className="chart-body">
        <div className="chart-plot">
          {ticks.map((v) => (
            <div key={v} className="chart-grid" style={{ bottom: `${(v / top) * 100}%` }}>
              <span>{axisFormat(v)}</span>
            </div>
          ))}

          <div className="chart-cols">
            {data.map((d, i) => (
              <div
                key={d.label}
                className={`chart-slot${hover === i ? " is-hover" : ""}`}
                tabIndex={0}
                aria-label={`${xLabel(d.label)}: ${format(d.value)}`}
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
              >
                <div className="chart-bar" style={{ height: `${(d.value / top) * 100}%` }}>
                  {i === peak && <span className="chart-cap">{format(d.value)}</span>}
                </div>
                {hover === i && (
                  <div
                    className={`chart-tip${i > data.length / 2 ? " is-left" : ""}`}
                    role="status"
                  >
                    <span>{xLabel(d.label)}</span>
                    <strong>{format(d.value)}</strong>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="chart-x">
          {data.map((d, i) => (
            <span key={d.label}>{showX(i) ? xLabel(d.label) : ""}</span>
          ))}
        </div>
      </div>

      <details className="chart-table">
        <summary>Show table</summary>
        <table>
          <tbody>
            {data.map((d) => (
              <tr key={d.label}>
                <th scope="row">{xLabel(d.label)}</th>
                <td>{format(d.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
