import Phaser from 'phaser';
import { phaserGame, getIdentity } from '../game';
import { platform } from '../lib/standaloneAdapter';
import { AudioManager } from '../lib/audio';
import { buildInviteLink } from '../lib/identity';
import { theme, eyebrow, boardPanel } from '../lib/theme';
import { TIER_ORDER, type LadderEntry, type SquadEntry, type Tier } from '../shared/types';

const TIER_LABELS: Record<Tier, string> = { easy: 'EASY', medium: 'MEDIUM', hard: 'HARD', boss: 'BOSS' };
const TIER_GATE: Record<Tier, number> = { easy: 1, medium: 2, hard: 3, boss: 4 };

type LbTab = 'global' | 'squad';

export class MainMenu extends Phaser.Scene {
  private containerEl!: HTMLDivElement;
  private audio = new AudioManager();
  private activeTab: LbTab = 'global';

  constructor() {
    super('MainMenu');
  }

  create() {
    this.buildUI();
  }

  shutdown() {
    this.containerEl?.remove();
  }

  private buildUI() {
    const c = theme.color;
    const identity = getIdentity();
    const username = identity?.username ?? 'loading…';
    const highestTier: Tier = phaserGame.registry.get('highestUnlockedTier') ?? 'easy';
    const badges: Partial<Record<Tier, boolean>> = phaserGame.registry.get('tierBadges') ?? {};
    const hasLimitBreakAward: boolean = phaserGame.registry.get('hasLimitBreakAward') ?? false;

    const container = document.createElement('div');
    container.id = 'lobby-ui';
    container.style.cssText = `
      position:absolute; inset:0; overflow-y:auto; overflow-x:hidden;
      background:${c.boardBlack}; display:flex; flex-direction:column; align-items:center;
      font-family:${theme.font.mono}; color:${c.flapIvory};
      user-select:none; -webkit-user-select:none;
    `;

    container.innerHTML = `
      <div style="width:100%;max-width:480px;height:100%;min-height:500px;
        padding:18px 14px calc(16px + env(safe-area-inset-bottom,0px));
        display:flex;flex-direction:column;gap:14px;box-sizing:border-box;">

        <div style="flex-shrink:0;display:flex;align-items:baseline;justify-content:space-between;">
          <div>
            <h1 style="font-family:${theme.font.display};font-size:26px;font-weight:800;color:${c.flapIvory};
              letter-spacing:0.01em;margin:0;text-transform:uppercase;line-height:1;">
              Digit Dash
            </h1>
            <span style="font-family:${theme.font.mono};font-size:9px;color:${c.textFaint};
              letter-spacing:0.22em;text-transform:uppercase;margin-top:5px;display:block;font-weight:700;">
              Departures &amp; Speed Records
            </span>
          </div>
          <div style="display:flex;gap:12px;">
            <button id="btn-sfx" style="${toggleStyle(true)}">SFX</button>
            <button id="btn-bgm" style="${toggleStyle(true)}">BGM</button>
          </div>
        </div>

        <div style="flex-shrink:0;">
          ${eyebrow('PASSENGER', c.signalAmber)}
          <div style="${boardPanel('padding:12px 14px;margin-top:6px;')}display:flex;align-items:center;justify-content:space-between;">
            <span id="username-display" style="color:${hasLimitBreakAward ? c.trackGreenBright : c.flapIvory};
              font-weight:700;font-size:14px;font-family:${theme.font.mono};
              ${hasLimitBreakAward ? `text-shadow:0 0 8px rgba(91,138,108,0.5);` : ''}">
              ${username}${hasLimitBreakAward ? ' ⚡' : ''}
            </span>
            <span style="color:${c.textFaint};font-size:9px;letter-spacing:0.08em;text-transform:uppercase;">
              ${identity?.isGuest ? 'Guest Pass' : 'Verified'}
            </span>
          </div>
        </div>

        <div style="flex-shrink:0;">
          ${eyebrow('GATE STATUS', c.signalAmber)}
          <div style="${boardPanel('padding:10px;margin-top:6px;')}display:flex;flex-direction:column;gap:5px;">
            ${TIER_ORDER.map(t => gateRow(t, highestTier, !!badges[t])).join('')}
          </div>
        </div>

        <div style="display:flex;flex-direction:column;flex:1;min-height:0;">
          <div style="display:flex;gap:6px;margin-bottom:8px;flex-shrink:0;">
            <button id="tab-global" style="${tabStyle(this.activeTab === 'global')}">ARRIVALS BOARD</button>
            <button id="tab-squad" style="${tabStyle(this.activeTab === 'squad')}">MY SQUAD</button>
          </div>
          <div id="lb-card" style="${boardPanel('padding:12px;')}flex:1;min-height:120px;overflow-y:auto;display:flex;flex-direction:column;justify-content:center;align-items:center;">
            ${spinner()}
          </div>
        </div>

        <button id="btn-invite" style="
          width:100%;padding:10px 0;background:transparent;
          border:1px dashed ${c.hairlineStrong};border-radius:6px;color:${c.textMuted};
          font-family:${theme.font.mono};font-weight:700;font-size:9px;letter-spacing:0.12em;
          text-transform:uppercase;cursor:pointer;flex-shrink:0;">
          Copy Invite Link — Grow Your Squad
        </button>

        <button id="btn-start" style="
          width:100%;padding:17px 0;margin-top:2px;flex-shrink:0;
          background:${c.signalAmber};border:none;border-radius:8px;color:${c.ink};
          font-family:${theme.font.display};font-weight:800;font-size:16px;
          letter-spacing:0.03em;text-transform:uppercase;cursor:pointer;">
          Board — Gate ${TIER_GATE[highestTier]} · ${TIER_LABELS[highestTier]}
        </button>

        ${highestTier !== 'easy' ? `
        <button id="btn-replay-easy" style="
          width:100%;padding:8px 0;background:none;border:none;
          color:${c.textFaint};font-family:${theme.font.mono};font-weight:700;font-size:9px;
          letter-spacing:0.1em;text-transform:uppercase;cursor:pointer;
          text-decoration:underline;text-underline-offset:3px;flex-shrink:0;">
          Rebook from Gate 1 (Easy) instead
        </button>` : ''}
      </div>
    `;

    document.getElementById('game-container')?.appendChild(container);
    this.containerEl = container;

    this.bindEvents(highestTier);
    this.refreshLeaderboard();
  }

