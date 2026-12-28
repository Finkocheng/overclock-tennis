import { GameController } from './game';
import {
  AI_CONFIGS,
  AI_ORDER,
  CHARACTER_ORDER,
  CHARACTERS,
  CHIPS,
  GameHUDState,
  PlayerIndex,
  PlayerRuntimeHUD,
  Vec2,
} from './types';

function renderStickSvg(pos: Vec2, trail: Vec2[], accent: string): string {
  const cx = 24;
  const cy = 24;
  const r = 17;
  const pts = trail
    .map((pt, i) => {
      const tx = cx + pt.x * r;
      const ty = cy + pt.y * r;
      const alpha = ((i + 1) / trail.length) * 0.45;
      return `<circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="2" fill="${accent}" fill-opacity="${alpha.toFixed(2)}" />`;
    })
    .join('');
  const dx = cx + pos.x * r;
  const dy = cy + pos.y * r;
  return `<svg viewBox="0 0 48 48" class="stick-svg">
    <circle cx="24" cy="24" r="19" fill="rgba(15,23,42,0.72)" stroke="rgba(148,163,184,0.35)" stroke-width="1.5"/>
    <line x1="24" y1="7" x2="24" y2="41" stroke="rgba(148,163,184,0.18)" stroke-width="1"/>
    <line x1="7" y1="24" x2="41" y2="24" stroke="rgba(148,163,184,0.18)" stroke-width="1"/>
    ${pts}
    <circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="4.8" fill="${accent}" stroke="#fff" stroke-width="1.2"/>
  </svg>`;
}

export class UIManager {
  private root: HTMLElement;
  private game: GameController;
  private lastStructKey = '';
  private lastCalloutId = -1;
  private boundClick = false;

  constructor(root: HTMLElement, game: GameController) {
    this.root = root;
    this.game = game;
    this.root.addEventListener('click', this.onClick);
    this.root.addEventListener('input', this.onInput);
    this.boundClick = true;
  }

  public dispose(): void {
    if (this.boundClick) {
      this.root.removeEventListener('click', this.onClick);
      this.root.removeEventListener('input', this.onInput);
    }
  }

  private onClick = (e: Event): void => {
    const target = (e.target as HTMLElement | null)?.closest('[data-action]') as HTMLElement | null;
    if (!target) return;
    const action = target.dataset.action;
    const idx = Number(target.dataset.player ?? '0') as PlayerIndex;

    if (action === 'mode-1p') this.game.enterReady('1p');
    else if (action === 'mode-2p') this.game.enterReady('2p');
    else if (action === 'home') this.game.goHome();
    else if (action === 'ruleset-classic') this.game.setRuleset('classic');
    else if (action === 'ruleset-chaos') this.game.setRuleset('chaos');
    else if (action === 'score-target') this.game.setTargetScore(Number(target.dataset.score ?? '5'));
    else if (action === 'ai-diff') this.game.setAiDifficulty(target.dataset.diff as 'novice' | 'pro' | 'overclock');
    else if (action === 'pick-char') this.game.selectCharacter(idx, target.dataset.char as 'penguin' | 'lion' | 'mecha');
    else if (action === 'ctrl-stick') this.game.setControlMode(idx, 'stick');
    else if (action === 'ctrl-motion') this.game.setControlMode(idx, 'motion');
    else if (action === 'ready-toggle') this.game.togglePlayerReady(idx);
    else if (action === 'skip-calib') this.game.skipMotionCalibration(idx);
    else if (action === 'start-now') this.game.startMatch();
    else if (action === 'pick-chip') this.game.pickChip(idx, target.dataset.chip as 'giant_racket' | 'triple_ball' | 'trigger_overload' | 'mega_bomb');
    else if (action === 'rematch') this.game.startMatch();
    else if (action === 'back-ready') this.game.enterReady(this.game.getPlayMode());
    else if (action === 'mute') this.game.toggleMute();
    else if (action === 'pause-toggle') this.game.togglePause();
    else if (action === 'pause-resume') this.game.resumeMatch();
    else if (action === 'pause-restart') this.game.startMatch();
  };

  private onInput = (e: Event): void => {
    const el = e.target as HTMLInputElement | null;
    if (!el || el.dataset.action !== 'sens-slider') return;
    const idx = Number(el.dataset.player ?? '0') as PlayerIndex;
    this.game.setMotionSensitivity(idx, Number(el.value));
  };

