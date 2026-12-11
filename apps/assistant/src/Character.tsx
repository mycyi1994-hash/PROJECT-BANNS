type Props = {
  color: string;
  talking?: boolean;
  listening?: boolean;
  size?: number;
  turned?: boolean;
};

/** Our own companion: a soft round creature drawn in SVG, animated with CSS. */
export function Character({ color, talking, listening, size = 260, turned }: Props) {
  return (
    <div
      className={`character${talking ? " is-talking" : ""}${listening ? " is-listening" : ""}${turned ? " is-turned" : ""}`}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 200 200" width="100%" height="100%" aria-hidden="true">
        <defs>
          <radialGradient id="body" cx="38%" cy="30%" r="75%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="55%" stopColor={color} />
            <stop offset="100%" stopColor="#c9ced8" />
          </radialGradient>
        </defs>
        <ellipse className="character-shadow" cx="100" cy="186" rx="52" ry="7" fill="#0d0d0d" opacity="0.08" />
        <g className="character-body">
          <ellipse cx="62" cy="40" rx="13" ry="20" fill="url(#body)" transform="rotate(-18 62 40)" />
          <ellipse cx="138" cy="40" rx="13" ry="20" fill="url(#body)" transform="rotate(18 138 40)" />
          <path
            d="M100 30c44 0 70 32 70 76 0 46-30 72-70 72s-70-26-70-72c0-44 26-76 70-76Z"
            fill="url(#body)"
            stroke="#0d0d0d"
            strokeOpacity="0.06"
          />
          <g className="character-face">
            <g className="character-eyes">
              <ellipse cx="78" cy="98" rx="7" ry="9" fill="#0d0d0d" />
              <ellipse cx="122" cy="98" rx="7" ry="9" fill="#0d0d0d" />
              <circle cx="80.5" cy="94.5" r="2.4" fill="#fff" />
              <circle cx="124.5" cy="94.5" r="2.4" fill="#fff" />
            </g>
            <ellipse cx="66" cy="116" rx="9" ry="5" fill="#ff8a7a" opacity="0.35" />
            <ellipse cx="134" cy="116" rx="9" ry="5" fill="#ff8a7a" opacity="0.35" />
            <path className="character-mouth" d="M92 118q8 7 16 0" stroke="#0d0d0d" strokeWidth="3" fill="none" strokeLinecap="round" />
            <ellipse className="character-mouth-open" cx="100" cy="121" rx="7" ry="5" fill="#0d0d0d" />
          </g>
          <ellipse cx="52" cy="150" rx="11" ry="14" fill="url(#body)" className="character-hand-l" />
          <ellipse cx="148" cy="150" rx="11" ry="14" fill="url(#body)" className="character-hand-r" />
        </g>
      </svg>
    </div>
  );
}
