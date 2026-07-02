import { supabase } from './supabaseClient';
import { lsKey, type PlatformAdapter } from './platformAdapter';
import type { LadderEntry, SquadEntry, TierRunMeta, Tier } from '../shared/types';

const FREE_QUITS_ALLOWANCE = 3; // tune during testing per spec notes

function tierRank(t: Tier): number {
  return { easy: 1, medium: 2, hard: 3, boss: 4 }[t];
}

/**
 * Default adapter for the standalone digitdash67.com site.
 * Leaderboard/save -> Supabase. Ads -> rewarded-ad slot (wire up your chosen
 * network's SDK inside showRewardedAd/showInterstitialAd; interstitials are
 * intentionally avoided in the core loop per the rewarded-ad-preferred model).
 */
export class StandaloneAdapter implements PlatformAdapter {
  readonly kind = 'standalone' as const;

  // ── Ads ──────────────────────────────────────────────────────────────
  async showRewardedAd(): Promise<boolean> {
    // TODO: integrate chosen rewarded-ad network (e.g. AdinPlay, Google Ad Manager
    // rewarded web ads). This stub simulates a watched ad so the unlock flow
    // is testable end-to-end before ad network credentials are wired in.
    return new Promise(resolve => {
      console.info('[DigitDash] Showing rewarded ad (stub)…');
      setTimeout(() => resolve(true), 800);
    });
  }

  async showInterstitialAd(): Promise<void> {
    // Intentionally unused in the core quit/retry loop per the rewarded-ad-preferred
    // design, but kept here so the abstraction is portal-ready.
  }

  notifyGameplayStart(): void {}
  notifyGameplayStop(): void {}

  // ── Leaderboard ──────────────────────────────────────────────────────
  async fetchLadder(limit = 20): Promise<LadderEntry[]> {
    const { data, error } = await supabase
      .from('ladder_leaderboard')
      .select('*')
      .limit(200); // pull more than needed, sort client-side by tier rank then time

    if (error) {
      console.error('[DigitDash] fetchLadder error', error);
      return [];
    }

    const rows = (data ?? [])
      .sort((a, b) => {
        const tierDiff = tierRank(b.highest_tier as Tier) - tierRank(a.highest_tier as Tier);
        if (tierDiff !== 0) return tierDiff;
        return a.best_total_time_ms - b.best_total_time_ms;
      })
      .slice(0, limit);

    return rows.map(r => ({
      userId: r.user_id,
      username: r.username,
      highestTier: r.highest_tier as Tier,
      clearedHiddenBonusTiers: (r.cleared_hidden_bonus_tiers ?? []) as Tier[],
      hasLimitBreakAward: r.has_limit_break_award,
      bestTotalTimeMs: r.best_total_time_ms,
      score: r.score,
      updatedAt: r.updated_at,
    }));
  }

  async fetchSquad(userId: string, limit = 50): Promise<SquadEntry[]> {
    const { data: invitees, error } = await supabase
      .from('profiles')
      .select('user_id, username')
      .eq('invited_by', userId)
      .limit(limit);

    if (error || !invitees?.length) return [];

    const ids = invitees.map(i => i.user_id);
    const { data: ladderRows } = await supabase
      .from('ladder_leaderboard')
      .select('*')
      .in('user_id', ids);

    const ladderById = new Map((ladderRows ?? []).map(r => [r.user_id, r]));

    return invitees
      .map(inv => {
        const r = ladderById.get(inv.user_id);
        if (!r) return null;
        const entry: SquadEntry = {
          userId: r.user_id,
          username: r.username,
          highestTier: r.highest_tier as Tier,
          clearedHiddenBonusTiers: (r.cleared_hidden_bonus_tiers ?? []) as Tier[],
          hasLimitBreakAward: r.has_limit_break_award,
          bestTotalTimeMs: r.best_total_time_ms,
          score: r.score,
          updatedAt: r.updated_at,
        };
        return entry;
      })
      .filter((e): e is SquadEntry => e !== null)
      .sort((a, b) => tierRank(b.highestTier) - tierRank(a.highestTier) || a.bestTotalTimeMs - b.bestTotalTimeMs);
  }

