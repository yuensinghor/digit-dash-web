import type { Tier } from '../shared/types';

interface Equation {
  equation: string;
  targetAnswer: string;
}

function rnd(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function fmt(n: number): string {
  // Keep at most 2 decimal places, trim trailing zeros, no scientific notation
  const rounded = Math.round(n * 100) / 100;
  return String(rounded);
}

/**
 * Generates an arithmetic "decode" equation whose difficulty scales with tier.
 * Easy: single-digit add/sub. Medium: two-digit, +/-, occasional decimals.
 * Hard: three-digit, mixed +/-, more decimals. Boss: multi-step chained operations.
 */
export function generateEquation(tier: Tier): Equation {
  switch (tier) {
    case 'easy': {
      const a = rnd(1, 9);
      const b = rnd(1, 9);
      const op = Math.random() < 0.5 ? '+' : '-';
      const [x, y] = op === '-' && a < b ? [b, a] : [a, b];
      const answer = op === '+' ? x + y : x - y;
      return { equation: `${x} ${op} ${y}`, targetAnswer: fmt(answer) };
    }
    case 'medium': {
      const useDecimal = Math.random() < 0.35;
      const a = rnd(10, 99);
      const b = rnd(10, 99);
      const op = Math.random() < 0.5 ? '+' : '-';
      const [x, y] = op === '-' && a < b ? [b, a] : [a, b];
      const answer = op === '+' ? x + y : x - y;
      if (useDecimal) {
        const dx = rnd(1, 9) / 10;
        return { equation: `${x}.${dx * 10} ${op} ${y}`, targetAnswer: fmt(answer + dx) };
      }
      return { equation: `${x} ${op} ${y}`, targetAnswer: fmt(answer) };
    }
    case 'hard': {
      const a = rnd(10, 999);
      const b = rnd(10, 999);
      const c = rnd(1, 50);
      const op1 = Math.random() < 0.5 ? '+' : '-';
      const op2 = Math.random() < 0.5 ? '+' : '-';
      let result = a;
      result = op1 === '+' ? result + b : result - b;
      result = op2 === '+' ? result + c : result - c;
      return { equation: `${a} ${op1} ${b} ${op2} ${c}`, targetAnswer: fmt(result) };
    }
    case 'boss': {
      const a = rnd(50, 999);
      const b = rnd(10, 500);
      const c = rnd(5, 99);
      const d = rnd(1, 50);
      const ops = ['+', '-', '+'].sort(() => Math.random() - 0.5);
      let result = a;
      const parts = [String(a)];
      [b, c, d].forEach((v, i) => {
        const op = ops[i % ops.length];
        result = op === '+' ? result + v : result - v;
        parts.push(op, String(v));
      });
      return { equation: parts.join(' '), targetAnswer: fmt(result) };
    }
  }
}

// Base time limit (seconds) for standard stages 1-5, per tier.
// Ramps down slightly stage-over-stage within the tier for escalating pressure.
const BASE_TIME_LIMIT: Record<Tier, number> = {
  easy: 4.5,
  medium: 6.5,
  hard: 8.5,
  boss: 11,
};

export function getTimeLimit(tier: Tier, roundIndex: number): number {
  const base = BASE_TIME_LIMIT[tier];
  const rampDown = (roundIndex - 1) * 0.15; // slight tightening across rounds 1-5
  return Math.max(1.5, base - rampDown);
}

// Hidden bonus stages 6-10: multiplier tightens time each stage (0.90^n of the tier base)
export function getEndlessTimeLimit(tier: Tier, roundIndex: number): number {
  const base = BASE_TIME_LIMIT[tier];
  const bonusStageNum = roundIndex - 5; // 1..5 within stages 6-10
  return Math.max(1.0, base * Math.pow(0.9, bonusStageNum));
}

// Limit Break (stage 11): theoretically-unachievable-by-human-hands tight window
export const LIMIT_BREAK_LIMITS: Record<Tier, number> = {
  easy: 1.2,
  medium: 1.4,
  hard: 1.6,
  boss: 1.8,
};