  private bindEvents(highestTier: Tier) {
    let sfxOn = true;
    let bgmOn = true;

    this.containerEl.querySelector('#btn-sfx')?.addEventListener('click', () => {
      sfxOn = !sfxOn;
      this.audio.setSoundEnabled(sfxOn);
      this.audio.playClick();
      const btn = this.containerEl.querySelector('#btn-sfx') as HTMLButtonElement;
      btn.style.color = sfxOn ? theme.color.trackGreenBright : theme.color.textFaint;
    });

    this.containerEl.querySelector('#btn-bgm')?.addEventListener('click', () => {
      bgmOn = !bgmOn;
      this.audio.setMusicEnabled(bgmOn);
      this.audio.playClick();
      const btn = this.containerEl.querySelector('#btn-bgm') as HTMLButtonElement;
      btn.style.color = bgmOn ? theme.color.trackGreenBright : theme.color.textFaint;
    });

    this.containerEl.querySelector('#tab-global')?.addEventListener('click', () => {
      if (this.activeTab === 'global') return;
      this.audio.playClick();
      this.activeTab = 'global';
      this.refreshTabs();
      this.refreshLeaderboard();
    });

    this.containerEl.querySelector('#tab-squad')?.addEventListener('click', () => {
      if (this.activeTab === 'squad') return;
      this.audio.playClick();
      this.activeTab = 'squad';
      this.refreshTabs();
      this.refreshLeaderboard();
    });

    this.containerEl.querySelector('#btn-invite')?.addEventListener('click', async () => {
      this.audio.playClick();
      const identity = getIdentity();
      if (!identity?.inviteCode) return;
      const link = buildInviteLink(identity.inviteCode);
      try {
        await navigator.clipboard.writeText(link);
        const btn = this.containerEl.querySelector('#btn-invite') as HTMLButtonElement;
        const original = btn.textContent;
        btn.textContent = 'Copied — share it with friends';
        btn.style.color = theme.color.trackGreenBright;
        setTimeout(() => {
          if (btn) { btn.textContent = original; btn.style.color = theme.color.textMuted; }
        }, 2000);
      } catch {
        prompt('Copy your invite link:', link);
      }
    });

    this.containerEl.querySelector('#btn-start')?.addEventListener('click', () => {
      this.audio.playClick();
      this.scene.start('Game', { startTier: highestTier, audio: this.audio });
    });

    this.containerEl.querySelector('#btn-replay-easy')?.addEventListener('click', () => {
      this.audio.playClick();
      this.scene.start('Game', { startTier: 'easy', audio: this.audio });
    });
  }

  private refreshTabs() {
    const g = this.containerEl.querySelector('#tab-global') as HTMLButtonElement;
    const s = this.containerEl.querySelector('#tab-squad') as HTMLButtonElement;
    if (g) g.style.cssText = tabStyle(this.activeTab === 'global');
    if (s) s.style.cssText = tabStyle(this.activeTab === 'squad');
  }