  async submitTierRun(meta: TierRunMeta): Promise<LadderEntry[]> {
    // Always log the raw attempt (feeds the dynamic community-median benchmark view,
    // which itself filters to cleared_basic=true runs only).
    await supabase.from('tier_runs').insert({
      user_id: meta.userId,
      tier: meta.tier,
      total_time_ms: meta.totalTimeMs,
      cleared_basic: meta.clearedBasic,
      beat_benchmark: meta.beatBenchmark,
      cleared_hidden_bonus: meta.clearedHiddenBonus,
      reached_limit_break: meta.reachedLimitBreak,
      cleared_limit_break: meta.clearedLimitBreak,
    });

    // CRITICAL: an unclearedBasic (partial/failed) run must NEVER touch the public
    // ladder leaderboard. Its "total time" only covers whatever rounds were attempted
    // before failing — comparing that against a genuine 5-round clear is apples to
    // oranges, and previously caused fast partial attempts to outrank slower full clears.
    if (!meta.clearedBasic) {
      return this.fetchLadder();
    }

    // Upsert the combined ladder leaderboard row, but only if this run improves
    // the player's standing (higher tier, or same tier + faster time)
    const { data: existing } = await supabase
      .from('ladder_leaderboard')
      .select('*')
      .eq('user_id', meta.userId)
      .maybeSingle();

    const newTierRank = tierRank(meta.tier);
    const shouldUpdate =
      !existing ||
      newTierRank > tierRank(existing.highest_tier as Tier) ||
      (newTierRank === tierRank(existing.highest_tier as Tier) && meta.totalTimeMs < existing.best_total_time_ms);

    if (shouldUpdate) {
      const clearedHiddenBonusTiers = new Set<string>(existing?.cleared_hidden_bonus_tiers ?? []);
      if (meta.clearedHiddenBonus) clearedHiddenBonusTiers.add(meta.tier);

      await supabase.from('ladder_leaderboard').upsert(
        {
          user_id: meta.userId,
          username: meta.username,
          highest_tier: meta.tier,
          best_total_time_ms: meta.totalTimeMs,
          score: Math.max(meta.score, existing?.score ?? 0),
          cleared_hidden_bonus_tiers: Array.from(clearedHiddenBonusTiers),
          has_limit_break_award: meta.clearedLimitBreak || !!existing?.has_limit_break_award,
        },
        { onConflict: 'user_id' }
      );
    }

    return this.fetchLadder();
  }

  async fetchTierBenchmark(tier: Tier): Promise<number | null> {
    const { data, error } = await supabase
      .from('tier_benchmarks')
      .select('median_time_ms')
      .eq('tier', tier)
      .maybeSingle();
    if (error || !data) return null;
    return data.median_time_ms;
  }

  // ── Save data ────────────────────────────────────────────────────────
  async saveProgress(userId: string, key: string, value: unknown): Promise<void> {
    if (key === 'ladder_progress') {
      const v = value as {
        highestUnlockedTier: Tier;
        badges: Partial<Record<Tier, boolean>>;
        hasLimitBreakAward: boolean;
      };
      await supabase.from('player_progress').upsert(
        {
          user_id: userId,
          highest_unlocked_tier: v.highestUnlockedTier,
          badge_easy: !!v.badges.easy,
          badge_medium: !!v.badges.medium,
          badge_hard: !!v.badges.hard,
          badge_boss: !!v.badges.boss,
          has_limit_break_award: v.hasLimitBreakAward,
        },
        { onConflict: 'user_id' }
      );
      return;
    }
    // Generic fallback for anything else — local only (extend with a jsonb column if needed)
    localStorage.setItem(lsKey(userId, key), JSON.stringify(value));
  }

  async loadProgress<T>(userId: string, key: string): Promise<T | null> {
    if (key === 'ladder_progress') {
      const { data, error } = await supabase
        .from('player_progress')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();
      if (error || !data) return null;
      return {
        highestUnlockedTier: data.highest_unlocked_tier as Tier,
        badges: {
          easy: data.badge_easy,
          medium: data.badge_medium,
          hard: data.badge_hard,
          boss: data.badge_boss,
        },
        hasLimitBreakAward: data.has_limit_break_award,
      } as unknown as T;
    }
    const raw = localStorage.getItem(lsKey(userId, key));
    return raw ? (JSON.parse(raw) as T) : null;
  }

  // ── Quit/retry gating ───────────────────────────────────────────────
  getFreeQuitsRemaining(userId: string): number {
    const raw = localStorage.getItem(lsKey(userId, 'quits_used'));
    const used = raw ? parseInt(raw, 10) : 0;
    return Math.max(0, FREE_QUITS_ALLOWANCE - used);
  }

  consumeFreeQuit(userId: string): void {
    const raw = localStorage.getItem(lsKey(userId, 'quits_used'));
    const used = raw ? parseInt(raw, 10) : 0;
    localStorage.setItem(lsKey(userId, 'quits_used'), String(used + 1));
  }

  hasUnlimitedQuitRetry(userId: string): boolean {
    return localStorage.getItem(lsKey(userId, 'unlimited_quit_retry')) === '1';
  }

  grantUnlimitedQuitRetry(userId: string): void {
    localStorage.setItem(lsKey(userId, 'unlimited_quit_retry'), '1');
    // Tie the unlock to the Supabase account too, so it survives device switches
    // for logged-in (non-guest) users.
    supabase
      .from('player_progress')
      .upsert({ user_id: userId, unlimited_quit_retry: true }, { onConflict: 'user_id' })
      .then(() => {}, () => {});
  }

  /** Called on login to sync a server-side unlock down into localStorage. */
  async syncQuitRetryUnlock(userId: string): Promise<void> {
    const { data } = await supabase
      .from('player_progress')
      .select('unlimited_quit_retry')
      .eq('user_id', userId)
      .maybeSingle();
    if (data?.unlimited_quit_retry) {
      localStorage.setItem(lsKey(userId, 'unlimited_quit_retry'), '1');
    }
  }
}

export const platform = new StandaloneAdapter();