  private computeStructKey(state: GameHUDState): string {
    const p0 = state.players[0];
    const p1 = state.players[1];
    const modelsKey = `${state.modelsLoaded.penguin ? 1 : 0}${state.modelsLoaded.lion ? 1 : 0}${state.modelsLoaded.mecha ? 1 : 0}`;
    if (state.screen === 'home') {
      return `home|${state.muted ? 1 : 0}|${state.homeCursor}`;
    }
    if (state.screen === 'ready') {
      return `ready|${state.playMode}|${state.ruleset}|${state.targetScore}|${state.aiDifficulty}|${state.muted ? 1 : 0}|${p0.charId}|${p0.controlMode}|${p0.ready ? 1 : 0}|${p0.input.motionCalibrated ? 1 : 0}|${p0.input.motionHintVisible ? 1 : 0}|${p1.charId}|${p1.controlMode}|${p1.ready ? 1 : 0}|${p1.input.motionCalibrated ? 1 : 0}|${p1.input.motionHintVisible ? 1 : 0}|${modelsKey}`;
    }
    if (state.screen === 'playing') {
      return `playing|${state.playMode}|${state.ruleset}|${state.targetScore}|${state.muted ? 1 : 0}|${state.paused ? 1 : 0}|${state.paused ? state.pauseCursor : -1}|${p0.charId}|${p0.controlMode}|${p0.chips.join(',')}|${p1.charId}|${p1.controlMode}|${p1.chips.join(',')}|${p1.isAi ? 1 : 0}`;
    }
    if (state.screen === 'chip_select') {
      return `chip|${state.playMode}|${state.chipChoices[0].join(',')}|${state.chipChoices[1].join(',')}|${state.chipPicked[0] ?? ''}|${state.chipPicked[1] ?? ''}|${state.chipCursor[0]}|${state.chipCursor[1]}`;
    }
    return `over|${state.winnerIndex ?? -1}|${p0.score}|${p1.score}`;
  }

  public render(state: GameHUDState): void {
    const structKey = this.computeStructKey(state);
    if (structKey !== this.lastStructKey) {
      this.lastStructKey = structKey;
      if (state.screen === 'home') this.buildHome(state);
      else if (state.screen === 'ready') this.buildReady(state);
      else if (state.screen === 'playing') this.buildPlaying(state);
      else if (state.screen === 'chip_select') this.buildChipSelect(state);
      else if (state.screen === 'match_over') this.buildMatchOver(state);
      return;
    }

    // 仅原地更新高频数据，绝不销毁按钮/滑条 DOM，彻底杜绝吞点击
    if (state.screen === 'home') this.patchHome(state);
    else if (state.screen === 'ready') this.patchReady(state);
    else if (state.screen === 'playing') this.patchPlaying(state);
    else if (state.screen === 'chip_select') this.patchChipSelect(state);
  }

  private buildHome(state: GameHUDState): void {
    const padLabel =
      state.connectedGamepads > 0
        ? `已连接 ${state.connectedGamepads} 个手柄`
        : '未检测到手柄（可用 WASD + Q/E + 空格预览）';
    this.root.innerHTML = `
      <div class="overlay home-overlay">
        <div class="top-chip-row">
          <span class="badge-brand">MOJHON · 墨将</span>
          <span id="pad-badge" class="badge-pad ${state.connectedGamepads > 0 ? 'ok' : ''}">${padLabel}</span>
          <button class="btn-icon" data-action="mute">${state.muted ? '静音' : '音效'}</button>
        </div>
        <div class="home-hero">
          <h1 class="home-title">超频网球</h1>
          <p class="home-sub">双摇杆落点 · 霍尔线性扳机 · 握把包络震动 · 全局体感映射</p>
          <div class="home-cta-row">
            <button class="btn-primary ${state.homeCursor === 0 ? 'focused' : ''}" data-action="mode-1p">
              <span class="btn-big">单人挑战</span>
              <span class="btn-tip">对战 3 档 AI 机器人</span>
            </button>
            <button class="btn-secondary ${state.homeCursor === 1 ? 'focused' : ''}" data-action="mode-2p">
              <span class="btn-big">双人分屏</span>
              <span class="btn-tip">16:9 横屏左右双相机对战</span>
            </button>
          </div>
          <div class="key-strip">
            <span>菜单：点击 / 方向键 / A·D + Enter</span>
            <span>移动：WASD</span>
            <span>控力：Q / E</span>
            <span>格挡/必杀：空格</span>
            <span>暂停：Start / Esc</span>
          </div>
        </div>
      </div>
    `;
  }

