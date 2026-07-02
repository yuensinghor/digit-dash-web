import Phaser from 'phaser';
import { platform } from '../lib/standaloneAdapter';
import { getIdentity } from '../game';
import { buildInviteLink } from '../lib/identity';
import { AudioManager } from '../lib/audio';
import { mergeHighestUnlockedTier } from '../lib/ladderEngine';
import type { ClearedTierSnapshot } from '../lib/ladderEngine';
import { theme, eyebrow, boardPanel } from '../lib/theme';
import type { LadderEntry, Tier } from '../shared/types';

interface SceneData {
  snapshot: ClearedTierSnapshot | null;
  unlockedTierReached: Tier;
  username: string;
  audio: AudioManager;
  attemptAccuracy: number;
  badgesEarned: Set<Tier>;
  hasLimitBreakAward: boolean;
}

const TIER_LABELS: Record<Tier, string> = { easy: 'EASY', medium: 'MEDIUM', hard: 'HARD', boss: 'BOSS' };
const TIER_GATE: Record<Tier, number> = { easy: 1, medium: 2, hard: 3, boss: 4 };

export class GameOver extends Phaser.Scene {
  private containerEl!: HTMLDivElement;
  private audio!: AudioManager;
  private sceneData!: SceneData;

  constructor() {
    super('GameOver');
  }

  init(data: SceneData) {
    this.sceneData = data;
    this.audio = data.audio ?? new AudioManager();
  }

  create() {
    const c = theme.color;
    const container = document.createElement('div');
    container.id = 'gameover-ui';
    container.style.cssText = `
      position:absolute;inset:0;overflow-y:auto;overflow-x:hidden;background:${c.boardBlack};
      display:flex;flex-direction:column;align-items:center;
      font-family:${theme.font.mono};color:${c.flapIvory};
      user-select:none;-webkit-user-select:none;
    `;
    document.getElementById('game-container')?.appendChild(container);
    this.containerEl = container;

    if (this.sceneData.snapshot) {
      this.buildClearedUI(this.sceneData.snapshot);
      this.audio.playVictory();
      this.submitAndRefresh(this.sceneData.snapshot);
    } else {
      this.buildNoClearUI();
    }

    this.persistUnlockProgress();
  }

  shutdown() {
    this.containerEl?.remove();
  }

  /** Permanent gate-unlock progress is structural (only advances via genuine clears)
   *  and always safe to persist, independent of whether THIS run's leaderboard entry qualifies. */
  private persistUnlockProgress() {
    const identity = getIdentity();
    if (!identity) return;

    const { unlockedTierReached, badgesEarned, hasLimitBreakAward } = this.sceneData;
    const savedTier: Tier = this.game.registry.get('highestUnlockedTier') ?? 'easy';
    const newHighest = mergeHighestUnlockedTier(savedTier, unlockedTierReached);
    const savedBadges = this.game.registry.get('tierBadges') ?? {};
    const mergedBadges = { ...savedBadges };
    badgesEarned.forEach(t => { mergedBadges[t] = true; });
    const savedAward = this.game.registry.get('hasLimitBreakAward') ?? false;
    const mergedAward = savedAward || hasLimitBreakAward;

    this.game.registry.set('highestUnlockedTier', newHighest);
    this.game.registry.set('tierBadges', mergedBadges);
    this.game.registry.set('hasLimitBreakAward', mergedAward);

    platform.saveProgress(identity.userId, 'ladder_progress', {
      highestUnlockedTier: newHighest,
      badges: mergedBadges,
      hasLimitBreakAward: mergedAward,
    });
  }

  // ── UI: genuine tier clear ───────────────────────────────────────────

