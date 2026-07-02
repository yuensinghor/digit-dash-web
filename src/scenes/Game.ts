import Phaser from 'phaser';
import { AudioManager } from '../lib/audio';
import { generateEquation, getTimeLimit, getEndlessTimeLimit, LIMIT_BREAK_LIMITS } from '../lib/equation';
import { LadderEngine, type LadderState } from '../lib/ladderEngine';
import { platform } from '../lib/standaloneAdapter';
import { phaserGame, getIdentity } from '../game';
import { theme, eyebrow, stamp } from '../lib/theme';
import { FlapBoard } from '../lib/flapBoard';
import type { RoundResult, Tier } from '../shared/types';

type Phase = 'countdown' | 'playing' | 'round_result';

interface SceneData {
  startTier: Tier;
  audio: AudioManager;
}

const KEYPAD = [
  [{ v: '7' }, { v: '8' }, { v: '9' }, { v: '⌫', k: 'backspace' }],
  [{ v: '4' }, { v: '5' }, { v: '6' }, { v: '−', k: '-' }],
  [{ v: '1' }, { v: '2' }, { v: '3' }, { v: '+' }],
  [{ v: '0', wide: true }, { v: '.', wide: true }],
] as { v: string; k?: string; wide?: boolean }[][];

const TIER_LABELS: Record<Tier, string> = { easy: 'EASY', medium: 'MEDIUM', hard: 'HARD', boss: 'BOSS' };
const TIER_GATE: Record<Tier, number> = { easy: 1, medium: 2, hard: 3, boss: 4 };

function equationSize(len: number): 'lg' | 'md' | 'sm' {
  if (len <= 7) return 'lg';
  if (len <= 13) return 'md';
  return 'sm';
}

function formatTimer(sec: number): string {
  const clamped = Math.max(0, sec);
  const whole = Math.floor(clamped);
  const frac = Math.round((clamped - whole) * 100);
  return `${String(whole).padStart(2, '0')}.${String(frac).padStart(2, '0')}s`;
}

export class Game extends Phaser.Scene {
  private containerEl!: HTMLDivElement;
  private audio!: AudioManager;
  private engine!: LadderEngine;

  private currentEq = { equation: '', targetAnswer: '' };
  private phase: Phase = 'countdown';

  private answerInput = '';
  private timeLeft = 0;
  private timeLimit = 0;
  private startTime = 0;
  private lastTime = 0;
  private timerDone = false;
  private timerEvent?: Phaser.Time.TimerEvent;
  private onKeyDown?: (e: KeyboardEvent) => void;
  private isQuitModalOpen = false;

  private eqBoard?: FlapBoard;
  private answerBoard?: FlapBoard;
  private timerBoard?: FlapBoard;
  private countdownBoard?: FlapBoard;

  constructor() {
    super('Game');
  }

  init(data: SceneData) {
    this.audio = data.audio ?? new AudioManager();
    this.isQuitModalOpen = false;

    const benchmarks = phaserGame.registry.get('tierBenchmarks') ?? [];
    this.engine = new LadderEngine(data.startTier, benchmarks);
    this.currentEq = generateEquation(data.startTier);
  }

  create() {
    const container = document.createElement('div');
    container.id = 'game-ui';
    container.style.cssText = `
      position:absolute; inset:0; background:${theme.color.boardBlack};
      display:flex; flex-direction:column; align-items:center;
      font-family:${theme.font.mono}; color:${theme.color.flapIvory};
      user-select:none; -webkit-user-select:none; overflow:hidden;
    `;
    document.getElementById('game-container')?.appendChild(container);
    this.containerEl = container;
    this.showCountdown();
  }

  shutdown() {
    this.timerEvent?.destroy();
    if (this.onKeyDown) window.removeEventListener('keydown', this.onKeyDown);
    this.audio.stopMusic();
    this.containerEl?.remove();
  }

