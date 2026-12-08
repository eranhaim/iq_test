import { useId } from "react";

/**
 * Board symbols as inline SVG. Shapes and fills differ by form, not only by
 * colour, so they read in greyscale and for colour-blind players.
 */
const STROKE = 6;

function Stripes({ id }) {
  return (
    <defs>
      <pattern id={id} width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="10" height="10" fill="#fff" />
        <rect width="5" height="10" fill="currentColor" />
      </pattern>
    </defs>
  );
}

const shapes = {
  circle: (fill) => <circle cx="50" cy="50" r="34" fill={fill} stroke="currentColor" strokeWidth={STROKE} />,
  triangle: (fill) => <polygon points="50,12 88,84 12,84" fill={fill} stroke="currentColor" strokeWidth={STROKE} strokeLinejoin="round" />,
  square: (fill) => <rect x="17" y="17" width="66" height="66" rx="4" fill={fill} stroke="currentColor" strokeWidth={STROKE} />,
  diamond: (fill) => <polygon points="50,10 90,50 50,90 10,50" fill={fill} stroke="currentColor" strokeWidth={STROKE} strokeLinejoin="round" />,
  arrowUp: (fill) => <polygon points="50,10 88,52 64,52 64,90 36,90 36,52 12,52" fill={fill} stroke="currentColor" strokeWidth={STROKE} strokeLinejoin="round" />,
  arrowDown: (fill) => <polygon points="50,90 88,48 64,48 64,10 36,10 36,48 12,48" fill={fill} stroke="currentColor" strokeWidth={STROKE} strokeLinejoin="round" />,
};

/** shape: circle | triangle | square | diamond | arrowUp | arrowDown; fill: solid | hollow | striped */
export function Glyph({ shape, fill = "solid", size = "100%", label }) {
  const patternId = `stripes-${useId().replace(/:/g, "")}`;
  const paint = fill === "hollow" ? "#fff" : fill === "striped" ? `url(#${patternId})` : "currentColor";
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      className="tr-symbol"
    >
      {fill === "striped" && <Stripes id={patternId} />}
      {shapes[shape](paint)}
    </svg>
  );
}

/** Shifted Window symbols 0..3. */
export const WINDOW_SHAPES = ["circle", "triangle", "square", "diamond"];

/** Dock Scan symbols 0..3. */
export const DOCK_SYMBOLS = [
  { shape: "circle", fill: "hollow" },
  { shape: "triangle", fill: "striped" },
  { shape: "triangle", fill: "hollow" },
  { shape: "circle", fill: "striped" },
];

/** Signal or Hold stimuli. */
export const SIGNAL_SYMBOLS = {
  arrowUp: { shape: "arrowUp", fill: "solid" },
  arrowDown: { shape: "arrowDown", fill: "solid" },
  circle: { shape: "circle", fill: "solid" },
  stripedUp: { shape: "arrowUp", fill: "striped" },
  hollowUp: { shape: "arrowUp", fill: "hollow" },
  stripedDown: { shape: "arrowDown", fill: "striped" },
};