  private patchHome(state: GameHUDState): void {
    const badge = document.getElementById('pad-badge');
    if (badge) {
      const label =
        state.connectedGamepads > 0
          ? `已连接 ${state.connectedGamepads} 个手柄`
          : '未检测到手柄（可用 WASD + Q/E + 空格预览）';
      if (badge.textContent !== label) badge.textContent = label;
      badge.classList.toggle('ok', state.connectedGamepads > 0);
    }
  }

  private renderReadyCard(p: PlayerRuntimeHUD, idx: PlayerIndex, state: GameHUDState): string {
    const spec = CHARACTERS[p.charId];
    const showCalib = p.controlMode === 'motion';
    const pctFlick = Math.round(p.input.flickSpeed * 100);
    return `
      <div class="ready-card ${p.ready ? 'is-ready' : ''}" style="--accent:${spec.accentHex}">
        <div class="rc-head">
          <span class="rc-tag">P${idx + 1} ${idx === 0 ? '左侧/下方' : '右侧/对面'} · <b>${spec.name}</b></span>
          <span id="rc-src-${idx}" class="rc-src">${p.input.source === 'gamepad' ? '手柄已接入' : '键盘兜底'}</span>
        </div>
        <div class="rc-char-row">
          ${CHARACTER_ORDER.map((cid) => {
            const c = CHARACTERS[cid];
            const loaded = state.modelsLoaded[cid] ? 'GLB' : '3D';
            return `<button class="char-pill ${p.charId === cid ? 'active' : ''}" data-action="pick-char" data-player="${idx}" data-char="${cid}">
              <strong>${c.name}</strong>
              <small>${loaded}</small>
            </button>`;
          }).join('')}
        </div>
        <div class="rc-info">
          <p><strong>${spec.passiveName}：</strong>${spec.passiveShort}</p>
          <p><strong>${spec.ultName}：</strong>${spec.ultShort}</p>
        </div>
        <div class="rc-bottom-row">
          <div class="rc-mode-row">
            <button class="mode-pill ${p.controlMode === 'stick' ? 'active' : ''}" data-action="ctrl-stick" data-player="${idx}">摇杆</button>
            <button class="mode-pill ${p.controlMode === 'motion' ? 'active' : ''}" data-action="ctrl-motion" data-player="${idx}">体感</button>
          </div>
          <button class="btn-ready ${p.ready ? 'ready-on' : ''}" data-action="ready-toggle" data-player="${idx}">
            ${p.ready ? '已准备（取消）' : '确认准备 (A)'}
          </button>
        </div>
        ${
          showCalib
            ? `<div class="calib-box ${p.input.motionCalibrated ? 'ok' : ''}">
                <div class="calib-top">
                  <span>${p.input.motionCalibrated ? '体感校准已通过' : '左右轻甩手柄激活体感'}</span>
                  ${!p.input.motionCalibrated ? `<button class="btn-link" data-action="skip-calib" data-player="${idx}">跳过校准</button>` : ''}
                </div>
                <div class="calib-bar"><div id="calib-fill-${idx}" class="calib-fill" style="width:${p.input.motionCalibrated ? 100 : pctFlick}%"></div></div>
                ${
                  p.input.motionHintVisible
                    ? `<div class="calib-hint">请先在手柄或驱动中开启「全局体感映射右摇杆（常驻生效，不要设为仅按 LT 激活）」</div>`
                    : ''
                }
              </div>`
            : ''
        }
      </div>
    `;
  }