  // ── Countdown ─────────────────────────────────────────────────────────

  private showCountdown() {
    this.phase = 'countdown';
    this.timerEvent?.destroy();
    if (this.onKeyDown) {
      window.removeEventListener('keydown', this.onKeyDown);
      this.onKeyDown = undefined;
    }

    const s = this.engine.getState();
    const g = s.phase === 'limit_break';
    const label = this.stageLabel(s);

    this.containerEl.innerHTML = `
      <div style="flex:1;width:100%;max-width:480px;padding:32px 20px;
        display:flex;flex-direction:column;align-items:center;justify-content:center;
        text-align:center;box-sizing:border-box;background:${g ? theme.color.casing : theme.color.boardBlack};
        background-image:radial-gradient(ellipse at 50% 30%, ${theme.color.boardBlackRaised} 0%, transparent 70%);">
        ${eyebrow(label, g ? theme.color.signalAmber : theme.color.textMuted)}
        <div id="countdown-mount" style="height:130px;display:flex;align-items:center;justify-content:center;margin-top:22px;"></div>
        <p style="font-family:${theme.font.mono};font-size:11px;color:${theme.color.textFaint};max-width:280px;line-height:1.7;margin-top:18px;">
          ${g ? 'Board closes fast. This one is theoretically impossible.' : 'Read the board. Key the answer exactly as shown.'}
        </p>
      </div>
    `;

    const mount = this.containerEl.querySelector('#countdown-mount') as HTMLElement;
    this.countdownBoard = new FlapBoard(mount, 1, 'lg', g ? 'amber' : 'ivory');
    this.countdownBoard.setValue('3', false);

    let count = 3;
    this.audio.playCountdownTick();

    this.timerEvent = this.time.addEvent({
      delay: 1000,
      repeat: 3,
      callback: () => {
        count--;
        if (count > 0) {
          this.audio.playCountdownTick();
          this.countdownBoard?.setValue(String(count));
        } else {
          this.audio.playCountdownGo();
          this.countdownBoard?.resize(g ? 5 : 2);
          this.countdownBoard?.setValue(g ? 'BREAK' : 'GO', false);
          this.time.delayedCall(400, () => {
            this.audio.startMusic(s.stageInTier);
            this.showPlaying();
          });
        }
      },
    });
  }

  private stageLabel(s: LadderState): string {
    if (s.phase === 'limit_break') return 'GATE 5 · LIMIT BREAK';
    if (s.phase === 'hidden_bonus') return `GATE ${TIER_GATE[s.tier]} · ${TIER_LABELS[s.tier]} · STAGE ${s.stageInTier}/10`;
    return `GATE ${TIER_GATE[s.tier]} · ${TIER_LABELS[s.tier]} · ROUND ${s.stageInTier}/5`;
  }

  // ── Playing ───────────────────────────────────────────────────────────

  private showPlaying() {
    this.phase = 'playing';
    this.answerInput = '';
    this.timerDone = false;
    const s = this.engine.getState();
    this.timeLimit = this.calcTimeLimit(s);
    this.timeLeft = this.timeLimit;
    this.startTime = performance.now();

    if (!this.currentEq.equation || !this.currentEq.targetAnswer) {
      this.currentEq = generateEquation(s.tier);
    }

    this.renderPlaying();
    this.startTimer();
    this.bindKeyboard();
  }

  private calcTimeLimit(s: LadderState): number {
    if (s.phase === 'limit_break') return LIMIT_BREAK_LIMITS[s.tier];
    if (s.phase === 'hidden_bonus') return getEndlessTimeLimit(s.tier, s.stageInTier);
    return getTimeLimit(s.tier, s.stageInTier);
  }

