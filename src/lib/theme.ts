/**
 * Digit Dash — "Departure Board" design system.
 * A mechanical split-flap instrument-panel identity: warm charcoal casing,
 * ivory flap tiles, signal-light accent colors tied to real meaning
 * (amber = active/pending, green = on-time/correct, vermilion = cancelled/wrong).
 */
export const theme = {
  color: {
    boardBlack: '#14120F',
    boardBlackRaised: '#1B1814', // slightly lighter panel surface
    casing: '#0F0D0B',           // deepest recess (timer wells, input tray)
    flapIvory: '#EDE6D6',
    flapIvoryDim: '#D8CFBB',
    ink: '#1F1B16',
    inkFaint: '#5C5548',
    signalAmber: '#E8A33D',
    signalAmberDim: 'rgba(232,163,61,0.15)',
    trackGreen: '#3C5A45',
    trackGreenBright: '#5B8A6C',
    alertVermilion: '#C1442E',
    alertVermilionDim: 'rgba(193,68,46,0.15)',
    hairline: 'rgba(237,230,214,0.08)',
    hairlineStrong: 'rgba(237,230,214,0.16)',
    textMuted: '#8A8375',
    textFaint: '#5C5548',
  },
  font: {
    display: `'Big Shoulders Display', sans-serif`, // condensed industrial headers/labels
    flap: `'Space Grotesk', sans-serif`,             // tabular numerals on flap tiles
    mono: `'JetBrains Mono', monospace`,             // ticket-stub metadata
  },
} as const;

export function boardPanel(extra = ''): string {
  return `background:${theme.color.boardBlackRaised};border:1px solid ${theme.color.hairline};
    border-radius:6px;${extra}`;
}

export function eyebrow(text: string, color: string = theme.color.signalAmber): string {
  return `<span style="font-family:${theme.font.mono};font-size:9px;font-weight:700;
    letter-spacing:0.22em;text-transform:uppercase;color:${color};">${text}</span>`;
}

/** A rubber ink-stamp label for round/run outcomes — replaces emoji-driven status text. */
export function stamp(text: string, tone: 'go' | 'stop' | 'wait'): string {
  const color =
    tone === 'go' ? theme.color.trackGreenBright : tone === 'stop' ? theme.color.alertVermilion : theme.color.signalAmber;
  return `
    <div style="
      display:inline-block;padding:6px 18px;border:3px solid ${color};border-radius:4px;
      color:${color};font-family:${theme.font.display};font-weight:800;font-size:20px;
      letter-spacing:0.1em;text-transform:uppercase;transform:rotate(-6deg);
      animation:stampIn 0.35s cubic-bezier(.2,.9,.3,1.2);
      box-shadow:0 0 0 1px ${color}40 inset;
    ">${text}</div>`;
}