  private buildReady(state: GameHUDState): void {
    const scoreOpts = state.ruleset === 'classic' ? [5, 7] : [7, 9];
    const is2p = state.playMode === '2p';
    const p0Spec = CHARACTERS[state.players[0].charId];
    const p1Spec = CHARACTERS[state.players[1].charId];

    this.root.innerHTML = `
      <div class="overlay ready-overlay">
        ${is2p ? '<div class="split-divider"></div>' : ''}
        <div class="ready-topbar">
          <button class="btn-ghost" data-action="home">← 返回首页</button>
          <div class="switch-group">
            <button class="seg-btn ${state.ruleset === 'classic' ? 'active' : ''}" data-action="ruleset-classic">经典竞技</button>
            <button class="seg-btn ${state.ruleset === 'chaos' ? 'active' : ''}" data-action="ruleset-chaos">超频乱斗</button>
          </div>
          <div class="switch-group">
            ${scoreOpts
              .map(
                (sc) => `<button class="seg-btn ${state.targetScore === sc ? 'active' : ''}" data-action="score-target" data-score="${sc}">${sc} 分制</button>`,
              )
              .join('')}
          </div>
          ${
            !is2p
              ? `<div class="switch-group">
                  ${AI_ORDER.map(
                    (d) => `<button class="seg-btn ${state.aiDifficulty === d ? 'active' : ''}" data-action="ai-diff" data-diff="${d}">AI ${AI_CONFIGS[d].name}</button>`,
                  ).join('')}
                </div>`
              : ''
          }
          <button class="btn-icon" data-action="mute">${state.muted ? '静音' : '音效'}</button>
        </div>

        <div class="ready-stage-badges ${is2p ? 'two-col' : 'one-col'}">
          <div class="stage-nameplate" style="--accent:${p0Spec.accentHex}">
            <span class="np-player">P1</span>
            <strong>${p0Spec.name}</strong>
            <small>${p0Spec.roleTag}</small>
          </div>
          ${
            is2p
              ? `<div class="stage-nameplate" style="--accent:${p1Spec.accentHex}">
                  <span class="np-player p2">P2</span>
                  <strong>${p1Spec.name}</strong>
                  <small>${p1Spec.roleTag}</small>
                </div>`
              : ''
          }
        </div>

        <div class="ready-cards ${is2p ? 'two-col' : 'one-col'}">
          ${this.renderReadyCard(state.players[0], 0, state)}
          ${is2p ? this.renderReadyCard(state.players[1], 1, state) : ''}
        </div>
      </div>
    `;
  }

  private patchReady(state: GameHUDState): void {
    for (const idx of [0, 1] as PlayerIndex[]) {
      const p = state.players[idx];
      const srcEl = document.getElementById(`rc-src-${idx}`);
      if (srcEl) {
        const text = p.input.source === 'gamepad' ? '手柄已接入' : '键盘兜底';
        if (srcEl.textContent !== text) srcEl.textContent = text;
      }
      const fillEl = document.getElementById(`calib-fill-${idx}`);
      if (fillEl) {
        fillEl.style.width = `${p.input.motionCalibrated ? 100 : Math.round(p.input.flickSpeed * 100)}%`;
      }
    }
  }

  private renderHudWidget(p: PlayerRuntimeHUD, idx: PlayerIndex): string {
    const accent = idx === 0 ? '#00d4ff' : '#f55b00';
    return `
      <div class="hw-hud ${idx === 0 ? 'left' : 'right'}" style="--accent:${accent}">
        <div class="hw-row">
          <div class="hw-meta">
            <span class="hw-name">P${idx + 1} ${CHARACTERS[p.charId].name}</span>
            <span class="hw-heat">过热 <span id="hw-heat-${idx}"><span class="heat-pip"></span><span class="heat-pip"></span><span class="heat-pip"></span></span></span>
          </div>
          <span id="hw-flash-${idx}" class="hw-flash" style="display:none"></span>
        </div>
        <div class="hw-controls">
          <div class="stick-pair">
            <span id="hw-ls-${idx}">${renderStickSvg(p.input.ls, p.input.lsTrail, accent)}</span>
            <span id="hw-rs-${idx}">${renderStickSvg(p.input.rs, p.input.rsTrail, '#f8fafc')}</span>
          </div>
          <div class="trig-col">
            <div class="trig-row">
              <span>LT</span>
              <div class="trig-bar"><div id="hw-lt-fill-${idx}" class="trig-fill" style="width:0%"></div></div>
              <em id="hw-lt-txt-${idx}">0%</em>
            </div>
            <div class="trig-row">
              <span>RT</span>
              <div class="trig-bar"><div id="hw-rt-fill-${idx}" class="trig-fill" style="width:0%"></div></div>
              <em id="hw-rt-txt-${idx}">0%</em>
            </div>
            <div class="trig-row">
              <span>能量</span>
              <div class="trig-bar"><div id="hw-en-fill-${idx}" class="trig-fill energy" style="width:0%"></div></div>
              <em id="hw-en-txt-${idx}">0%</em>
            </div>
          </div>
        </div>
        ${
          p.controlMode === 'motion'
            ? `<div class="motion-row">
                <span>甩动</span>
                <div class="trig-bar"><div id="hw-fl-fill-${idx}" class="trig-fill motion" style="width:0%"></div></div>
                <input type="range" min="0.5" max="2.0" step="0.1" value="${p.motionSensitivity.toFixed(1)}" data-action="sens-slider" data-player="${idx}" />
                <em id="hw-sens-${idx}">${p.motionSensitivity.toFixed(1)}×</em>
              </div>`
            : ''
        }
        ${p.chips.length > 0 ? `<div class="chip-tags">${p.chips.map((c) => `<span style="border-color:${CHIPS[c].color}">${CHIPS[c].name}</span>`).join('')}</div>` : ''}
        <div id="hw-warn-${idx}" class="hud-warn" style="display:none">当前连接不支持网页震动（建议有线/2.4G XInput）</div>
      </div>
    `;
  }