  private renderPlaying() {
    const s = this.engine.getState();
    const g = s.phase === 'limit_break';
    const c = theme.color;
    const targetLen = this.currentEq.targetAnswer.length;
    const stageLabel = this.stageLabel(s);

    this.containerEl.innerHTML = `
      <div style="position:absolute;inset:0;display:flex;flex-direction:column;
        padding:10px 12px 6px;box-sizing:border-box;max-width:480px;width:100%;margin:0 auto;
        background:${g ? c.casing : c.boardBlack};">

        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-shrink:0;">
          <h1 style="font-family:${theme.font.display};font-size:19px;font-weight:800;color:${g ? c.signalAmber : c.flapIvory};
            letter-spacing:0.04em;margin:0;text-transform:uppercase;">
            Digit Dash
          </h1>
          <button id="btn-quit" style="padding:6px 12px;background:transparent;
            border:1px solid ${c.alertVermilion};color:${c.alertVermilion};border-radius:3px;font-size:9px;
            font-weight:700;font-family:${theme.font.mono};letter-spacing:0.12em;cursor:pointer;">ABORT</button>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-shrink:0;">
          ${eyebrow(stageLabel, g ? c.signalAmber : c.textMuted)}
        </div>

        <!-- Departure board panel: the equation -->
        <div style="background:${c.boardBlackRaised};border:1px solid ${c.hairline};border-radius:8px;
          padding:14px 10px;display:flex;flex-direction:column;align-items:center;gap:10px;
          margin-bottom:8px;flex-shrink:0;position:relative;">
          <div style="position:absolute;top:8px;left:12px;">${eyebrow('READOUT', c.textFaint)}</div>
          <div id="eq-mount" style="margin-top:14px;display:flex;justify-content:center;flex-wrap:wrap;"></div>

          <div style="width:100%;height:1px;background:${c.hairline};margin:2px 0;"></div>

          <div style="position:relative;width:100%;display:flex;flex-direction:column;align-items:center;gap:6px;">
            <div style="align-self:flex-start;">${eyebrow('YOUR ENTRY', c.textFaint)}</div>
            <div id="answer-mount" style="display:flex;justify-content:center;"></div>
            <div id="tick-rail" style="display:flex;gap:3px;margin-top:2px;"></div>
          </div>
        </div>

        <!-- Timer well -->
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;
          background:${c.casing};border:1px solid ${c.hairline};border-radius:8px;padding:8px 12px;
          margin-bottom:8px;flex-shrink:0;">
          ${eyebrow('TIME REMAINING', c.textFaint)}
          <div id="timer-mount" style="display:flex;"></div>
        </div>
        <div style="height:2px;background:${c.hairlineStrong};border-radius:99px;overflow:hidden;margin-bottom:10px;flex-shrink:0;">
          <div id="timer-bar" style="height:100%;width:100%;background:${c.signalAmber};"></div>
        </div>

        <div style="flex:1;display:flex;flex-direction:column;gap:6px;min-height:0;">
          ${KEYPAD.map(row => `
            <div style="flex:1;display:grid;grid-template-columns:repeat(4,1fr);gap:6px;">
              ${row.map(key => {
                const isBack = key.v === '⌫';
                const isOp = key.v === '+' || key.v === '−';
                const char = key.k ?? key.v;
                return `<button class="kp" data-char="${char}" data-back="${isBack ? '1' : '0'}" style="
                  grid-column:${key.wide ? 'span 2' : 'span 1'};width:100%;height:100%;border-radius:6px;
                  font-family:${theme.font.display};font-size:22px;font-weight:700;cursor:pointer;
                  border:1px solid ${isBack ? 'rgba(193,68,46,0.35)' : c.hairlineStrong};
                  background:${isBack ? 'rgba(193,68,46,0.08)' : c.boardBlackRaised};
                  color:${isBack ? c.alertVermilion : isOp ? c.signalAmber : c.flapIvory};
                  -webkit-tap-highlight-color:transparent;">${key.v}</button>`;
              }).join('')}
            </div>`).join('')}
        </div>
        <div style="height:env(safe-area-inset-bottom,6px);flex-shrink:0;"></div>
      </div>
    `;

    const eqMount = this.containerEl.querySelector('#eq-mount') as HTMLElement;
    const eqSize = equationSize(this.currentEq.equation.length);
    this.eqBoard = new FlapBoard(eqMount, this.currentEq.equation.length, eqSize, 'ivory');
    this.eqBoard.setValue(this.currentEq.equation, false);

    const answerMount = this.containerEl.querySelector('#answer-mount') as HTMLElement;
    this.answerBoard = new FlapBoard(answerMount, targetLen, 'lg', 'amber');
    this.answerBoard.setValue(' '.repeat(targetLen), false);

    const timerMount = this.containerEl.querySelector('#timer-mount') as HTMLElement;
    this.timerBoard = new FlapBoard(timerMount, 6, 'md', 'amber');
    this.timerBoard.setValue(formatTimer(this.timeLeft), false);

    this.renderTickRail(0, targetLen);

    this.containerEl.querySelector('#btn-quit')?.addEventListener('click', () => {
      this.audio.playClick();
      this.renderQuitModal();
    });

    this.containerEl.querySelectorAll('.kp').forEach(btn => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const el = btn as HTMLButtonElement;
        if (el.dataset.back === '1') this.deleteChar();
        else this.addChar(el.dataset.char ?? '');
      });
    });
  }

  private renderTickRail(filled: number, total: number) {
    const rail = this.containerEl.querySelector('#tick-rail') as HTMLElement;
    if (!rail) return;
    rail.innerHTML = Array.from({ length: total }, (_, i) => `
      <div style="width:10px;height:2px;border-radius:99px;
        background:${i < filled ? theme.color.signalAmber : theme.color.hairlineStrong};"></div>
    `).join('');
  }

  private startTimer() {
    this.timerEvent?.destroy();
    this.lastTime = performance.now();
    this.timerEvent = this.time.addEvent({
      delay: 16,
      loop: true,
      callback: () => {
        if (this.timerDone || this.phase !== 'playing' || this.isQuitModalOpen) {
          this.lastTime = performance.now();
          return;
        }
        const now = performance.now();
        const delta = (now - this.lastTime) / 1000;
        this.lastTime = now;

        this.timeLeft = Math.max(0, this.timeLeft - delta);
        const pct = (this.timeLeft / this.timeLimit) * 100;
        const col = pct > 50 ? theme.color.signalAmber : pct > 25 ? '#D68A2E' : theme.color.alertVermilion;

        this.timerBoard?.setValue(formatTimer(this.timeLeft));
        const tb = this.containerEl.querySelector('#timer-bar') as HTMLElement;
        if (tb) {
          tb.style.width = `${pct}%`;
          tb.style.background = col;
        }

        if (this.timeLeft <= 0) this.finishRound(this.answerInput, true);
      },
    });
  }

  private bindKeyboard() {
    if (this.onKeyDown) window.removeEventListener('keydown', this.onKeyDown);
    this.onKeyDown = (e: KeyboardEvent) => {
      if (this.timerDone || this.phase !== 'playing' || this.isQuitModalOpen) return;
      const k = e.key;
      if (/^[0-9.]$/.test(k) || k === '+' || k === '-') {
        e.preventDefault();
        this.addChar(k);
      } else if (k === 'Backspace') {
        e.preventDefault();
        this.deleteChar();
      }
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  // ── Quit modal (ad-gated after free quits are used) ─────────────────

  private renderQuitModal() {
    this.isQuitModalOpen = true;
    if (this.onKeyDown) window.removeEventListener('keydown', this.onKeyDown);

    const c = theme.color;
    const identity = getIdentity();
    const userId = identity?.userId ?? 'anon';
    const unlimited = platform.hasUnlimitedQuitRetry(userId);
    const freeLeft = platform.getFreeQuitsRemaining(userId);
    const needsAd = !unlimited && freeLeft <= 0;

    const modal = document.createElement('div');
    modal.id = 'quit-modal-overlay';
    modal.style.cssText = `
      position:absolute;inset:0;z-index:1000;background:rgba(15,13,11,0.92);backdrop-filter:blur(4px);
      display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;
      font-family:${theme.font.mono};
    `;

    modal.innerHTML = `
      <div style="width:100%;max-width:320px;background:${c.boardBlackRaised};border:1px solid ${c.hairlineStrong};
        border-radius:10px;padding:26px 22px;display:flex;flex-direction:column;align-items:center;gap:18px;
        text-align:center;position:relative;overflow:hidden;">
        <div style="position:absolute;top:0;left:0;right:0;height:3px;background:repeating-linear-gradient(90deg,
          ${c.alertVermilion} 0 10px, transparent 10px 16px);"></div>
        ${eyebrow(needsAd ? 'REBOOKING REQUIRED' : 'CANCEL BOARDING?', c.alertVermilion)}
        <p style="font-size:11px;color:${c.textMuted};line-height:1.8;margin:0;font-family:${theme.font.mono};">
          ${needsAd
            ? 'You are out of free rebookings. Watch a short ad to unlock unlimited quit/retry, permanently.'
            : `Leaving now forfeits this run's progress.<br><span style="color:${c.textFaint};">${freeLeft} free rebooking${freeLeft === 1 ? '' : 's'} left.</span>`}
        </p>
        <div style="width:100%;display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <button id="btn-modal-resume" style="padding:12px 0;background:transparent;border:1px solid ${c.hairlineStrong};
            border-radius:5px;color:${c.flapIvory};font-family:${theme.font.mono};font-weight:700;font-size:10px;
            letter-spacing:0.1em;text-transform:uppercase;cursor:pointer;">Continue</button>
          <button id="btn-modal-quit" style="padding:12px 0;background:rgba(193,68,46,0.1);
            border:1px solid ${c.alertVermilion};border-radius:5px;color:${c.alertVermilion};font-family:${theme.font.mono};
            font-weight:700;font-size:10px;letter-spacing:0.1em;text-transform:uppercase;cursor:pointer;">
            ${needsAd ? 'Watch Ad' : 'Abort Run'}
          </button>
        </div>
      </div>
    `;

    this.containerEl.appendChild(modal);

    const btnResume = modal.querySelector('#btn-modal-resume') as HTMLButtonElement;
    const btnQuit = modal.querySelector('#btn-modal-quit') as HTMLButtonElement;

    btnResume.addEventListener('click', () => {
      this.audio.playClick();
      modal.remove();
      this.isQuitModalOpen = false;
      this.lastTime = performance.now();
      this.bindKeyboard();
    });

    btnQuit.addEventListener('click', async () => {
      this.audio.playClick();
      if (needsAd) {
        btnQuit.textContent = 'Loading…';
        btnQuit.disabled = true;
        const granted = await platform.showRewardedAd();
        if (granted) platform.grantUnlimitedQuitRetry(userId);
        modal.remove();
        if (granted) this.quitToLobby();
        else {
          this.isQuitModalOpen = false;
          this.lastTime = performance.now();
          this.bindKeyboard();
        }
        return;
      }
      if (!unlimited) platform.consumeFreeQuit(userId);
      modal.remove();
      this.quitToLobby();
    });
  }

  // ── Input handling ────────────────────────────────────────────────────

  private addChar(ch: string) {
    if (this.timerDone || this.phase !== 'playing' || this.isQuitModalOpen) return;
    const targetLen = this.currentEq.targetAnswer.length;
    if (targetLen === 0) return;

    this.audio.playClick();
    this.answerInput += ch;

    if (this.answerInput.length >= targetLen) {
      this.answerInput = this.answerInput.slice(0, targetLen);
      this.updateInputDisplay();
      this.time.delayedCall(80, () => this.finishRound(this.answerInput, false));
    } else {
      this.updateInputDisplay();
    }
  }

  private deleteChar() {
    if (this.timerDone || this.phase !== 'playing' || this.isQuitModalOpen) return;
    this.audio.playClick();
    this.answerInput = this.answerInput.slice(0, -1);
    this.updateInputDisplay();
  }

  private updateInputDisplay() {
    const targetLen = this.currentEq.targetAnswer.length;
    const padded = this.answerInput.padEnd(targetLen, ' ');
    this.answerBoard?.setValue(padded);
    this.renderTickRail(this.answerInput.length, targetLen);
  }

  // ── Round resolution ──────────────────────────────────────────────────

  private finishRound(finalInput: string, timeout: boolean) {
    if (this.timerDone) return;
    this.timerDone = true;
    this.timerEvent?.destroy();
    if (this.onKeyDown) {
      window.removeEventListener('keydown', this.onKeyDown);
      this.onKeyDown = undefined;
    }
    this.audio.stopMusic();

    const timeTaken = Math.min(this.timeLimit, (performance.now() - this.startTime) / 1000);
    const isCorrect = !timeout && finalInput === this.currentEq.targetAnswer;
    const beforeState = this.engine.getState();

    let points = 0;
    if (isCorrect) {
      const speedBonus = Math.max(0, (this.timeLimit - timeTaken) * 8);
      points = Math.round(100 + speedBonus);
      this.audio.playCorrect();
    } else {
      this.audio.playFail();
    }

    const result: RoundResult = {
      roundIndex: beforeState.stageInTier,
      equation: this.currentEq.equation,
      targetAnswer: this.currentEq.targetAnswer,
      playerInput: finalInput,
      timeTaken,
      timeLimit: this.timeLimit,
      status: timeout ? 'timeout' : isCorrect ? 'correct' : 'failed',
      points,
    };

    const newState = this.engine.submitRoundResult(result);
    this.showRoundResult(result, newState);
  }

  private showRoundResult(result: RoundResult, state: LadderState) {
    this.phase = 'round_result';
    const ok = result.status === 'correct';
    const timeout = result.status === 'timeout';
    const c = theme.color;
    const g = state.phase === 'limit_break';
    const tone: 'go' | 'stop' | 'wait' = ok ? 'go' : timeout ? 'wait' : 'stop';
    const stampText = ok ? (g ? 'CLEARED' : 'CONFIRMED') : timeout ? 'DELAYED' : 'CANCELLED';

    let btnLabel = 'CONTINUE';
    if (state.phase === 'game_over' || state.phase === 'run_complete') {
      btnLabel = 'SEE RESULTS';
    } else if (state.phase === 'tier_cleared') {
      btnLabel = 'CONTINUE →';
    } else if (state.phase === 'hidden_bonus') {
      btnLabel = `STAGE ${state.stageInTier} →`;
    } else if (state.phase === 'limit_break') {
      btnLabel = 'STAGE 11 →';
    } else {
      btnLabel = `ROUND ${state.stageInTier} →`;
    }

    this.containerEl.innerHTML = `
      <div style="flex:1;width:100%;max-width:480px;padding:24px 20px;display:flex;flex-direction:column;
        align-items:center;justify-content:center;text-align:center;box-sizing:border-box;
        background:${g ? c.casing : c.boardBlack};">

        <div style="margin-bottom:22px;">${stamp(stampText, tone)}</div>

        <div style="width:100%;max-width:320px;background:${c.boardBlackRaised};border:1px solid ${c.hairline};
          border-radius:8px;padding:16px 18px;display:flex;flex-direction:column;gap:11px;margin-bottom:22px;
          font-size:12px;position:relative;">
          <div style="position:absolute;left:-1px;top:50%;width:12px;height:12px;border-radius:50%;
            background:${c.boardBlack};transform:translate(-50%,-50%);"></div>
          <div style="position:absolute;right:-1px;top:50%;width:12px;height:12px;border-radius:50%;
            background:${c.boardBlack};transform:translate(50%,-50%);"></div>
          ${ticketRow('Equation', `${result.equation} = ${result.targetAnswer}`, c.flapIvory)}
          ${ticketRow('Your entry', timeout ? '(no entry)' : (result.playerInput || '(empty)'), ok ? c.trackGreenBright : c.alertVermilion)}
          ${ticketRow('Time', `${result.timeTaken.toFixed(3)}s / ${result.timeLimit.toFixed(1)}s`, c.signalAmber)}
          ${ok ? ticketRow('Points', `+${result.points}`, c.trackGreenBright) : ''}
        </div>

        <button id="btn-next" style="width:100%;max-width:320px;padding:15px 0;
          background:${g ? c.signalAmber : c.flapIvory};border:none;border-radius:6px;color:${c.ink};
          font-family:${theme.font.display};font-weight:800;font-size:14px;letter-spacing:0.06em;
          text-transform:uppercase;cursor:pointer;">
          ${btnLabel}
        </button>
      </div>
    `;

    this.containerEl.querySelector('#btn-next')?.addEventListener('click', () => {
      this.audio.playClick();
      this.onIntermissionComplete(state);
    });
  }

  private onIntermissionComplete(state: LadderState) {
    if (state.phase === 'game_over' || state.phase === 'run_complete') {
      this.goToGameOver();
      return;
    }

    if (state.phase === 'tier_cleared') {
      const resolved = this.engine.resolveTierClearedTransition();
      if (resolved.phase === 'hidden_bonus') {
        this.showStageUnlockScreen('hidden_stages', resolved);
        return;
      }
      if (resolved.phase === 'game_over' || resolved.phase === 'run_complete') {
        this.goToGameOver();
        return;
      }
      this.currentEq = generateEquation(resolved.tier);
      this.showCountdown();
      return;
    }

    if (state.phase === 'limit_break' && state.reachedLimitBreak && state.stageInTier === 11) {
      this.showStageUnlockScreen('limit_break', state);
      return;
    }

    this.currentEq = generateEquation(state.tier);
    this.showCountdown();
  }

  private showStageUnlockScreen(type: 'hidden_stages' | 'limit_break', state: LadderState) {
    this.phase = 'round_result';
    if (this.onKeyDown) window.removeEventListener('keydown', this.onKeyDown);

    const c = theme.color;
    const isHidden = type === 'hidden_stages';
    const accent = isHidden ? c.signalAmber : c.trackGreenBright;

    const screen = document.createElement('div');
    screen.id = 'stage-unlock-screen';
    screen.style.cssText = `
      position:absolute;inset:0;z-index:500;background:${c.casing};display:flex;flex-direction:column;
      align-items:center;justify-content:center;padding:24px;font-family:${theme.font.mono};text-align:center;
    `;

    const headline = isHidden ? 'ANOMALY DETECTED' : 'FINAL BOARDING';

    if (isHidden) {
      screen.innerHTML = `
        <div style="max-width:380px;display:flex;flex-direction:column;align-items:center;gap:14px;">
          ${eyebrow('BENCHMARK SHATTERED', c.trackGreenBright)}
          <div id="unlock-flap"></div>
          <p style="font-size:12px;color:${c.textMuted};line-height:1.8;margin:0;">
            Your speed cleared the ${TIER_LABELS[state.tier]} gate's community benchmark.
            Restricted stages 6–10 are now open — mandatory before you can proceed.
          </p>
          <div style="font-size:10px;color:${c.textFaint};border-top:1px dashed ${c.hairlineStrong};
            padding-top:10px;width:100%;text-align:left;line-height:1.9;">
            &gt; Initializing hidden stages 6–10...<br>
            &gt; Time multiplier: ×0.90 per stage<br>
            &gt; Warning: one mistake ends the run.
          </div>
          <button id="btn-enter-system" style="width:100%;padding:15px 0;background:${accent};border:none;
            border-radius:6px;color:${c.ink};font-family:${theme.font.display};font-weight:800;font-size:13px;
            letter-spacing:0.06em;text-transform:uppercase;cursor:pointer;margin-top:8px;">Enter Restricted Stages</button>
        </div>
      `;
    } else {
      screen.innerHTML = `
        <div style="max-width:380px;display:flex;flex-direction:column;align-items:center;gap:14px;">
          ${eyebrow('BEYOND SCHEDULE', c.trackGreenBright)}
          <div id="unlock-flap"></div>
          <p style="font-size:12px;color:${c.textMuted};line-height:1.8;margin:0;">
            Boss gate's hidden stages are cleared. One departure remains — theoretically
            unachievable by human hands.
          </p>
          <div style="font-size:11px;color:${c.trackGreenBright};font-weight:700;border:1px dashed rgba(91,138,108,0.35);
            background:rgba(60,90,69,0.12);border-radius:6px;padding:12px;width:100%;">
            🏅 REWARD: Permanent neon call-sign styling on the ladder.
          </div>
          <button id="btn-enter-system" style="width:100%;padding:15px 0;background:${accent};border:none;
            border-radius:6px;color:${c.ink};font-family:${theme.font.display};font-weight:800;font-size:13px;
            letter-spacing:0.06em;text-transform:uppercase;cursor:pointer;margin-top:8px;">Attempt Final Boarding</button>
        </div>
      `;
    }

    this.containerEl.appendChild(screen);

    const mountPoint = screen.querySelector('#unlock-flap') as HTMLElement;
    const flapBoard = new FlapBoard(mountPoint, headline.length, 'md', isHidden ? 'amber' : 'ivory');
    flapBoard.setValue(' '.repeat(headline.length), false);
    this.time.delayedCall(150, () => flapBoard.setValue(headline));

    screen.querySelector('#btn-enter-system')?.addEventListener('click', () => {
      this.audio.playClick();
      screen.remove();
      this.currentEq = generateEquation(state.tier);
      this.showCountdown();
    });
  }

  // ── Exit paths ────────────────────────────────────────────────────────

  private goToGameOver() {
    const state = this.engine.getState();
    const identity = getIdentity();
    const username = identity?.username ?? '';
    const snapshot = this.engine.getLastClearedSnapshot();

    // Overall accuracy across every round attempted this run (for the "on this attempt"
    // stat only — NOT used to decide leaderboard eligibility, which is gated on `snapshot`).
    const correct = state.overallResults.filter(r => r.status === 'correct').length;
    const attemptAccuracy = state.overallResults.length > 0 ? correct / state.overallResults.length : 0;

    this.scene.start('GameOver', {
      snapshot,
      unlockedTierReached: this.engine.getHighestTierReachedThisRun(),
      username,
      audio: this.audio,
      attemptAccuracy,
      badgesEarned: state.clearedTierBadges,
      hasLimitBreakAward: this.engine.hasLimitBreakAward(),
    });
  }

  private quitToLobby() {
    this.timerEvent?.destroy();
    if (this.onKeyDown) window.removeEventListener('keydown', this.onKeyDown);
    this.audio.stopMusic();
    this.scene.start('MainMenu');
  }
}

function ticketRow(label: string, value: string, color: string) {
  return `
    <div style="display:flex;justify-content:space-between;align-items:center;
      border-top:1px dashed ${theme.color.hairline};padding-top:9px;gap:8px;">
      <span style="color:${theme.color.textFaint};white-space:nowrap;font-size:10px;letter-spacing:0.04em;">${label}</span>
      <span style="color:${color};font-weight:700;text-align:right;word-break:break-all;">${value}</span>
    </div>`;
}
