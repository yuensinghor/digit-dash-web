import type { LadderEntry, SquadEntry, TierRunMeta, Tier } from '../shared/types';

/**
 * Everything that differs between "standalone site" and "portal build"
 * (Poki, CrazyGames, etc.) lives behind this interface. Scenes and game
 * logic only ever talk to `platform`, never to Supabase or an ad SDK
 * directly — swapping the adapter is the only change needed to retarget
 * a portal.
 */
export interface PlatformAdapter {
  readonly kind: 'standalone' | 'poki' | 'crazygames';

  // ── Ads ──────────────────────────────────────────────────────────────
  /** Resolves true if the reward should be granted (ad watched to completion). */
  showRewardedAd(): Promise<boolean>;
  showInterstitialAd(): Promise<void>;
  /** Call once per gameplay "round" start/stop, some portals use this for ad pacing. */
  notifyGameplayStart(): void;
  notifyGameplayStop(): void;

  // ── Leaderboard ──────────────────────────────────────────────────────
  fetchLadder(limit?: number): Promise<LadderEntry[]>;
  fetchSquad(userId: string, limit?: number): Promise<SquadEntry[]>;
  submitTierRun(meta: TierRunMeta): Promise<LadderEntry[]>;
  fetchTierBenchmark(tier: Tier): Promise<number | null>;

  // ── Save data ────────────────────────────────────────────────────────
  saveProgress(userId: string, key: string, value: unknown): Promise<void>;
  loadProgress<T>(userId: string, key: string): Promise<T | null>;

  // ── Quit/retry gating (free quits then rewarded-ad unlock) ────────────
  getFreeQuitsRemaining(userId: string): number;
  consumeFreeQuit(userId: string): void;
  hasUnlimitedQuitRetry(userId: string): boolean;
  grantUnlimitedQuitRetry(userId: string): void;
}

/** Small local-storage helper shared by adapters for save/quit-gating fallback. */
export function lsKey(userId: string, key: string): string {
  return `dd_${userId}_${key}`;
}
