import { useId } from "react";

type Props = {
  color: string;
  talking?: boolean;
  listening?: boolean;
  size?: number;
  turned?: boolean;
  /** The face alone, without the hat, hands and shadow. */
  plain?: boolean;
};

/**
 * Our companion: a coin-gold diamond creature with a small diamond hat and diamond hands.
 * Drawn from the diamond motif only; it is not the BNB logo.
 */
export function Character({ color, talking, listening, size = 260, turned, plain }: Props) {
  const id = useId().replace(/:/g, "");
  const fill = `url(#g${id})`;
  return (
    <div
      className={`character${talking ? " is-talking" : ""}${listening ? " is-listening" : ""}${turned ? " is-turned" : ""}`}
      style={{ width: size, height: size }}
    >
      <svg viewBox={plain ? "36 42 128 128" : "0 0 200 200"} width="100%" height="100%" aria-hidden="true">
        <defs>
          <linearGradient id={`g${id}`} x1="0.15" y1="0" x2="0.85" y2="1">
            <stop offset="0%" stopColor="#fff6cf" />
            <stop offset="38%" stopColor={color} />
            <stop offset="100%" stopColor="#c98f00" />
          </linearGradient>
        </defs>
        {!plain && <ellipse className="character-shadow" cx="100" cy="190" rx="46" ry="6" fill="#181a20" opacity="0.1" />}
        <g className="character-body">
          {!plain && <rect className="character-hat" x="-11" y="-11" width="22" height="22" rx="5" fill={fill} transform="translate(100 20) rotate(45)" />}
          <rect x="-50" y="-50" width="100" height="100" rx="26" fill={fill} transform="translate(100 106) rotate(45)" />
          <rect
            x="-38"
            y="-38"
            width="76"
            height="76"
            rx="19"
            fill="none"
            stroke="#fff"
            strokeOpacity="0.45"
            strokeWidth="2.5"
            transform="translate(100 106) rotate(45)"
          />
          <g className="character-face">
            <g className="character-eyes">
              <ellipse cx="85" cy="100" rx="6.5" ry="8.5" fill="#181a20" />
              <ellipse cx="115" cy="100" rx="6.5" ry="8.5" fill="#181a20" />
              <circle cx="87.4" cy="96.6" r="2.3" fill="#fff" />
              <circle cx="117.4" cy="96.6" r="2.3" fill="#fff" />
            </g>
            <ellipse cx="74" cy="115" rx="7" ry="4" fill="#ff7a59" opacity="0.35" />
            <ellipse cx="126" cy="115" rx="7" ry="4" fill="#ff7a59" opacity="0.35" />
            <path className="character-mouth" d="M93 116q7 6 14 0" stroke="#181a20" strokeWidth="3" fill="none" strokeLinecap="round" />
            <ellipse className="character-mouth-open" cx="100" cy="119" rx="6" ry="4.5" fill="#181a20" />
          </g>
          {!plain && <>
            <rect className="character-hand-l" x="-11" y="-11" width="22" height="22" rx="5" fill={fill} transform="translate(26 132) rotate(45)" />
            <g className="character-hand-r">
              <rect x="-11" y="-11" width="22" height="22" rx="5" fill={fill} transform="translate(174 132) rotate(45)" />
            </g>
          </>}
        </g>
      </svg>
    </div>
  );
}