  private renderPauseOverlay(state: GameHUDState): string {
    const items: Array<{ label: string; action: string }> = [
      { label: '继续对局', action: 'pause-resume' },
      { label: '重开本局', action: 'pause-restart' },
      { label: '返回选人', action: 'back-ready' },
      { label: '返回首页', action: 'home' },
    ];
    return `
      <div class="overlay pause-overlay">
        <div class="pause-card">
          <div class="pause-head">
            <span class="badge-brand">已暂停</span>
            <h2>超频网球</h2>
          </div>
          <div class="pause-actions">
            ${items
              .map(
                (it, idx) => `
                  <button class="pause-btn ${state.pauseCursor === idx ? 'focused' : ''}" data-action="${it.action}">
                    ${it.label}
                  </button>
                `,
              )
              .join('')}
          </div>
          <div class="pause-hint">方向键 / 摇杆上下选择 · A / Enter 确认 · Start / Esc 继续</div>
        </div>
      </div>
    `;
  }

  private buildPlaying(state: GameHUDState): void {
    const isSplit = state.playMode === '2p';
    this.root.innerHTML = `
      <div class="play-hud">
        ${isSplit ? '<div class="split-divider"></div>' : ''}
        <div id="ult-alert" class="ult-alert" style="display:none"><span>准备格挡！(LT + RT)</span></div>
        <div class="score-topbar">
          <div class="top-left-tools">
            <button class="btn-tiny" data-action="pause-toggle">暂停</button>
            <button class="btn-tiny" data-action="home">首页</button>
          </div>
          <div class="score-pill">
            <span id="sc-p1" class="sc p1">${state.players[0].score}</span>
            <span class="sc-mid">
              <b>${state.ruleset === 'classic' ? '经典' : '乱斗'} · ${state.targetScore}分</b>
              <small id="sc-rally">待发球</small>
            </span>
            <span id="sc-p2" class="sc p2">${state.players[1].score}</span>
          </div>
          <div class="top-right-tools">
            <span id="fps-badge" class="fps-badge">${state.fps} FPS</span>
            <button class="btn-tiny" data-action="mute">${state.muted ? '静音' : '音效'}</button>
          </div>
        </div>
        <div id="bomb-timer" class="bomb-timer" style="display:none"></div>
        <div id="event-banner" class="event-banner" style="display:none"></div>
        <div id="hit-callout" class="hit-callout" style="display:none">
          <div id="callout-main" class="callout-main"></div>
          <div id="callout-sub" class="callout-sub"></div>
        </div>
        <div id="first-tip" class="first-match-tip" style="display:none">
          LT/RT 捏住控力 · LT+RT 格挡/必杀 · Start/Esc 暂停
        </div>
        ${this.renderHudWidget(state.players[0], 0)}
        ${isSplit || !state.players[1].isAi ? this.renderHudWidget(state.players[1], 1) : ''}
        ${state.paused ? this.renderPauseOverlay(state) : ''}
      </div>
    `;
    this.patchPlaying(state);
  }