  private buildClearedUI(snapshot: ClearedTierSnapshot) {
    const c = theme.color;
    const { badgesEarned, hasLimitBreakAward } = this.sceneData;
    const avgTime = snapshot.totalTimeMs / 5 / 1000;
    const stars = computeStars(avgTime, snapshot.tier);
    const identity = getIdentity();
    const ticketNo = String(Math.floor(Math.random() * 900000) + 100000);

    this.containerEl.innerHTML = `
      <div style="width:100%;max-width:480px;padding:18px 14px;display:flex;flex-direction:column;gap:14px;box-sizing:border-box;">

        <div style="display:flex;justify-content:space-between;align-items:baseline;">
          <h1 style="font-family:${theme.font.display};font-size:20px;font-weight:800;color:${c.flapIvory};
            letter-spacing:0.01em;margin:0;text-transform:uppercase;">Digit Dash</h1>
          ${eyebrow(hasLimitBreakAward ? 'LIMIT BREAK CLEARED' : `GATE ${TIER_GATE[snapshot.tier]} CLEARED`,
            hasLimitBreakAward ? c.trackGreenBright : c.signalAmber)}
        </div>

        <!-- Boarding pass -->
        <div style="${boardPanel('position:relative;')}overflow:hidden;">
          <div style="padding:16px 18px 14px;display:flex;justify-content:space-between;align-items:flex-start;
            border-bottom:1px dashed ${c.hairlineStrong};">
            <div>
              <div style="font-family:${theme.font.mono};font-size:8px;color:${c.textFaint};letter-spacing:0.15em;margin-bottom:3px;">BOARDING PASS</div>
              <div style="font-family:${theme.font.display};font-size:22px;font-weight:800;color:${c.flapIvory};text-transform:uppercase;">
                GATE CLEARED
              </div>
            </div>
            <div style="text-align:right;">
              <div style="font-family:${theme.font.mono};font-size:8px;color:${c.textFaint};letter-spacing:0.1em;">TICKET NO.</div>
              <div style="font-family:${theme.font.mono};font-size:12px;color:${c.signalAmber};font-weight:700;">${ticketNo}</div>
            </div>
          </div>

          <div style="padding:14px 18px;display:grid;grid-template-columns:repeat(3,1fr);gap:10px;
            border-bottom:1px dashed ${c.hairlineStrong};">
            ${statCard('SCORE', String(snapshot.score), c.flapIvory)}
            ${statCard('AVG TIME', `${avgTime.toFixed(2)}s`, c.signalAmber)}
            ${statCard('ON-TIME %', '100%', c.trackGreenBright)}
          </div>

          <div style="padding:12px 18px;display:flex;justify-content:space-between;align-items:center;
            border-bottom:1px dashed ${c.hairlineStrong};">
            <span style="font-family:${theme.font.mono};font-size:9px;color:${c.textFaint};letter-spacing:0.1em;">DESTINATION</span>
            <span style="font-family:${theme.font.display};font-size:14px;font-weight:700;color:${c.flapIvory};">
              ${TIER_LABELS[snapshot.tier]}${badgesEarned.size ? ` · 🏅×${badgesEarned.size}` : ''}
            </span>
          </div>

          <div style="padding:14px 18px;display:flex;justify-content:center;gap:10px;">
            ${[1,2,3].map(n => `<span style="font-size:24px;opacity:${n <= stars ? 1 : 0.15};">⭐</span>`).join('')}
          </div>

          <div style="position:absolute;left:-10px;top:50%;width:20px;height:20px;border-radius:50%;background:${c.boardBlack};transform:translateY(-50%);"></div>
          <div style="position:absolute;right:-10px;top:50%;width:20px;height:20px;border-radius:50%;background:${c.boardBlack};transform:translateY(-50%);"></div>
        </div>

        ${hasLimitBreakAward ? `
          <div style="text-align:center;padding:11px 16px;background:rgba(60,90,69,0.12);
            border:1px solid rgba(91,138,108,0.3);border-radius:8px;color:${c.trackGreenBright};font-size:11px;
            font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">
            ⚡ Permanent neon call-sign styling unlocked on the ladder
          </div>` : ''}

        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            ${eyebrow('LADDER RANKINGS', c.signalAmber)}
            <span style="font-size:9px;color:${c.textFaint};letter-spacing:0.1em;font-weight:700;">GLOBAL</span>
          </div>
          <div id="lb-card" style="${boardPanel('padding:14px;min-height:100px;')}">
            ${spinner('Submitting run…')}
          </div>
        </div>

        ${this.footerHTML()}
      </div>
    `;

    this.bindFooterEvents(this.sceneData.unlockedTierReached);
  }

  // ── UI: run ended before clearing anything this run ──────────────────

