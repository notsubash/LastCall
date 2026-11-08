// Small drawings for the account and freeze moments, made from the logo's parts: stacked squares, the lifted pink square,
// the dashed gap it leaves. One stroke weight (1.5), the page's colours, motion only where motion is allowed (base.ts).

/**
 * Delete my data: one square thrown out of the stack along an arc (the dashed curve), two fading frames of it on the way,
 * the dashed gap left behind. It flies once and settles with a small overshoot.
 */
export function LeaveArt() {
  // The arc runs from the gap's centre (88, 60) through (98, 14) to where the square lands (132, 22).
  return (
    <svg class="fig fig-leave" viewBox="0 0 168 120" width="168" height="120" aria-hidden="true">
      <rect class="fig-solid" x="36" y="44" width="32" height="32" rx="8" />
      <rect class="fig-solid" x="36" y="80" width="32" height="32" rx="8" />
      <rect class="fig-solid" x="72" y="80" width="32" height="32" rx="8" />
      <rect class="fig-gap" x="73" y="45" width="30" height="30" rx="7" />
      <path class="fig-arc" d="M88 60 Q98 14 132 22" pathLength="1" />
      <rect class="fig-ghost fig-ghost-1" x="81" y="19" width="32" height="32" rx="8" transform="rotate(6 97 35)" />
      <rect class="fig-ghost fig-ghost-2" x="96" y="7" width="32" height="32" rx="8" transform="rotate(12 112 23)" />
      <g class="fig-away">
        <rect class="fig-lift" x="116" y="6" width="32" height="32" rx="8" transform="rotate(18 132 22)" />
      </g>
    </svg>
  );
}

/** Deleted: the stack is empty, only the dashed outlines left, and a tick. */
export function EmptyArt() {
  return (
    <svg class="fig fig-empty" viewBox="0 0 160 120" width="160" height="120" aria-hidden="true">
      {[
        [44, 20],
        [80, 20],
        [44, 56],
        [80, 56],
      ].map(([x, y], i) => (
        <rect class="fig-gap" x={x} y={y} width="32" height="32" rx="8" style={`animation-delay: ${120 + i * 90}ms`} />
      ))}
      <circle class="fig-ok" cx="122" cy="96" r="14" />
      <path class="fig-tick" d="M115 96.5 L120 101.5 L129.5 91" pathLength="1" />
    </svg>
  );
}

/** Hush: a departures board whose every status has turned to held, each with a pause mark. */
export function BoardArt() {
  const rows = [12, 34, 56];
  return (
    <svg class="fig fig-board" viewBox="0 0 136 84" width="136" height="84" aria-hidden="true">
      <rect class="fig-panel" x="0.75" y="0.75" width="134.5" height="82.5" rx="10" />
      {rows.map((y, i) => (
        <g>
          <rect class="fig-cell" x="10" y={y} width="12" height="16" rx="3" />
          <rect class="fig-cell" x="24" y={y} width="12" height="16" rx="3" />
          <path class="fig-line" d={`M10 ${y + 8} H36 M44 ${y + 8} H76`} />
          <g class="fig-flap" style={`animation-delay: ${200 + i * 140}ms`}>
            <rect class="fig-held" x="86" y={y} width="40" height="16" rx="3" />
            {/* A pause mark: two short bars, the queue hushed. */}
            <path class="fig-frost" d={`M103 ${y + 4} V${y + 12} M109 ${y + 4} V${y + 12}`} />
          </g>
        </g>
      ))}
    </svg>
  );
}