  private patchPlaying(state: GameHUDState): void {
    const isSplit = state.playMode === '2p';
    const tierNames = ['普通球', '火焰球', '闪电球', '太阳陨石球'];

    const s1 = document.getElementById('sc-p1');
    if (s1) s1.textContent = String(state.players[0].score);
    const s2 = document.getElementById('sc-p2');
    if (s2) s2.textContent = String(state.players[1].score);
    const rallyEl = document.getElementById('sc-rally');
    if (rallyEl) {
      rallyEl.textContent = state.rallyCount > 0 ? `${state.rallyCount} 拍 · ${tierNames[state.ballTier]}` : '待发球';
    }
    const fpsEl = document.getElementById('fps-badge');
    if (fpsEl) fpsEl.textContent = `${state.fps} FPS`;

    const alertEl = document.getElementById('ult-alert');
    if (alertEl) {
      if (state.alertDefenderIndex !== null) {
        alertEl.style.display = 'flex';
        alertEl.className = `ult-alert ${isSplit ? (state.alertDefenderIndex === 0 ? 'half-left' : 'half-right') : 'full'}`;
      } else {
        alertEl.style.display = 'none';
      }
    }

    const bombEl = document.getElementById('bomb-timer');
    if (bombEl) {
      if (state.bombCountdown !== null) {
        bombEl.style.display = 'block';
        bombEl.textContent = `炸弹 ${state.bombCountdown.toFixed(1)}s`;
      } else {
        bombEl.style.display = 'none';
      }
    }

    const bannerEl = document.getElementById('event-banner');
    if (bannerEl) {
      if (state.bannerText) {
        bannerEl.style.display = 'block';
        bannerEl.textContent = state.bannerText;
        bannerEl.style.color = state.bannerColor;
      } else {
        bannerEl.style.display = 'none';
      }
    }

    // 线性扳机大字爆评（原地更新，不销毁按钮 DOM）
    const calloutEl = document.getElementById('hit-callout');
    if (calloutEl) {
      if (state.callout && state.callout.remaining > 0) {
        const c = state.callout;
        calloutEl.style.display = 'flex';
        const mainEl = document.getElementById('callout-main');
        const subEl = document.getElementById('callout-sub');
        if (mainEl) {
          mainEl.textContent = c.text;
          mainEl.style.color = c.color;
        }
        if (subEl) {
          subEl.textContent = c.subText;
        }
        calloutEl.style.background = c.accentBg;
        const fadeRatio = Math.min(1, c.remaining / 0.22);
        calloutEl.style.opacity = fadeRatio.toFixed(2);
        if (c.id !== this.lastCalloutId) {
          this.lastCalloutId = c.id;
          calloutEl.classList.remove('pop');
          void calloutEl.offsetWidth;
          calloutEl.classList.add('pop');
        }
      } else {
        calloutEl.style.display = 'none';
      }
    }

    // 首次进局 3 秒极简操作提示条
    const tipEl = document.getElementById('first-tip');
    if (tipEl) {
      if (state.showFirstMatchTip && state.firstMatchTipOpacity > 0.01) {
        tipEl.style.display = 'block';
        tipEl.style.opacity = state.firstMatchTipOpacity.toFixed(2);
      } else {
        tipEl.style.display = 'none';
      }
    }

    const nowMs = performance.now();
    for (const idx of [0, 1] as PlayerIndex[]) {
      const p = state.players[idx];
      const accent = idx === 0 ? '#00d4ff' : '#f55b00';

      const heatWrap = document.getElementById(`hw-heat-${idx}`);
      if (heatWrap) {
        const pips = heatWrap.children;
        for (let i = 0; i < Math.min(3, pips.length); i++) {
          pips[i].className = `heat-pip ${p.overheated ? 'over' : i < p.heat ? 'on' : ''}`;
        }
      }

      const flashEl = document.getElementById(`hw-flash-${idx}`);
      if (flashEl) {
        const showSample = p.input.lastSampleLabel && nowMs - p.input.lastSampleAt < 950;
        if (showSample) {
          flashEl.style.display = 'inline-block';
          flashEl.textContent = p.input.lastSampleLabel;
        } else {
          flashEl.style.display = 'none';
        }
      }

      const lsWrap = document.getElementById(`hw-ls-${idx}`);
      if (lsWrap) lsWrap.innerHTML = renderStickSvg(p.input.ls, p.input.lsTrail, accent);
      const rsWrap = document.getElementById(`hw-rs-${idx}`);
      if (rsWrap) rsWrap.innerHTML = renderStickSvg(p.input.rs, p.input.rsTrail, '#f8fafc');

      const ltPct = Math.round(p.input.lt * 100);
      const ltFill = document.getElementById(`hw-lt-fill-${idx}`);
      if (ltFill) {
        ltFill.style.width = `${ltPct}%`;
        ltFill.className = `trig-fill ${p.input.lt >= 0.85 ? 'hot' : p.input.lt >= 0.3 ? 'mid' : ''}`;
      }
      const ltTxt = document.getElementById(`hw-lt-txt-${idx}`);
      if (ltTxt) ltTxt.textContent = `${ltPct}%`;

      const rtPct = Math.round(p.input.rt * 100);
      const rtFill = document.getElementById(`hw-rt-fill-${idx}`);
      if (rtFill) {
        rtFill.style.width = `${rtPct}%`;
        rtFill.className = `trig-fill ${p.input.rt >= 0.85 ? 'hot' : p.input.rt >= 0.3 ? 'mid' : ''}`;
      }
      const rtTxt = document.getElementById(`hw-rt-txt-${idx}`);
      if (rtTxt) rtTxt.textContent = `${rtPct}%`;

      const enPct = Math.round(p.energy);
      const enFill = document.getElementById(`hw-en-fill-${idx}`);
      if (enFill) {
        enFill.style.width = `${enPct}%`;
        enFill.className = `trig-fill energy ${p.ultReady ? 'full' : ''}`;
      }
      const enTxt = document.getElementById(`hw-en-txt-${idx}`);
      if (enTxt) enTxt.textContent = p.ultReady ? '满' : `${enPct}%`;

      const flFill = document.getElementById(`hw-fl-fill-${idx}`);
      if (flFill) flFill.style.width = `${Math.round(p.input.flickSpeed * 100)}%`;
      const sensEl = document.getElementById(`hw-sens-${idx}`);
      if (sensEl) sensEl.textContent = `${p.motionSensitivity.toFixed(1)}×`;

      const warnEl = document.getElementById(`hw-warn-${idx}`);
      if (warnEl) {
        warnEl.style.display = p.input.source === 'gamepad' && !p.input.rumbleSupported ? 'block' : 'none';
      }
    }
  }

