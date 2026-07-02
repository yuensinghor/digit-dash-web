import Phaser from 'phaser';
import { phaserGame } from '../game';
import { platform } from '../lib/standaloneAdapter';
import {
  resolveIdentity,
  signInWithGoogle,
  hasGuestNickname,
  getOrCreateGuestIdentity,
} from '../lib/identity';
import { theme, eyebrow } from '../lib/theme';
import { TIER_ORDER, type Tier } from '../shared/types';

export class Preloader extends Phaser.Scene {
  private containerEl!: HTMLDivElement;

  constructor() {
    super('Preloader');
  }

  create() {
    const c = theme.color;
    const el = document.createElement('div');
    el.id = 'preloader-ui';
    el.style.cssText = `
      position:absolute;inset:0;display:flex;flex-direction:column;
      align-items:center;justify-content:center;gap:16px;padding:24px;
      background:${c.boardBlack};font-family:${theme.font.mono};box-sizing:border-box;
    `;
    document.getElementById('game-container')?.appendChild(el);
    this.containerEl = el;

    this.showSpinner('LOADING BOARD…');
    this.boot();
  }

  private showSpinner(msg: string) {
    const c = theme.color;
    this.containerEl.innerHTML = `
      <div style="width:26px;height:26px;border:3px solid ${c.hairlineStrong};
        border-top:3px solid ${c.signalAmber};border-radius:50%;animation:spin 1s linear infinite;"></div>
      ${eyebrow(msg, c.signalAmber)}
    `;
  }

  private async boot() {
    const identity = await resolveIdentity();

    if (identity.isGuest && !hasGuestNickname()) {
      this.showLoginChoice();
      return;
    }

    await this.finishBoot(identity.userId);
  }

  private showLoginChoice() {
    const c = theme.color;
    this.containerEl.innerHTML = `
      <div style="width:100%;max-width:360px;display:flex;flex-direction:column;
        align-items:center;gap:18px;text-align:center;">
        <h1 style="font-family:${theme.font.display};font-size:24px;font-weight:800;color:${c.flapIvory};
          letter-spacing:0.01em;margin:0;text-transform:uppercase;">Digit Dash</h1>
        <p style="font-size:11px;color:${c.textMuted};line-height:1.8;margin:0;font-family:${theme.font.mono};">
          Sign in to carry your ladder progress across devices,<br>or board immediately as a guest.
        </p>

        <button id="btn-google" style="
          width:100%;padding:14px 0;background:${c.flapIvory};border:none;border-radius:6px;
          color:${c.ink};font-family:${theme.font.display};font-weight:800;font-size:13px;
          letter-spacing:0.03em;cursor:pointer;text-transform:uppercase;">
          Continue with Google
        </button>

        <div style="display:flex;align-items:center;gap:10px;width:100%;">
          <div style="flex:1;height:1px;background:${c.hairline};"></div>
          <span style="font-size:9px;color:${c.textFaint};letter-spacing:0.1em;">OR</span>
          <div style="flex:1;height:1px;background:${c.hairline};"></div>
        </div>

        <input id="nickname-input" maxlength="16" placeholder="Enter a guest call sign" style="
          width:100%;padding:13px 14px;background:${c.boardBlackRaised};border:1px solid ${c.hairlineStrong};
          border-radius:6px;color:${c.flapIvory};font-family:${theme.font.mono};font-size:13px;box-sizing:border-box;
          text-align:center;" />

        <button id="btn-guest" style="
          width:100%;padding:14px 0;background:transparent;border:1px solid ${c.hairlineStrong};
          border-radius:6px;color:${c.flapIvory};font-family:${theme.font.display};font-weight:700;font-size:13px;
          letter-spacing:0.03em;cursor:pointer;text-transform:uppercase;">
          Board as Guest
        </button>
      </div>
    `;

    this.containerEl.querySelector('#btn-google')?.addEventListener('click', async () => {
      try {
        await signInWithGoogle();
      } catch (err) {
        console.error('[DigitDash] Google sign-in failed', err);
      }
    });

    this.containerEl.querySelector('#btn-guest')?.addEventListener('click', async () => {
      const input = this.containerEl.querySelector('#nickname-input') as HTMLInputElement;
      const nickname = input?.value.trim();
      if (!nickname) {
        input?.focus();
        return;
      }
      const identity = getOrCreateGuestIdentity(nickname);
      this.showSpinner('LOADING BOARD…');
      await this.finishBoot(identity.userId);
    });
  }

  private async finishBoot(userId: string) {
    this.showSpinner('LOADING BOARD…');
    const identity = await resolveIdentity();
    phaserGame.registry.set('identity', identity);
    if (!identity.isGuest) {
      await platform.syncQuitRetryUnlock(identity.userId);
    }

    const saved = await platform.loadProgress<{
      highestUnlockedTier: Tier;
      badges: Partial<Record<Tier, boolean>>;
      hasLimitBreakAward: boolean;
    }>(identity.userId, 'ladder_progress');

    phaserGame.registry.set('highestUnlockedTier', saved?.highestUnlockedTier ?? 'easy');
    phaserGame.registry.set('tierBadges', saved?.badges ?? {});
    phaserGame.registry.set('hasLimitBreakAward', saved?.hasLimitBreakAward ?? false);

    const benchmarks = await Promise.all(
      TIER_ORDER.map(async tier => ({ tier, medianTimeMs: await platform.fetchTierBenchmark(tier) }))
    );
    phaserGame.registry.set('tierBenchmarks', benchmarks);

    const ladder = await platform.fetchLadder();
    phaserGame.registry.set('ladder', ladder);

    this.containerEl.remove();
    this.scene.start('MainMenu');
  }
}
