import { TIER_ORDER, type RoundResult, type Tier } from '../shared/types';

export type LadderPhase =
  | 'basic'          // stages 1-5 of the current tier
  | 'hidden_bonus'    // stages 6-10, mandatory once unlocked, one mistake ends run
  | 'limit_break'     // stage 11, only reachable after boss tier's hidden bonus
  | 'tier_cleared'    // transient: basic 5 done, deciding bonus vs skip
  | 'run_complete'    // ladder fully cleared (limit break done) or game over
  | 'game_over';

export interface ClearedTierSnapshot {
  tier: Tier;
  totalTimeMs: number;
  score: number;
  clearedHiddenBonus: boolean;
}

export interface LadderState {
  tier: Tier;
  tierIndex: number;
  phase: LadderPhase;
  stageInTier: number;     // 1-5 for basic, 6-10 for hidden bonus, 11 for limit break
  results: RoundResult[];  // results for the CURRENT tier's basic 5 (resets each tier)
  clearedTierBadges: Set<Tier>;
  overallResults: RoundResult[]; // every round across the whole run, for scoring/history
  failed: boolean;
  reachedLimitBreak: boolean;
  clearedLimitBreak: boolean;
  /**
   * Snapshot of the most recently FULLY CLEARED tier (all 5 basic rounds, 100% accuracy).
   * This — never the live/possibly-partial `results` — is what should ever reach the
   * leaderboard. Stays null until the player clears at least one tier's basic 5 this run.
   */
  lastCleared: ClearedTierSnapshot | null;
}

export interface TierBenchmark {
  tier: Tier;
  medianTimeMs: number | null; // null = no community data yet, treat as auto-pass
}

/**
 * Drives the continuous Easy -> Medium -> Hard -> Boss -> (Limit Break) ladder.
 * Pure state machine — no rendering, no Phaser. The Game scene calls these
 * methods in response to round outcomes and renders based on the returned state.
 */
export class LadderEngine {
  private state: LadderState;
  private benchmarks: Map<Tier, number | null>;

  constructor(startTier: Tier, benchmarks: TierBenchmark[]) {
    this.benchmarks = new Map(benchmarks.map(b => [b.tier, b.medianTimeMs]));
    this.state = {
      tier: startTier,
      tierIndex: TIER_ORDER.indexOf(startTier),
      phase: 'basic',
      stageInTier: 1,
      results: [],
      clearedTierBadges: new Set(),
      overallResults: [],
      failed: false,
      reachedLimitBreak: false,
      clearedLimitBreak: false,
      lastCleared: null,
    };
  }

  getState(): Readonly<LadderState> {
    return this.state;
  }

  /** Call after every completed round (correct, failed, or timeout). */
  submitRoundResult(result: RoundResult): LadderState {
    this.state.overallResults.push(result);

    if (this.state.phase === 'basic') {
      this.state.results.push(result);

      if (result.status !== 'correct') {
        this.state.failed = true;
        this.state.phase = 'game_over';
        return this.state;
      }

      if (this.state.stageInTier < 5) {
        this.state.stageInTier++;
        return this.state;
      }

      // Cleared basic stage 5 of this tier — decide bonus vs skip
      this.state.phase = 'tier_cleared';
      this.state.lastCleared = {
        tier: this.state.tier,
        totalTimeMs: Math.round(this.state.results.reduce((a, r) => a + r.timeTaken * 1000, 0)),
        score: this.state.results.reduce((a, r) => a + r.points, 0),
        clearedHiddenBonus: false,
      };
      return this.state;
    }

    if (this.state.phase === 'hidden_bonus') {
      if (result.status !== 'correct') {
        // One mistake ends the run entirely — same strictness as original design
        this.state.failed = true;
        this.state.phase = 'game_over';
        return this.state;
      }

      if (this.state.stageInTier < 10) {
        this.state.stageInTier++;
        return this.state;
      }

      // Cleared all 5 hidden bonus stages — cosmetic badge earned
      this.state.clearedTierBadges.add(this.state.tier);
      if (this.state.lastCleared?.tier === this.state.tier) {
        this.state.lastCleared = { ...this.state.lastCleared, clearedHiddenBonus: true };
      }
      this.advanceAfterTierFullyResolved();
      return this.state;
    }

    if (this.state.phase === 'limit_break') {
      if (result.status !== 'correct') {
        this.state.failed = true;
      } else {
        this.state.clearedLimitBreak = true;
      }
      this.state.phase = 'run_complete';
      return this.state;
    }

    return this.state;
  }

  /**
   * Called by the UI once the "tier_cleared" transient phase has been shown,
   * to resolve whether hidden bonus stages unlock or the player skips ahead.
   */
  resolveTierClearedTransition(): LadderState {
    if (this.state.phase !== 'tier_cleared') return this.state;

    const beatsBenchmark = this.checkBenchmark();

    if (beatsBenchmark) {
      this.state.phase = 'hidden_bonus';
      this.state.stageInTier = 6;
      return this.state;
    }

    // Did not beat benchmark: no penalty, no badge, skip straight ahead — never blocked
    this.advanceAfterTierFullyResolved();
    return this.state;
  }

  private checkBenchmark(): boolean {
    const medianMs = this.benchmarks.get(this.state.tier);
    if (medianMs === null || medianMs === undefined) return true; // no data yet = auto-qualify
    const totalMs = this.state.results.reduce((a, r) => a + r.timeTaken * 1000, 0);
    return totalMs <= medianMs;
  }

  /** Moves to the next tier, or into Limit Break if Boss's bonus stages were just cleared, or completes the run. */
  private advanceAfterTierFullyResolved(): void {
    const isBossTier = this.state.tier === 'boss';

    if (isBossTier) {
      // Boss tier resolved (whether via bonus clear or benchmark-skip).
      // Limit Break is ONLY reachable if boss's hidden bonus stages were cleared.
      if (this.state.clearedTierBadges.has('boss')) {
        this.state.phase = 'limit_break';
        this.state.stageInTier = 11;
        this.state.reachedLimitBreak = true;
      } else {
        this.state.phase = 'run_complete';
      }
      return;
    }

    // Advance to next tier in the ladder
    this.state.tierIndex++;
    this.state.tier = TIER_ORDER[this.state.tierIndex];
    this.state.phase = 'basic';
    this.state.stageInTier = 1;
    this.state.results = [];
  }

  /** True highest tier reached this run — used to persist highestUnlockedTier (never regresses). */
  getHighestTierReachedThisRun(): Tier {
    return this.state.tier;
  }

  hasLimitBreakAward(): boolean {
    return this.state.clearedLimitBreak;
  }

  /**
   * The tier/time/score that should actually reach the leaderboard — the most
   * recent FULL clear this run, or null if the player hasn't cleared any tier's
   * basic 5 yet. Never derived from `results`/`overallResults` directly, since
   * those can hold partial/failed-run data.
   */
  getLastClearedSnapshot(): ClearedTierSnapshot | null {
    return this.state.lastCleared;
  }
}

/** Merge a newly-reached tier into a player's permanently saved progress (never regresses). */
export function mergeHighestUnlockedTier(saved: Tier, reachedThisRun: Tier): Tier {
  return TIER_ORDER.indexOf(reachedThisRun) > TIER_ORDER.indexOf(saved) ? reachedThisRun : saved;
}