  private async refreshLeaderboard() {
    const lbCard = this.containerEl?.querySelector('#lb-card') as HTMLElement;
    if (lbCard) {
      lbCard.style.justifyContent = 'center';
      lbCard.innerHTML = spinner();
    }

    const identity = getIdentity();
    const username = identity?.username ?? '';

    const entries: LadderEntry[] | SquadEntry[] =
      this.activeTab === 'global'
        ? await platform.fetchLadder()
        : identity
        ? await platform.fetchSquad(identity.userId)
        : [];

    phaserGame.registry.set('ladder', entries);
    if (!lbCard) return;

    if (entries.length === 0) {
      lbCard.style.justifyContent = 'center';
      lbCard.innerHTML = `
        <div style="color:${theme.color.textFaint};font-size:11px;text-align:center;padding:20px;font-family:${theme.font.mono};">
          ${this.activeTab === 'squad'
            ? 'No squad members yet. Share your invite link.'
            : 'Board is empty. Be the first departure.'}
        </div>`;
      return;
    }

    lbCard.style.justifyContent = 'flex-start';
    lbCard.innerHTML = `
      <div style="width:100%;display:flex;flex-direction:column;gap:4px;">
        <div style="display:flex;justify-content:space-between;padding:0 10px 6px;border-bottom:1px solid ${theme.color.hairline};margin-bottom:2px;">
          <span style="font-size:8px;color:${theme.color.textFaint};letter-spacing:0.1em;">RANK / CALL SIGN</span>
          <span style="font-size:8px;color:${theme.color.textFaint};letter-spacing:0.1em;">GATE / TIME</span>
        </div>
        ${entries.map((e, i) => lbRow(e, i, username)).join('')}
      </div>`;
  }
}

// ─── Style helpers ────────────────────────────────────────────────────────

function toggleStyle(on: boolean) {
  return `font-size:9px;font-weight:700;letter-spacing:0.12em;background:none;border:none;
          color:${on ? theme.color.trackGreenBright : theme.color.textFaint};cursor:pointer;
          font-family:${theme.font.mono};`;
}
function tabStyle(active: boolean) {
  return `flex:1;padding:9px 0;border-radius:5px;border:1px solid ${active ? theme.color.signalAmber : theme.color.hairline};
          font-size:9px;font-weight:700;letter-spacing:0.08em;font-family:${theme.font.mono};cursor:pointer;
          background:${active ? theme.color.signalAmberDim : 'transparent'};
          color:${active ? theme.color.signalAmber : theme.color.textFaint};transition:all 0.15s;`;
}
function gateRow(t: Tier, highest: Tier, hasBadge: boolean) {
  const reached = TIER_ORDER.indexOf(t) <= TIER_ORDER.indexOf(highest);
  const isCurrent = t === highest;
  const c = theme.color;
  const status = hasBadge ? 'BONUS CLEARED' : reached ? (isCurrent ? 'BOARDING' : 'DEPARTED') : 'LOCKED';
  const statusColor = hasBadge ? c.trackGreenBright : reached ? (isCurrent ? c.signalAmber : c.textMuted) : c.textFaint;
  return `
    <div style="display:flex;align-items:center;justify-content:space-between;padding:7px 10px;border-radius:4px;
      background:${isCurrent ? c.signalAmberDim : 'transparent'};">
      <div style="display:flex;align-items:center;gap:10px;">
        <span style="font-family:${theme.font.mono};font-size:9px;color:${c.textFaint};width:16px;">G${TIER_GATE[t]}</span>
        <span style="font-family:${theme.font.display};font-size:14px;font-weight:700;
          color:${reached ? c.flapIvory : c.textFaint};letter-spacing:0.02em;">${TIER_LABELS[t]}</span>
      </div>
      <span style="font-family:${theme.font.mono};font-size:9px;font-weight:700;letter-spacing:0.06em;color:${statusColor};">
        ${status}
      </span>
    </div>`;
}
function spinner(msg = 'Loading board…') {
  return `
    <div style="display:flex;flex-direction:column;align-items:center;gap:8px;padding:20px;">
      <div style="width:20px;height:20px;border:2px solid ${theme.color.hairlineStrong};border-top:2px solid ${theme.color.signalAmber};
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
    <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border-radius:5px;font-size:11px;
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
        <span style="font-size:8px;color:${c.textFaint};font-weight:700;">${TIER_LABELS[e.highestTier]}</span>
        <span style="color:${c.flapIvory};font-weight:700;font-family:${theme.font.mono};">${(e.bestTotalTimeMs / 1000).toFixed(3)}s</span>
      </div>
    </div>`;
}
