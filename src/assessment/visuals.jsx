import { fill, useI18n } from "../i18n/I18nProvider";

/**
 * Stimulus drawings, following the content's construction rules: cells are
 * numbered from 1, row by row, left to right, top to bottom in every
 * language, and drawings are never mirrored for right-to-left pages.
 */

const MARGIN = 16;
const SIZE = 240;

/**
 * A square board. `marked` cells get a dark disc; `lit` cells are filled
 * (memory exposure); every cell shows its number unless `numbers` is false.
 */
export function Board({ size, marked = [], lit = [], numbers = true, label, small = false }) {
  const step = (SIZE - 2 * MARGIN) / size;
  const cells = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const id = r * size + c + 1;
      const x = MARGIN + c * step;
      const y = MARGIN + r * step;
      const isMarked = marked.includes(id);
      const isLit = lit.includes(id);
      cells.push(
        <g key={id}>
          <rect x={x} y={y} width={step} height={step} fill={isLit ? "#14595b" : "#ffffff"} stroke="#334155" strokeWidth="2" />
          {isMarked && <circle cx={x + step / 2} cy={y + step / 2} r={0.19 * step} fill="#172554" />}
          {numbers && (
            <text
              x={x + (isMarked ? 9 : step / 2)}
              y={y + (isMarked ? 19 : step / 2 + 5)}
              fontSize={Math.max(11, Math.min(15, step / 4))}
              textAnchor={isMarked ? "start" : "middle"}
              fill={isLit ? "#ffffff" : "#475569"}
            >
              {id}
            </text>
          )}
        </g>,
      );
    }
  }
  return (
    <svg
      className={`as-board${small ? " is-small" : ""}`}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      dir="ltr"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <rect width={SIZE} height={SIZE} fill="#ffffff" />
      {cells}
    </svg>
  );
}

/** "Marked cells: 1, 2" for screen readers (structure only, never the answer). */
export function useCellsLabel() {
  const { t } = useI18n();
  return (cells) =>
    cells.length
      ? fill(t("assessment.cellsLabel", "Board with marked cells: {cells}"), { cells: cells.join(", ") })
      : t("assessment.emptyBoard", "Empty board");
}

const DARK = "#172554";

function Shape({ shape, solid, x, y }) {
  const style = { fill: solid ? DARK : "#ffffff", stroke: DARK, strokeWidth: 2 };
  if (shape === 0) return <circle cx={x} cy={y} r="10" {...style} />;
  if (shape === 1) return <polygon points={`${x},${y - 11} ${x - 11},${y + 9} ${x + 11},${y + 9}`} {...style} />;
  return <rect x={x - 10} y={y - 10} width="20" height="20" {...style} />;
}

function Group({ tuple, cx, y }) {
  const [shape, fillKind, count] = tuple;
  const first = cx - ((count - 1) * 34) / 2;
  return Array.from({ length: count }, (_, i) => (
    <Shape key={i} shape={shape} solid={fillKind === 1} x={first + i * 34} y={y} />
  ));
}

/**
 * Before → after examples (abstract items). The question text already
 * describes each example, so the drawing is hidden from screen readers.
 */
export function ShapeTransitions({ pairs }) {
  const height = 70 * pairs.length;
  return (
    <svg className="as-shapes" viewBox={`0 0 360 ${height}`} dir="ltr" aria-hidden="true" focusable="false">
      <rect width="360" height={height} fill="#ffffff" />
      {pairs.map(([before, after], row) => {
        const y = 35 + row * 70;
        return (
          <g key={row}>
            <Group tuple={before} cx={88} y={y} />
            <path d={`M166 ${y} H190 M184 ${y - 6} L192 ${y} L184 ${y + 6}`} stroke="#334155" strokeWidth="2" fill="none" />
            <Group tuple={after} cx={272} y={y} />
          </g>
        );
      })}
    </svg>
  );
}