  private buildChipSelect(state: GameHUDState): void {
    const renderSide = (idx: PlayerIndex) => {
      const choices = state.chipChoices[idx];
      const picked = state.chipPicked[idx];
      return `
        <div class="chip-panel">
          <h3>P${idx + 1} ${CHARACTERS[state.players[idx].charId].name} · 选择超频芯片</h3>
          <div class="chip-list">
            ${choices
              .map((cid, ci) => {
                const c = CHIPS[cid];
                const isSelected = picked === cid;
                const isCursor = state.chipCursor[idx] === ci && picked === null;
                return `<button class="chip-card ${isSelected ? 'selected' : ''} ${isCursor ? 'cursor' : ''}" style="--chip:${c.color}" data-action="pick-chip" data-player="${idx}" data-chip="${cid}">
                  <span class="chip-tag">${c.tag}</span>
                  <strong>${c.name}</strong>
                  <p>${c.desc}</p>
                </button>`;
              })
              .join('')}
          </div>
          <div class="chip-status">${picked ? `已选：${CHIPS[picked].name}` : '点击卡片或按 A 键确认'}</div>
        </div>
      `;
    };

    this.root.innerHTML = `
      <div class="overlay chip-overlay">
        <div id="chip-timer" class="chip-timer">超频芯片三选一 · ${Math.ceil(state.chipSelectTimer)}s</div>
        <div class="chip-grid ${state.playMode === '2p' ? 'two-col' : 'one-col'}">
          ${renderSide(0)}
          ${state.playMode === '2p' ? renderSide(1) : ''}
        </div>
      </div>
    `;
  }

  private patchChipSelect(state: GameHUDState): void {
    const timerEl = document.getElementById('chip-timer');
    if (timerEl) timerEl.textContent = `超频芯片三选一 · ${Math.ceil(state.chipSelectTimer)}s`;
  }

  private buildMatchOver(state: GameHUDState): void {
    const wIdx = state.winnerIndex ?? 0;
    const wChar = CHARACTERS[state.players[wIdx].charId];
    this.root.innerHTML = `
      <div class="overlay end-overlay">
        <div class="end-card">
          <div class="end-badge" style="color:${wChar.accentHex}">P${wIdx + 1} 获胜</div>
          <h2>${wChar.name}</h2>
          <div class="end-score">${state.players[0].score} : ${state.players[1].score}</div>
          <div class="end-actions">
            <button class="btn-primary" data-action="rematch">再来一局 (A)</button>
            <button class="btn-secondary" data-action="back-ready">返回选人 (B)</button>
          </div>
        </div>
      </div>
    `;
  }
}