  private buildNoClearUI() {
    const c = theme.color;
    const { attemptAccuracy } = this.sceneData;

    this.containerEl.innerHTML = `
      <div style="width:100%;max-width:480px;padding:18px 14px;display:flex;flex-direction:column;gap:14px;box-sizing:border-box;">

        <div style="display:flex;justify-content:space-between;align-items:baseline;">
          <h1 style="font-family:${theme.font.display};font-size:20px;font-weight:800;color:${c.flapIvory};
            letter-spacing:0.01em;margin:0;text-transform:uppercase;">Digit Dash</h1>
          ${eyebrow('DEPARTURE CANCELLED', c.alertVermilion)}
        </div>

        <div style="${boardPanel('padding:22px 20px;')}display:flex;flex-direction:column;align-items:center;gap:12px;text-align:center;">
          <div style="font-family:${theme.font.display};font-size:20px;font-weight:800;color:${c.flapIvory};text-transform:uppercase;">
            No Departure Logged
          </div>
          <p style="font-size:12px;color:${c.textMuted};line-height:1.8;margin:0;max-width:320px;">
            This attempt ended before clearing a gate's 5 rounds, so no time was recorded to the
            ladder. Only complete, 100% gate clears count toward your rank — that's what keeps the
            board honest.
          </p>
          <div style="font-size:10px;color:${c.textFaint};margin-top:4px;">
            This attempt's accuracy: ${Math.round(attemptAccuracy * 100)}%
          </div>
        </div>

        ${this.footerHTML(false)}
      </div>
    `;

    this.bindFooterEvents(this.sceneData.unlockedTierReached);
  }

  private footerHTML(showInvite = true): string {
    const c = theme.color;
    return `
      ${showInvite ? `
      <button id="btn-invite" style="
        width:100%;padding:10px 0;background:transparent;border:1px dashed ${c.hairlineStrong};
        border-radius:6px;color:${c.textMuted};font-family:${theme.font.mono};font-weight:700;font-size:9px;
        letter-spacing:0.12em;text-transform:uppercase;cursor:pointer;">
        Copy Invite Link
      </button>` : ''}

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:2px;">
        <button id="btn-lobby" style="padding:15px 0;background:transparent;border:1px solid ${c.hairlineStrong};
          border-radius:8px;color:${c.flapIvory};font-family:${theme.font.display};font-weight:700;font-size:13px;
          letter-spacing:0.03em;text-transform:uppercase;cursor:pointer;">Terminal</button>
        <button id="btn-replay" style="padding:15px 0;background:${c.signalAmber};border:none;border-radius:8px;
          color:${c.ink};font-family:${theme.font.display};font-weight:800;font-size:13px;
          letter-spacing:0.03em;text-transform:uppercase;cursor:pointer;">Board Again</button>
      </div>

      <div style="height:8px;"></div>
    `;
  }

  private bindFooterEvents(_unlockedTierReached: Tier) {
    const identity = getIdentity();

    this.containerEl.querySelector('#btn-lobby')?.addEventListener('click', () => {
      this.audio.playClick();
      this.scene.start('MainMenu');
    });

    this.containerEl.querySelector('#btn-replay')?.addEventListener('click', () => {
      this.audio.playClick();
      const resumeTier = this.game.registry.get('highestUnlockedTier') ?? 'easy';
      this.scene.start('Game', { startTier: resumeTier, audio: this.audio });
    });

    this.containerEl.querySelector('#btn-invite')?.addEventListener('click', async () => {
      this.audio.playClick();
      if (!identity?.inviteCode) return;
      const link = buildInviteLink(identity.inviteCode);
      try {
        await navigator.clipboard.writeText(link);
        const btn = this.containerEl.querySelector('#btn-invite') as HTMLButtonElement;
        const original = btn.textContent;
        btn.textContent = 'Copied!';
        btn.style.color = theme.color.trackGreenBright;
        setTimeout(() => { if (btn) { btn.textContent = original; btn.style.color = theme.color.textMuted; } }, 2000);
      } catch {
        prompt('Copy your invite link:', link);
      }
    });
  }

  // ── Submission (only ever called when snapshot is non-null) ─────────

  private async submitAndRefresh(snapshot: ClearedTierSnapshot) {
    const identity = getIdentity();
    if (!identity) return;

    const { badgesEarned } = this.sceneData;

    const entries = await platform.submitTierRun({
      userId: identity.userId,
      username: identity.username,
      tier: snapshot.tier,
      score: snapshot.score,
      totalTimeMs: snapshot.totalTimeMs,
      averageSpeed: snapshot.totalTimeMs / 5 / 1000,
      accuracy: 1, // structurally guaranteed — snapshot only exists on a 100% clear
      clearedBasic: true,
      beatBenchmark: badgesEarned.has(snapshot.tier),
      clearedHiddenBonus: snapshot.clearedHiddenBonus,
      reachedLimitBreak: this.sceneData.hasLimitBreakAward,
      clearedLimitBreak: this.sceneData.hasLimitBreakAward,
      createdAt: new Date().toISOString(),
    });

    this.refreshLeaderboard(entries);
  }

  private refreshLeaderboard(entries: LadderEntry[]) {
    const card = this.containerEl?.querySelector('#lb-card') as HTMLElement;
    if (!card) return;
    const username = this.sceneData.username;

    if (entries.length === 0) {
      card.innerHTML = `<div style="color:${theme.color.textFaint};font-size:11px;text-align:center;padding:16px;font-family:${theme.font.mono};">Board is empty — you're the first departure!</div>`;
      return;
    }

    card.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:4px;max-height:200px;overflow-y:auto;">
        ${entries.map((e, i) => lbRow(e, i, username)).join('')}
      </div>`;
  }
}

function computeStars(avgTime: number, tier: Tier): number {
  const lim: Record<Tier, number> = { easy: 3.0, medium: 4.5, hard: 6.0, boss: 8.0 };
  if (avgTime < 0.6 * lim[tier]) return 3;
  if (avgTime <= lim[tier]) return 2;
  return 1;
}

function statCard(label: string, value: string, color: string) {
  return `
    <div style="text-align:center;">
      <div style="font-family:${theme.font.mono};font-size:8px;color:${theme.color.textFaint};letter-spacing:0.1em;
        font-weight:700;margin-bottom:5px;">${label}</div>
      <div style="font-family:${theme.font.display};font-size:19px;font-weight:800;color:${color};">${value}</div>
    </div>`;
}

function spinner(msg = 'Loading…') {
  return `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:80px;gap:8px;">
      <div style="width:18px;height:18px;border:2px solid ${theme.color.hairlineStrong};border-top:2px solid ${theme.color.signalAmber};
        border-radius:50%;animation:spin 1s linear infinite;"></div>
      <span style="font-size:10px;color:${theme.color.textFaint};font-family:${theme.font.mono};">${msg}</span>
    </div>`;
}

function lbRow(e: LadderEntry, i: number, myUsername: string) {
  const c = theme.color;
  const isMe = e.username.toLowerCase() === myUsername.toLowerCase();
  const rankColor = i === 0 ? c.signalAmber : i === 1 ? c.flapIvoryDim : i === 2 ? '#B5824A' : c.textFaint;

  let badgeHtml = '';
  if (e.clearedHiddenBonusTiers?.length) {
    badgeHtml = `<span style="font-size:8px;font-weight:700;color:${c.signalAmber};margin-right:5px;">🏅×${e.clearedHiddenBonusTiers.length}</span>`;
  }
  if (e.hasLimitBreakAward) {
    badgeHtml += `<span style="font-size:8px;font-weight:700;color:${c.trackGreenBright};margin-right:5px;">⚡</span>`;
  }

  return `
    <div style="display:flex;align-items:center;justify-content:space-between;padding:7px 10px;border-radius:5px;font-size:11px;
      background:${isMe ? theme.color.signalAmberDim : 'transparent'};
      border:1px solid ${isMe ? 'rgba(232,163,61,0.25)' : 'transparent'};">
      <div style="display:flex;align-items:center;gap:9px;min-width:0;flex:1;">
        <span style="font-family:${theme.font.mono};font-weight:700;color:${rankColor};width:20px;flex-shrink:0;">#${i + 1}</span>
        <div style="display:flex;align-items:center;gap:3px;min-width:0;overflow:hidden;">
          ${badgeHtml}
          <span style="font-weight:700;font-family:${theme.font.mono};color:${e.hasLimitBreakAward ? c.trackGreenBright : c.flapIvory};
            overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${e.username}</span>
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
        <span style="color:${c.flapIvory};font-weight:700;font-family:${theme.font.mono};">${(e.bestTotalTimeMs / 1000).toFixed(3)}s</span>
        <span style="color:${c.textFaint};font-size:10px;">(${e.score}pts)</span>
      </div>
    </div>`;
}
