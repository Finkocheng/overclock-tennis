import { GameController } from './game';
import { downloadMatchPoster } from './poster';
import {
  AI_CONFIGS,
  AI_ORDER,
  CHARACTER_ORDER,
  CHARACTERS,
  CHIP_RARITY_META,
  CHIPS,
  COURT_EVENTS,
  COURT_THEME_META,
  COURT_THEME_ORDER,
  ChipId,
  CourtThemeId,
  GameHUDState,
  PlayerIndex,
  PlayerRuntimeHUD,
  SYNERGIES,
  Vec2,
  CharacterId,
  getCardSynergyHint,
} from './types';

// 统一 16/18px 1.6 描边线性 SVG 图标库（替代全站散装 emoji）
const ICONS = {
  swords: '<svg viewBox="0 0 24 24" class="ui-ico" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="M13 19l6-6"/><path d="M16 16l4 4"/><path d="M19 21l2-2"/></svg>',
  users: '<svg viewBox="0 0 24 24" class="ui-ico" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  infinity: '<svg viewBox="0 0 24 24" class="ui-ico" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M18.178 8c5.096 0 5.096 8 0 8-5.095 0-7.133-8-12.739-8-4.585 0-4.585 8 0 8 5.606 0 7.644-8 12.74-8z"/></svg>',
  book: '<svg viewBox="0 0 24 24" class="ui-ico" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
  volOn: '<svg viewBox="0 0 24 24" class="ui-ico sm" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>',
  volOff: '<svg viewBox="0 0 24 24" class="ui-ico sm" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>',
  back: '<svg viewBox="0 0 24 24" class="ui-ico sm" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" class="ui-ico sm" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" class="ui-ico xs" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
  heart: '<svg viewBox="0 0 24 24" class="ui-ico heart" fill="currentColor" stroke="none"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>',
  download: '<svg viewBox="0 0 24 24" class="ui-ico sm" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" class="ui-ico xs" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>',
  brandMark: '<svg viewBox="0 0 20 20" class="brand-glyph" fill="none"><polygon points="10,1 19,10 10,19 1,10" stroke="currentColor" stroke-width="2"/><polygon points="10,5.5 14.5,10 10,14.5 5.5,10" fill="currentColor"/></svg>',
  timer: '<svg viewBox="0 0 24 24" class="ui-ico sm" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3L2 6"/><path d="M22 6l-3-3"/></svg>',
};

const CHAR_SHORT_TAG: Record<CharacterId, string> = {
  penguin: '冰控',
  lion: '暴扣',
  mecha: '激光',
  frog: '飞扑',
  whale: '预判',
};

function kbd(label: string): string {
  return `<kbd class="kbd-cap">${label}</kbd>`;
}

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

function summarizeChipStacks(chips: readonly ChipId[]): Array<{ id: ChipId; count: number }> {
  const order: ChipId[] = [];
  const map = new Map<ChipId, number>();
  for (const cid of chips) {
    if (!map.has(cid)) order.push(cid);
    map.set(cid, (map.get(cid) ?? 0) + 1);
  }
  return order.map((id) => ({ id, count: map.get(id) ?? 1 }));
}

export class UIManager {
  private root: HTMLElement;
  private game: GameController;
  private lastStructKey = '';
  private lastCalloutId = -1;
  private lastSpeedSeq = -1;
  private lastEndlessLives = -1;
  private lastState: GameHUDState | null = null;
  private boundClick = false;

  constructor(root: HTMLElement, game: GameController) {
    this.root = root;
    this.game = game;
    this.game.setPosterExporter(() => this.handleExportPoster());
    this.root.addEventListener('click', this.onClick);
    this.root.addEventListener('input', this.onInput);
    this.root.addEventListener('mouseover', this.onMouseOver);
    this.boundClick = true;
  }

  public dispose(): void {
    if (this.boundClick) {
      this.root.removeEventListener('click', this.onClick);
      this.root.removeEventListener('input', this.onInput);
      this.root.removeEventListener('mouseover', this.onMouseOver);
    }
  }

  private onMouseOver = (e: Event): void => {
    const card = (e.target as HTMLElement | null)?.closest('.chip-card[data-action="pick-chip"]') as HTMLElement | null;
    if (!card) return;
    const idx = Number(card.dataset.player ?? '0') as PlayerIndex;
    const ci = Number(card.dataset.index ?? '-1');
    if (ci >= 0) this.game.setChipCursor(idx, ci);
  };

  private onClick = (e: Event): void => {
    const target = (e.target as HTMLElement | null)?.closest('[data-action]') as HTMLElement | null;
    if (!target) return;
    const action = target.dataset.action;
    const idx = Number(target.dataset.player ?? '0') as PlayerIndex;

    if (action === 'mode-1p') this.game.enterReady('1p');
    else if (action === 'mode-2p') this.game.enterReady('2p');
    else if (action === 'mode-endless') this.game.enterEndless();
    else if (action === 'home') this.game.goHome();
    else if (action === 'ruleset-classic') this.game.setRuleset('classic');
    else if (action === 'ruleset-chaos') this.game.setRuleset('chaos');
    else if (action === 'ruleset-endless') this.game.setRuleset('endless');
    else if (action === 'court-theme') this.game.setCourtTheme(target.dataset.theme as CourtThemeId);
    else if (action === 'export-poster') {
      this.handleExportPoster();
    }
    else if (action === 'score-target') this.game.setTargetScore(Number(target.dataset.score ?? '5'));
    else if (action === 'ai-diff') this.game.setAiDifficulty(target.dataset.diff as 'novice' | 'pro' | 'overclock');
    else if (action === 'pick-char') this.game.selectCharacter(idx, target.dataset.char as 'penguin' | 'lion' | 'mecha');
    else if (action === 'ctrl-stick') this.game.setControlMode(idx, 'stick');
    else if (action === 'ctrl-motion') this.game.setControlMode(idx, 'motion');
    else if (action === 'ready-toggle') this.game.togglePlayerReady(idx);
    else if (action === 'skip-calib') this.game.skipMotionCalibration(idx);
    else if (action === 'ns-connect') void this.game.connectNsGyro(idx, false);
    else if (action === 'ns-connect-any') void this.game.connectNsGyro(idx, true);
    else if (action === 'ns-disconnect') void this.game.disconnectNsGyro(idx);
    else if (action === 'ns-recalib') this.game.recalibrateNsGyro(idx);
    else if (action === 'start-now') this.game.startMatch();
    else if (action === 'pick-chip') this.game.pickChip(idx, target.dataset.chip as ChipId);
    else if (action === 'reroll-chip') this.game.rerollChips(idx);
    else if (action === 'rematch') this.game.startMatch();
    else if (action === 'back-ready') this.game.enterReady(this.game.getPlayMode());
    else if (action === 'mute') this.game.toggleMute();
    else if (action === 'pause-toggle') this.game.togglePause();
    else if (action === 'pause-resume') this.game.resumeMatch();
    else if (action === 'pause-restart') {
      if (this.game.isTutorialActive()) this.game.startTutorial();
      else this.game.startMatch();
    } else if (action === 'start-tutorial') this.game.startTutorial();
    else if (action === 'skip-tutorial') this.game.skipTutorial(false);
    else if (action === 'tutorial-to-ready') this.game.skipTutorial(true);
    else if (action === 'practice-char') this.game.switchPracticeCharacter(target.dataset.char as 'penguin' | 'lion' | 'mecha');
  };

  private onInput = (e: Event): void => {
    const el = e.target as HTMLInputElement | null;
    if (!el || el.dataset.action !== 'sens-slider') return;
    const idx = Number(el.dataset.player ?? '0') as PlayerIndex;
    this.game.setMotionSensitivity(idx, Number(el.value));
  };

  private handleExportPoster(): void {
    if (!this.lastState) return;
    const dataUrl = downloadMatchPoster(this.lastState);
    (window as unknown as Record<string, unknown>).__LAST_POSTER_URL__ = dataUrl;
    const btn = this.root.querySelector('[data-action="export-poster"]') as HTMLButtonElement | null;
    if (btn) {
      btn.textContent = '已保存战绩图 ✓';
      btn.classList.add('saved');
    }
  }

  private computeStructKey(state: GameHUDState): string {
    const p0 = state.players[0];
    const p1 = state.players[1];
    const modelsKey = CHARACTER_ORDER.map((cid) => (state.modelsLoaded[cid] ? '1' : '0')).join('');
    if (state.screen === 'onboarding') {
      return `onboarding|${state.muted ? 1 : 0}|${state.onboardingCursor}`;
    }
    if (state.screen === 'home') {
      return `home|${state.muted ? 1 : 0}|${state.homeCursor}`;
    }
    if (state.screen === 'ready') {
      const ns0 = p0.input.nsGyro;
      const ns1 = p1.input.nsGyro;
      const fKey = (state.readyFocusRow ?? ['char', 'char']).join(',');
      return `ready|${state.playMode}|${state.ruleset}|${state.courtTheme ?? 'neon'}|${state.targetScore}|${state.aiDifficulty}|${state.muted ? 1 : 0}|${fKey}|${p0.motionSensitivity.toFixed(1)}|${p1.motionSensitivity.toFixed(1)}|${p0.charId}|${p0.controlMode}|${p0.ready ? 1 : 0}|${p0.input.motionCalibrated ? 1 : 0}|${p0.input.motionHintVisible ? 1 : 0}|${ns0?.connected ? 1 : 0}${ns0?.calibrated ? 1 : 0}|${p1.charId}|${p1.controlMode}|${p1.ready ? 1 : 0}|${p1.input.motionCalibrated ? 1 : 0}|${p1.input.motionHintVisible ? 1 : 0}|${ns1?.connected ? 1 : 0}${ns1?.calibrated ? 1 : 0}|${modelsKey}`;
    }
    if (state.screen === 'playing') {
      const t = state.tutorial;
      return `playing|${state.playMode}|${state.ruleset}|${state.courtTheme ?? 'neon'}|${state.targetScore}|${state.muted ? 1 : 0}|${state.paused ? 1 : 0}|${state.paused ? state.pauseCursor : -1}|${p0.charId}|${p0.controlMode}|${p0.chips.join(',')}|${(p0.synergies ?? []).join(',')}|${p1.charId}|${p1.controlMode}|${p1.chips.join(',')}|${(p1.synergies ?? []).join(',')}|${p1.isAi ? 1 : 0}|${t?.active ? 1 : 0}|${t?.freePractice ? 1 : 0}|${t?.maskOpen ? 1 : 0}|${t?.step ?? ''}|${t?.highlightHud ? 1 : 0}`;
    }
    if (state.screen === 'chip_select') {
      const rr = state.chipRerollsLeft ?? [0, 0];
      const cb = state.chipComebackTier ?? [0, 0];
      return `chip|${state.playMode}|${state.ruleset}|${state.chipChoices[0].join(',')}|${state.chipChoices[1].join(',')}|${state.chipPicked[0] ?? ''}|${state.chipPicked[1] ?? ''}|${rr[0]}|${rr[1]}|${cb[0]}|${cb[1]}|${p0.score}|${p1.score}|${p0.chips.length}|${p1.chips.length}`;
    }
    return `over|${state.ruleset}|${state.winnerIndex ?? -1}|${p0.score}|${p1.score}|${state.matchStats?.grade ?? ''}|${state.matchStats?.endlessScore ?? 0}|${state.matchOverCursor ?? 1}`;
  }

  public render(state: GameHUDState): void {
    this.lastState = state;
    const structKey = this.computeStructKey(state);
    if (structKey !== this.lastStructKey) {
      this.lastStructKey = structKey;
      if (state.screen === 'onboarding') this.buildOnboarding(state);
      else if (state.screen === 'home') this.buildHome(state);
      else if (state.screen === 'ready') this.buildReady(state);
      else if (state.screen === 'playing') this.buildPlaying(state);
      else if (state.screen === 'chip_select') this.buildChipSelect(state);
      else if (state.screen === 'match_over') this.buildMatchOver(state);
      return;
    }

    if (state.screen === 'onboarding') this.patchOnboarding(state);
    else if (state.screen === 'home') this.patchHome(state);
    else if (state.screen === 'ready') this.patchReady(state);
    else if (state.screen === 'playing') this.patchPlaying(state);
    else if (state.screen === 'chip_select') this.patchChipSelect(state);
  }

  private buildOnboarding(state: GameHUDState): void {
    const padLabel =
      state.connectedGamepads > 0
        ? `已连接 ${state.connectedGamepads} 个手柄`
        : '键鼠预览 · 插入手柄即用';
    this.root.innerHTML = `
      <div class="overlay onboarding-overlay">
        <div class="top-chip-row">
          <span class="badge-brand">${ICONS.brandMark}<span>MOJHON · 墨将</span></span>
          <span id="pad-badge" class="badge-pad ${state.connectedGamepads > 0 ? 'ok' : ''}"><i class="pad-dot"></i><span>${padLabel}</span></span>
          <button class="btn-icon" data-action="mute">${state.muted ? ICONS.volOff : ICONS.volOn}<span>${state.muted ? '已静音' : '音效'}</span></button>
        </div>
        <div class="onboarding-card">
          <div class="ob-eyebrow">首次游玩 · 1 分钟实战上手</div>
          <h1>欢迎来到超频网球</h1>
          <p class="ob-desc">对面陪练发球来袭时，屏幕会切出聚光蒙版，手把手带您在实战里练完 6 项核心操作。</p>
          <div class="ob-steps">
            <div><b>1</b><span>移动接球走位</span></div>
            <div><b>2</b><span>RS 2D 落点光标</span></div>
            <div><b>3</b><span>LT 青蓝切削生冰</span></div>
            <div><b>4</b><span>RT 满程踩底暴扣</span></div>
            <div><b>5</b><span>极窄窗口反制必杀</span></div>
            <div><b>6</b><span>第三人称超频必杀</span></div>
          </div>
          <div class="ob-actions">
            <button class="btn-primary ${state.onboardingCursor === 0 ? 'focused' : ''}" data-action="start-tutorial">
              <span class="btn-big">开始实战教学</span>
              <span class="btn-tip">推荐首次体验 · 手柄与键盘通用</span>
            </button>
            <button class="btn-secondary ${state.onboardingCursor === 1 ? 'focused' : ''}" data-action="skip-tutorial">
              <span class="btn-big">跳过，进首页</span>
              <span class="btn-tip">首页与暂停菜单随时可重播</span>
            </button>
          </div>
          <div class="ob-foot">方向键 / 摇杆选择 · ${kbd('A')} / ${kbd('Enter')} 确认 · ${kbd('B')} / ${kbd('Esc')} 跳过</div>
        </div>
      </div>
    `;
  }

  private patchOnboarding(state: GameHUDState): void {
    const badge = document.getElementById('pad-badge');
    if (badge) {
      const label =
        state.connectedGamepads > 0
          ? `已连接 ${state.connectedGamepads} 个手柄`
          : '键鼠预览 · 插入手柄即用';
      const span = badge.querySelector('span');
      if (span && span.textContent !== label) span.textContent = label;
      badge.className = `badge-pad ${state.connectedGamepads > 0 ? 'ok' : ''}`;
    }
  }

  private buildHome(state: GameHUDState): void {
    const padLabel =
      state.connectedGamepads > 0
        ? `已连接 ${state.connectedGamepads} 个手柄`
        : '键鼠预览 · 插入手柄即用';
    this.root.innerHTML = `
      <div class="overlay home-overlay">
        <div class="top-chip-row">
          <span class="badge-brand">${ICONS.brandMark}<span>MOJHON · 墨将</span></span>
          <span id="pad-badge" class="badge-pad ${state.connectedGamepads > 0 ? 'ok' : ''}"><i class="pad-dot"></i><span>${padLabel}</span></span>
          <button class="btn-icon" data-action="mute">${state.muted ? ICONS.volOff : ICONS.volOn}<span>${state.muted ? '已静音' : '音效'}</span></button>
        </div>
        <div class="home-rail">
          <div class="home-eyebrow">墨将手柄 · 3D 竞技网球</div>
          <h1 class="home-title">超频网球</h1>
          <p class="home-sub">五名个性角色 · 双轴落点 · 体感挥拍与海克斯乱斗</p>
          <div class="home-menu-list">
            <button class="home-menu-btn primary ${state.homeCursor === 0 ? 'focused' : ''}" data-action="mode-1p">
              <span class="hm-ico">${ICONS.swords}</span>
              <span class="hm-copy"><strong>单人挑战</strong><small>经典竞技 / 超频乱斗 · 3 档 AI</small></span>
              <span class="hm-arrow">${ICONS.chevron}</span>
            </button>
            <button class="home-menu-btn ${state.homeCursor === 1 ? 'focused' : ''}" data-action="mode-2p">
              <span class="hm-ico">${ICONS.users}</span>
              <span class="hm-copy"><strong>双人分屏</strong><small>16:9 横屏双视角同机对战</small></span>
              <span class="hm-arrow">${ICONS.chevron}</span>
            </button>
            <button class="home-menu-btn ${state.homeCursor === 2 ? 'focused' : ''}" data-action="mode-endless">
              <span class="hm-ico">${ICONS.infinity}</span>
              <span class="hm-copy"><strong>无尽生存</strong><small>3 条命 · 球速递增 · 晒图刷榜</small></span>
              <span class="hm-arrow">${ICONS.chevron}</span>
            </button>
            <button class="home-menu-btn ${state.homeCursor === 3 ? 'focused' : ''}" data-action="start-tutorial">
              <span class="hm-ico">${ICONS.book}</span>
              <span class="hm-copy"><strong>新手教学</strong><small>6 步实战蒙版与自由练习场</small></span>
              <span class="hm-arrow">${ICONS.chevron}</span>
            </button>
          </div>
          ${
            state.localRecords && (state.localRecords.bestMaxRally > 0 || state.localRecords.bestMaxSpeedKmh > 0 || state.localRecords.bestEndlessScore > 0)
              ? `<div class="home-record-strip">本机最佳 · 连拍 <b>${state.localRecords.bestMaxRally}</b> · 球速 <b>${state.localRecords.bestMaxSpeedKmh}</b> km/h${state.localRecords.bestEndlessScore > 0 ? ` · 无尽 <b>${state.localRecords.bestEndlessScore.toLocaleString()}</b>` : ''}</div>`
              : ''
          }
          <div class="key-strip">
            <span>${kbd('LS')}/${kbd('WASD')} 移动</span>
            <span>${kbd('RS')} 落点</span>
            <span>${kbd('LT')} 切削</span>
            <span>${kbd('RT')} 暴扣</span>
            <span>${kbd('A')} 奶蛙飞扑</span>
            <span>${kbd('LT+RT')} 必杀</span>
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
          : '键鼠预览 · 插入手柄即用';
      const span = badge.querySelector('span');
      if (span && span.textContent !== label) span.textContent = label;
      badge.classList.toggle('ok', state.connectedGamepads > 0);
    }
  }

  private renderReadyCard(p: PlayerRuntimeHUD, idx: PlayerIndex, state: GameHUDState): string {
    const spec = CHARACTERS[p.charId];
    const showCalib = p.controlMode === 'motion';
    const focus = state.readyFocusRow?.[idx] ?? 'char';
    const pctFlick = Math.round(p.input.flickSpeed * 100);
    return `
      <div class="ready-card ${p.ready ? 'is-ready' : ''}" style="--accent:${spec.accentHex}">
        <div class="rc-head">
          <span class="rc-tag">P${idx + 1} ${idx === 0 ? '左侧/下方' : '右侧/对面'} · <b>${spec.name}</b></span>
          <span id="rc-src-${idx}" class="rc-src">${p.input.source === 'gamepad' ? '手柄已接入' : '键盘兜底'}</span>
        </div>
        <div class="rc-char-row ${focus === 'char' ? 'pad-focus' : ''}">
          ${CHARACTER_ORDER.map((cid) => {
            const c = CHARACTERS[cid];
            return `<button class="char-pill ${p.charId === cid ? 'active' : ''}" style="--c-acc:${c.accentHex}" data-action="pick-char" data-player="${idx}" data-char="${cid}">
              <i class="char-bar"></i>
              <strong>${c.name}</strong>
              <small>${CHAR_SHORT_TAG[cid]}</small>
            </button>`;
          }).join('')}
        </div>
        <div class="rc-info">
          <p><strong>${spec.passiveName}：</strong>${spec.passiveShort}</p>
          <p><strong>${spec.ultName}：</strong>${spec.ultShort}</p>
        </div>
        <div class="rc-bottom-row">
          <div class="rc-mode-row ${focus === 'control' ? 'pad-focus' : ''}">
            <button class="mode-pill ${p.controlMode === 'stick' ? 'active' : ''}" data-action="ctrl-stick" data-player="${idx}">摇杆</button>
            <button class="mode-pill ${p.controlMode === 'motion' ? 'active' : ''}" data-action="ctrl-motion" data-player="${idx}">体感</button>
          </div>
          <button class="btn-ready ${p.ready ? 'ready-on' : ''} ${focus === 'ready' ? 'pad-focus' : ''}" data-action="ready-toggle" data-player="${idx}">
            ${p.ready ? '已准备（取消）' : `确认准备 ${kbd('A')}`}
          </button>
        </div>
        ${
          showCalib
            ? (() => {
                const ns = p.input.nsGyro;
                const nsConnected = !!ns?.connected;
                const nsSupported = ns ? ns.supported : this.game.isNsGyroSupported();
                const pctH = Math.round((p.input.motionHorizNorm ?? 0) * 100);
                const pctV = Math.round((p.input.motionVertNorm ?? 0) * 100);
                return `<div class="calib-box ${p.input.motionCalibrated || nsConnected ? 'ok' : ''} ${focus === 'calib' ? 'pad-focus' : ''}">
                  <div class="calib-top">
                    <span>${nsConnected ? `NS 原生陀螺仪已连接` : p.input.motionCalibrated ? '体感校准已通过' : '连接 NS 陀螺仪或轻甩激活'}</span>
                    ${!p.input.motionCalibrated && !nsConnected ? `<button class="btn-link" data-action="skip-calib" data-player="${idx}">跳过校准</button>` : ''}
                  </div>
                  <div class="ns-gyro-row">
                    ${
                      nsConnected
                        ? `<span id="ns-stat-${idx}" class="ns-stat ok">0x${(ns?.lastReportId ?? 0).toString(16)} · ${ns?.packetRateHz ?? 0}Hz${ns?.calibrating ? ' · 归零中' : ''}</span>
                           <button class="ns-btn" data-action="ns-recalib" data-player="${idx}">归零</button>
                           <button class="ns-btn" data-action="ns-disconnect" data-player="${idx}">断开</button>`
                        : nsSupported
                          ? `<button class="ns-btn primary" data-action="ns-connect" data-player="${idx}">连接 NS 原生陀螺仪</button>
                             <button class="ns-btn" data-action="ns-connect-any" data-player="${idx}">兼容搜索</button>`
                          : `<span class="ns-stat warn">浏览器不支持 WebHID（用桌面 Chrome/Edge 可启原生陀螺仪）</span>`
                    }
                  </div>
                  <div class="calib-axes">
                    <div class="calib-axis"><em>左右甩·切削</em><div class="calib-bar"><div id="calib-h-${idx}" class="calib-fill cyan" style="width:${pctH}%"></div></div></div>
                    <div class="calib-axis"><em>上下甩·扣杀</em><div class="calib-bar"><div id="calib-v-${idx}" class="calib-fill orange" style="width:${pctV}%"></div></div></div>
                  </div>
                  <div class="calib-rule">自动跑位 · 左右切削 · 上下扣杀 · 按住 RT/ZR 甩放必杀 · A 跳过/归零 · ←→ 调灵敏度(${p.motionSensitivity.toFixed(1)}×)</div>
                  <div class="calib-rule" style="color:#64748b">首次连接 NS 原生陀螺仪需点一次浏览器授权，配对后下次自动重连</div>
                  ${nsConnected ? `<div id="ns-diag-${idx}" class="calib-rule" style="color:#0369a1">X(侧翻) 0 · Y(上下) 0 · Z(左右) 0 · 垂加 0.00g [v7.1]</div>` : ''}
                  ${
                    !nsConnected && p.input.motionHintVisible
                      ? `<div class="calib-hint">未连 NS 原生陀螺仪时走全局映射 RS（或点上方按钮直连 NS 模式手柄；若无反应请先退出 Steam）</div>`
                      : ''
                  }
                </div>`;
              })()
            : ''
        }
      </div>
    `;
  }

  private buildReady(state: GameHUDState): void {
    const scoreOpts = state.ruleset === 'classic' ? [5, 7] : [15, 30];
    const is2p = state.playMode === '2p';
    const focus0 = state.readyFocusRow?.[0] ?? 'char';
    const p0Spec = CHARACTERS[state.players[0].charId];
    const p1Spec = CHARACTERS[state.players[1].charId];

    this.root.innerHTML = `
      <div class="overlay ready-overlay">
        ${is2p ? '<div class="split-divider"></div>' : ''}
        <div class="ready-topbar">
          <button class="btn-ghost" data-action="home">${ICONS.back}<span>返回 ${kbd('B')}</span></button>
          <div class="ready-topbar-center">
            <div class="switch-group ${focus0 === 'ruleset' ? 'pad-focus' : ''}">
              <button class="seg-btn ${state.ruleset === 'classic' ? 'active' : ''}" data-action="ruleset-classic">经典竞技</button>
              <button class="seg-btn ${state.ruleset === 'chaos' ? 'active' : ''}" data-action="ruleset-chaos">超频乱斗</button>
              ${!is2p ? `<button class="seg-btn ${state.ruleset === 'endless' ? 'active' : ''}" data-action="ruleset-endless">无尽生存</button>` : ''}
            </div>
            ${
              state.ruleset === 'endless'
                ? `<span class="ready-info-pill">3 条命 · 球速递增 · 每 10 拍抽海克斯</span>`
                : `<div class="switch-group ${focus0 === 'score' ? 'pad-focus' : ''}">
                    ${scoreOpts
                      .map(
                        (sc) => `<button class="seg-btn ${state.targetScore === sc ? 'active' : ''}" data-action="score-target" data-score="${sc}">${state.ruleset === 'chaos' ? `${sc} 局` : `${sc} 分制`}</button>`,
                      )
                      .join('')}
                  </div>`
            }
            ${
              !is2p && state.ruleset !== 'endless'
                ? `<div class="switch-group ${focus0 === 'ai' ? 'pad-focus' : ''}">
                    ${AI_ORDER.map(
                      (d) => `<button class="seg-btn ${state.aiDifficulty === d ? 'active' : ''}" data-action="ai-diff" data-diff="${d}">AI ${AI_CONFIGS[d].name}</button>`,
                    ).join('')}
                  </div>`
                : ''
            }
            <div class="switch-group ${focus0 === 'theme' ? 'pad-focus' : ''}">
              ${COURT_THEME_ORDER.map(
                (th) => `<button class="seg-btn ${(state.courtTheme ?? 'neon') === th ? 'active' : ''}" data-action="court-theme" data-theme="${th}">${COURT_THEME_META[th].shortName}</button>`,
              ).join('')}
            </div>
          </div>
          <div class="ready-topbar-right">
            <button class="btn-icon" data-action="start-tutorial">${ICONS.book}<span>教学</span></button>
            <button class="btn-icon" data-action="mute">${state.muted ? ICONS.volOff : ICONS.volOn}<span>${state.muted ? '已静音' : '音效'}</span></button>
          </div>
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
        <div class="ready-pad-bar">${kbd('↑↓')} 选行 · ${kbd('←→')} 切换 · ${kbd('X')} 模式 · ${kbd('Y')} 球场 · ${kbd('LB/RB')} 体感 · ${kbd('A')} 开打 · ${kbd('B')} 返回</div>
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
      const hEl = document.getElementById(`calib-h-${idx}`);
      if (hEl) hEl.style.width = `${Math.round((p.input.motionHorizNorm ?? 0) * 100)}%`;
      const vEl = document.getElementById(`calib-v-${idx}`);
      if (vEl) vEl.style.width = `${Math.round((p.input.motionVertNorm ?? 0) * 100)}%`;
      const nsStatEl = document.getElementById(`ns-stat-${idx}`);
      if (nsStatEl && p.input.nsGyro) {
        const ns = p.input.nsGyro;
        const txt = `0x${ns.lastReportId.toString(16)} · ${ns.packetRateHz}Hz${ns.calibrating ? ' · 归零中' : ns.zrHeld ? ' · RT蓄必杀' : ''}`;
        if (nsStatEl.textContent !== txt) nsStatEl.textContent = txt;
      }
      const nsDiagEl = document.getElementById(`ns-diag-${idx}`);
      if (nsDiagEl && p.input.nsGyro) {
        const ns = p.input.nsGyro;
        const dTxt = `X(侧翻) ${Math.round(ns.rollDps ?? 0)} · Y(上下) ${Math.round(ns.pitchDps ?? 0)} · Z(左右) ${Math.round(ns.yawDps ?? 0)} · 垂加 ${(ns.vertAccelG ?? 0).toFixed(2)}g [v7.1]`;
        if (nsDiagEl.textContent !== dTxt) nsDiagEl.textContent = dTxt;
      }
    }
  }

  private renderHudWidget(p: PlayerRuntimeHUD, idx: PlayerIndex, elevated = false): string {
    const accent = idx === 0 ? '#00d4ff' : '#f55b00';
    const stackedChips = summarizeChipStacks(p.chips);
    return `
      <div class="hw-hud ${idx === 0 ? 'left' : 'right'} ${elevated ? 'tut-elevated' : ''}" style="--accent:${accent}">
        <div class="hw-row">
          <div class="hw-meta">
            <span class="hw-name">P${idx + 1} ${CHARACTERS[p.charId].name}</span>
            <span id="hw-status-${idx}" class="hw-status-pill" style="display:none"></span>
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
                <span id="hw-fl-lbl-${idx}">${p.input.nsGyro?.connected ? 'NS' : '甩动'}</span>
                <div class="trig-bar"><div id="hw-fl-fill-${idx}" class="trig-fill motion" style="width:0%"></div></div>
                <input type="range" min="0.5" max="2.0" step="0.1" value="${p.motionSensitivity.toFixed(1)}" data-action="sens-slider" data-player="${idx}" />
                <em id="hw-sens-${idx}">${p.motionSensitivity.toFixed(1)}×</em>
              </div>`
            : ''
        }
        ${
          (p.synergies ?? []).length > 0
            ? `<div class="hud-synergy-row">${(p.synergies ?? [])
                .map((sid) => `<span class="hud-syn-pill" style="--syn:${SYNERGIES[sid].color}">${ICONS.bolt}${SYNERGIES[sid].name}</span>`)
                .join('')}</div>`
            : ''
        }
        ${
          stackedChips.length > 0
            ? `<div class="chip-tags">${stackedChips
                .map(({ id }) => `<span class="rarity-${CHIPS[id].rarity}">${CHIPS[id].name}</span>`)
                .join('')}</div>`
            : ''
        }
        <div id="hw-warn-${idx}" class="hud-warn" style="display:none">当前连接不支持网页震动（建议有线/2.4G XInput）</div>
      </div>
    `;
  }

  private renderPauseOverlay(state: GameHUDState): string {
    const items: Array<{ label: string; action: string }> = [
      { label: '继续对局', action: 'pause-resume' },
      { label: state.tutorial?.active ? '重开教学' : '重开本局', action: 'pause-restart' },
      { label: state.muted ? '开启音效（当前静音）' : '关闭音效（静音）', action: 'mute' },
      { label: '重玩新手教学', action: 'start-tutorial' },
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

  private renderTutorialOverlay(state: GameHUDState): string {
    const t = state.tutorial;
    if (!t || !t.active || !t.maskOpen || t.freePractice) return '';

    const alignClass = t.cardAlign === 'left' ? 'align-left' : t.cardAlign === 'center' ? 'align-center' : 'align-right';
    const meterHtml = t.showDepthMeter
      ? `<div class="tut-depth-box">
          <div class="tut-depth-head">
            <span>实时 RT 扳机深度</span>
            <b id="tut-depth-val">${Math.round(t.liveDepth * 100)}%</b>
          </div>
          <div class="tut-depth-track">
            <div class="tut-zone-smash-wide">80%+</div>
            <div id="tut-depth-fill" class="tut-depth-fill" style="width:${Math.round(t.liveDepth * 100)}%"></div>
          </div>
        </div>`
      : '';

    return `
      <div id="tut-mask" class="tutorial-mask" style="--spot-x:${t.spotX.toFixed(1)}%;--spot-y:${t.spotY.toFixed(1)}%;--spot-r:${t.spotRadius}px"></div>
      <div id="tut-spot-ring" class="tutorial-spot-ring" style="left:${t.spotX.toFixed(1)}%;top:${t.spotY.toFixed(1)}%;width:${t.spotRadius * 1.45}px;height:${t.spotRadius * 1.45}px"></div>
      <div class="tutorial-card ${alignClass}">
        <div class="tut-card-head">
          <span class="tut-step-badge">实战教学 ${t.stepIndex} / ${t.totalSteps}</span>
        </div>
        <h3>${t.title}</h3>
        <div class="tut-keys">
          <div class="tut-key-pill pad"><em>手柄</em><strong>${t.padHint}</strong></div>
          <div class="tut-key-pill kb"><em>键盘</em><strong>${t.kbHint}</strong></div>
        </div>
        <p>${t.detail}</p>
        ${meterHtml}
      </div>
    `;
  }

  private renderPracticeBar(state: GameHUDState): string {
    const t = state.tutorial;
    if (!t?.freePractice) return '';
    const p0 = state.players[0];
    return `
      <div class="practice-bar">
        <span class="prac-badge">自由练习场 · 不记分</span>
        <div class="prac-chars">
          ${CHARACTER_ORDER.map(
            (cid) =>
              `<button class="prac-char-btn ${p0.charId === cid ? 'active' : ''}" data-action="practice-char" data-char="${cid}">${CHARACTERS[cid].name}</button>`,
          ).join('')}
        </div>
        <div class="prac-actions">
          <button class="btn-tiny prac-go" data-action="tutorial-to-ready">去打单人赛</button>
          <button class="btn-tiny" data-action="start-tutorial">重播教学</button>
          <button class="btn-tiny" data-action="skip-tutorial">回首页</button>
        </div>
      </div>
      <div class="practice-hint">LB/RB 换角色 · X 去单人赛 · Y 重播教学 · Start 暂停 · LT/Q 切削 · RT/E 暴扣 · 满能 LT+RT 必杀</div>
    `;
  }

  private buildPlaying(state: GameHUDState): void {
    const isSplit = state.playMode === '2p';
    const tut = state.tutorial;
    const hudElevated = !!(tut?.active && tut.maskOpen && tut.highlightHud && !tut.freePractice);
    this.root.innerHTML = `
      <div class="play-hud">
        ${isSplit ? '<div class="split-divider"></div>' : ''}
        <div id="ult-fpv-overlay" class="ult-fpv-overlay" style="display:none">
          <div class="fpv-bar top"></div>
          <div class="fpv-speedlines"></div>
          <div id="fpv-badge" class="fpv-badge">
            <span id="fpv-tag">超频必杀特写</span>
            <strong id="fpv-name"></strong>
            <small>推动 RS / 鼠标精调 2D 落点</small>
          </div>
          <div class="fpv-bar bottom"></div>
        </div>
        <div id="debuff-vignette-0" class="debuff-vignette" style="display:none">
          <span id="debuff-msg-0"></span>
        </div>
        ${isSplit ? '<div id="debuff-vignette-1" class="debuff-vignette half-right" style="display:none"><span id="debuff-msg-1"></span></div>' : ''}
        <div id="chrono-vignette" class="chrono-vignette" style="display:none"><span>${ICONS.timer} 子弹时间救球，快挥拍</span></div>
        <div id="ult-alert" class="ult-alert" style="display:none">
          <div class="parry-alert-box">
            <span id="ult-alert-text">必杀来袭！等待金圈贴合精准出拍 (LT / RT)</span>
            <div class="parry-meter-track">
              <div class="parry-meter-sweet"></div>
              <div id="parry-meter-fill" class="parry-meter-fill" style="width:0%"></div>
            </div>
          </div>
        </div>
        <div class="score-topbar ${hudElevated ? 'tut-elevated-bar' : ''}">
          <div class="top-left-tools">
            <button class="btn-tiny" data-action="pause-toggle">暂停</button>
            <button class="btn-tiny" data-action="home">首页</button>
          </div>
          <div class="top-center-cluster">
            <div class="top-en-slot p1" id="top-en-wrap-0">
              <div class="top-en-head"><span>P1 能量</span><b id="top-en-txt-0">0%</b></div>
              <div class="top-en-track"><div id="top-en-bar-0" class="top-en-fill p1" style="width:0%"></div></div>
              <div id="top-ult-0" class="top-ult-pill" style="display:none">${ICONS.bolt}${state.players[0].controlMode === 'motion' ? '按住RT/ZR甩拍' : 'LT+RT 必杀'}</div>
            </div>
            <div class="score-pill ${state.ruleset === 'endless' ? 'is-endless' : ''}">
              <span id="sc-p1" class="sc p1">${state.ruleset === 'endless' ? ICONS.heart.repeat(Math.max(0, state.endlessLives ?? 3)) : state.players[0].score}</span>
              <span class="sc-mid">
                <b>${tut?.freePractice ? '练习场' : tut?.active ? '实战教学' : state.ruleset === 'endless' ? `无尽 · W${state.endlessWave ?? 1}` : state.ruleset === 'classic' ? `经典 · ${state.targetScore}分` : `乱斗 · ${state.targetScore}局`}</b>
                <small id="sc-rally">${tut?.freePractice ? '无限喂球' : tut?.active ? `步骤 ${tut.stepIndex}/${tut.totalSteps}` : state.ruleset === 'endless' ? `${state.endlessRallies ?? 0} 拍` : '待发球'}</small>
              </span>
              <span id="sc-p2" class="sc p2">${state.ruleset === 'endless' ? `${state.endlessScore ?? 0}` : state.players[1].score}</span>
            </div>
            <div class="top-en-slot p2" id="top-en-wrap-1">
              <div class="top-en-head"><span>${isSplit ? 'P2 能量' : 'AI 能量'}</span><b id="top-en-txt-1">0%</b></div>
              <div class="top-en-track"><div id="top-en-bar-1" class="top-en-fill p2" style="width:0%"></div></div>
              <div id="top-ult-1" class="top-ult-pill" style="display:none">${ICONS.bolt}${state.players[1].controlMode === 'motion' ? '按住RT/ZR甩拍' : '必杀就绪'}</div>
            </div>
          </div>
          <div class="top-right-tools">
            <span id="fps-badge" class="fps-badge">${state.fps} FPS</span>
            <button class="btn-tiny" data-action="mute">${state.muted ? '静音' : '音效'}</button>
          </div>
        </div>
        ${tut?.active && !tut.freePractice ? '<button class="btn-tiny tut-skip-btn" data-action="skip-tutorial">跳过教学 (Back)</button>' : ''}
        ${this.renderPracticeBar(state)}
        <div id="match-point-tag" class="match-point-tag" style="display:none">决胜赛点</div>
        <div id="court-event-pill" class="court-event-pill" style="display:none"></div>
        <div id="speed-meter" class="speed-meter" style="display:none"></div>
        <div id="bomb-timer" class="bomb-timer" style="display:none"></div>
        <div id="event-banner" class="event-banner" style="display:none"></div>
        <div id="hit-callout" class="hit-callout" style="display:none">
          <div id="callout-main" class="callout-main"></div>
          <div id="callout-sub" class="callout-sub"></div>
        </div>
        <div id="energy-pops" class="energy-pops"></div>
        <div id="first-tip" class="first-match-tip" style="display:none">
          RS/鼠标 2D 落点光标 · LT/Q 青蓝切削 · RT/E 橙红暴扣(≥80%) · 精确时机单按反制必杀 · 满能 LT+RT 必杀特写
        </div>
        ${this.renderHudWidget(state.players[0], 0, hudElevated)}
        ${isSplit || !state.players[1].isAi ? this.renderHudWidget(state.players[1], 1) : ''}
        ${this.renderTutorialOverlay(state)}
        ${state.paused ? this.renderPauseOverlay(state) : ''}
      </div>
    `;
    this.patchPlaying(state);
  }

  private patchPlaying(state: GameHUDState): void {
    const isSplit = state.playMode === '2p';
    const tierNames = ['普通球', '火焰球', '闪电球', '太阳陨石球'];

    const s1 = document.getElementById('sc-p1');
    if (s1) {
      if (state.ruleset === 'endless') {
        const lives = Math.max(0, state.endlessLives ?? 0);
        if (lives !== this.lastEndlessLives) {
          this.lastEndlessLives = lives;
          s1.innerHTML = lives > 0 ? ICONS.heart.repeat(lives) : '0';
        }
      } else {
        this.lastEndlessLives = -1;
        s1.textContent = String(state.players[0].score);
      }
    }
    const s2 = document.getElementById('sc-p2');
    if (s2) {
      s2.textContent = state.ruleset === 'endless' ? `${state.endlessScore ?? 0}` : String(state.players[1].score);
    }
    const midB = document.querySelector('.sc-mid b');
    if (midB && state.ruleset === 'endless' && !state.tutorial?.active) {
      midB.textContent = `无尽 · W${state.endlessWave ?? 1}`;
    }
    const rallyEl = document.getElementById('sc-rally');
    if (rallyEl && !state.tutorial?.active) {
      rallyEl.textContent =
        state.ruleset === 'endless'
          ? `${state.endlessRallies ?? 0} 拍`
          : state.rallyCount > 0
            ? `${state.rallyCount} 拍 · ${tierNames[state.ballTier]}`
            : '待发球';
    }
    const mpEl = document.getElementById('match-point-tag');
    if (mpEl) {
      mpEl.style.display = state.isMatchPoint ? 'inline-flex' : 'none';
    }
    const evPill = document.getElementById('court-event-pill');
    if (evPill) {
      const ev = state.courtEvent ?? 'none';
      if (ev !== 'none') {
        const spec = COURT_EVENTS[ev];
        const windTxt = ev === 'crosswind' ? (state.courtWindDir === -1 ? '（← 强风）' : '（强风 →）') : '';
        evPill.style.display = 'inline-flex';
        evPill.style.setProperty('--ev-color', spec.color);
        evPill.textContent = `${spec.name}${windTxt} · ${spec.desc}`;
      } else {
        evPill.style.display = 'none';
      }
    }
    const spdEl = document.getElementById('speed-meter');
    if (spdEl) {
      const seq = state.lastSpeedSeq ?? 0;
      const kmh = state.lastSpeedKmh ?? 0;
      if (kmh > 0 && seq !== this.lastSpeedSeq) {
        this.lastSpeedSeq = seq;
        spdEl.style.display = 'inline-flex';
        spdEl.textContent = `${kmh} km/h`;
        spdEl.classList.remove('hot', 'pop');
        void spdEl.offsetWidth;
        if (state.lastSpeedHot) spdEl.classList.add('hot');
        spdEl.classList.add('pop');
      }
    }
    const fpsEl = document.getElementById('fps-badge');
    if (fpsEl) fpsEl.textContent = `${state.fps} FPS`;

    // 第一视角必杀特写电影级遮幅与名牌
    const fpvEl = document.getElementById('ult-fpv-overlay');
    if (fpvEl) {
      const cin = state.ultCinematic;
      const showFpv = !!cin?.active && !(state.playMode === '1p' && cin.owner === 1);
      if (showFpv && cin) {
        const spec = CHARACTERS[cin.charId];
        fpvEl.style.display = 'block';
        fpvEl.style.setProperty('--fpv-accent', spec.accentHex);
        const halfCls = isSplit ? (cin.owner === 0 ? 'half-left' : 'half-right') : 'full';
        const phaseCls = `phase-${cin.phase}`;
        fpvEl.className = `ult-fpv-overlay ${halfCls} ${phaseCls}`;
        const alpha = cin.phase === 'recover' ? Math.max(0, 1 - cin.progress) : 1;
        fpvEl.style.opacity = alpha.toFixed(2);
        const nameEl = document.getElementById('fpv-name');
        if (nameEl) nameEl.textContent = spec.ultName;
        const tagEl = document.getElementById('fpv-tag');
        if (tagEl) {
          tagEl.textContent = cin.phase === 'release' ? '必杀释放' : `${spec.name} · 超频必杀特写`;
        }
      } else {
        fpvEl.style.display = 'none';
      }
    }

    // 精确时机反制必杀预警条
    const alertEl = document.getElementById('ult-alert');
    if (alertEl) {
      const defIdx = state.alertDefenderIndex;
      const showAlert = defIdx !== null && !(state.playMode === '1p' && defIdx === 1);
      if (showAlert && defIdx !== null) {
        const defPlayer = state.players[defIdx];
        const isDefMotion = defPlayer.controlMode === 'motion';
        const inPerfect = !!defPlayer.parryWindowActive;
        const progPct = Math.round(Math.max(0, Math.min(1, state.parryAlertProgress ?? defPlayer.parryProgress ?? 0)) * 100);
        alertEl.style.display = 'flex';
        alertEl.className = `ult-alert ${isSplit ? (defIdx === 0 ? 'half-left' : 'half-right') : 'full'} ${inPerfect ? 'is-perfect' : ''}`;
        const txtEl = document.getElementById('ult-alert-text');
        if (txtEl) {
          txtEl.textContent = inPerfect
            ? isDefMotion
              ? '极窄窗口命中，立刻甩拍反制'
              : '极窄窗口命中，立刻按 LT / RT 反制'
            : isDefMotion
              ? '必杀来袭，盯紧金圈贴合瞬间甩拍反制'
              : '必杀来袭，盯紧金圈贴合瞬间单按 LT / RT 反制';
        }
        const fillEl = document.getElementById('parry-meter-fill');
        if (fillEl) fillEl.style.width = `${progPct}%`;
      } else {
        alertEl.style.display = 'none';
      }
    }

    // 负面效果屏幕边缘视觉反馈（冰冻 / 灼烧 / 感电）
    const debuffPlayers: PlayerIndex[] = isSplit ? [0, 1] : [0];
    for (const idx of debuffPlayers) {
      const vig = document.getElementById(`debuff-vignette-${idx}`);
      const msg = document.getElementById(`debuff-msg-${idx}`);
      if (!vig) continue;
      const p = state.players[idx];
      const dt = p.debuffType ?? 'none';
      if (dt !== 'none' && (p.debuffTimer ?? 0) > 0) {
        vig.style.display = 'flex';
        const halfCls = isSplit ? (idx === 0 ? 'half-left' : 'half-right') : 'full';
        vig.className = `debuff-vignette ${halfCls} debuff-${dt}`;
        if (msg) {
          const sec = (p.debuffTimer ?? 0).toFixed(1);
          if (dt === 'frozen') msg.textContent = `❄ 遭到冰冻 ${sec}s · 狂晃左摇杆可提前震碎`;
          else if (dt === 'burn') msg.textContent = `🔥 烈焰灼烧 ${sec}s · 移速大幅降低`;
          else if (dt === 'slime') msg.textContent = `🟢 粘液糊脸 ${sec}s · 移速骤降`;
          else msg.textContent = `⚡ 高压感电 ${sec}s · 麻痹脱拍`;
        }
      } else {
        vig.style.display = 'none';
      }
    }

    const chronoEl = document.getElementById('chrono-vignette');
    if (chronoEl) {
      chronoEl.style.display = state.chronoActive ? 'flex' : 'none';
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

    const tipEl = document.getElementById('first-tip');
    if (tipEl) {
      if (state.showFirstMatchTip && state.firstMatchTipOpacity > 0.01) {
        const tipText =
          state.players[0].controlMode === 'motion'
            ? '体感自动吸附跑位 · 左右甩青蓝切削 · 上下甩橙红暴扣 · 精准时机甩拍反制必杀 · 满能按住 RT/ZR 甩放必杀'
            : 'RS/鼠标 2D 落点光标 · LT/Q 青蓝切削 · RT/E 橙红暴扣(≥80%) · 精确时机单按反制必杀 · 满能 LT+RT 必杀特写';
        if (tipEl.textContent !== tipText) tipEl.textContent = tipText;
        tipEl.style.display = 'block';
        tipEl.style.opacity = state.firstMatchTipOpacity.toFixed(2);
      } else {
        tipEl.style.display = 'none';
      }
    }

    const tut = state.tutorial;
    if (tut?.active && tut.maskOpen && !tut.freePractice) {
      const maskEl = document.getElementById('tut-mask');
      if (maskEl) {
        maskEl.style.setProperty('--spot-x', `${tut.spotX.toFixed(1)}%`);
        maskEl.style.setProperty('--spot-y', `${tut.spotY.toFixed(1)}%`);
        maskEl.style.setProperty('--spot-r', `${tut.spotRadius}px`);
      }
      const ringEl = document.getElementById('tut-spot-ring');
      if (ringEl) {
        ringEl.style.left = `${tut.spotX.toFixed(1)}%`;
        ringEl.style.top = `${tut.spotY.toFixed(1)}%`;
        ringEl.style.width = `${tut.spotRadius * 1.45}px`;
        ringEl.style.height = `${tut.spotRadius * 1.45}px`;
      }
      const dFill = document.getElementById('tut-depth-fill');
      const dVal = document.getElementById('tut-depth-val');
      const pct = Math.round(Math.max(0, Math.min(1, tut.liveDepth)) * 100);
      if (dFill) {
        dFill.style.width = `${pct}%`;
        dFill.style.background = pct >= 80 ? '#f55b00' : '#94a3b8';
      }
      if (dVal) {
        dVal.textContent = `${pct}%`;
      }
    }

    for (const idx of [0, 1] as PlayerIndex[]) {
      const p = state.players[idx];
      const pct = Math.round(Math.max(0, Math.min(100, p.energy)));
      const full = pct >= 100;
      const barEl = document.getElementById(`top-en-bar-${idx}`);
      const txtEl = document.getElementById(`top-en-txt-${idx}`);
      const wrapEl = document.getElementById(`top-en-wrap-${idx}`);
      const ultEl = document.getElementById(`top-ult-${idx}`);
      if (barEl) barEl.style.width = `${pct}%`;
      if (txtEl) txtEl.textContent = full ? '100% 满' : `${pct}%`;
      if (wrapEl) wrapEl.classList.toggle('is-full', full);
      if (ultEl) {
        const ultTxt =
          idx === 0 || isSplit
            ? p.controlMode === 'motion'
              ? '⚡ 必杀就绪！按住RT/ZR甩拍'
              : '⚡ 必杀就绪！LT+RT'
            : '⚡ 必杀就绪！';
        if (ultEl.textContent !== ultTxt) ultEl.textContent = ultTxt;
        ultEl.style.display = full ? 'block' : 'none';
      }
    }

    const popsWrap = document.getElementById('energy-pops');
    if (popsWrap) {
      popsWrap.innerHTML = state.energyPops
        .map((ep) => {
          const prog = 1 - Math.max(0, ep.remaining) / Math.max(0.01, ep.duration);
          const yOff = prog * 46;
          const alpha = Math.max(0, 1 - Math.pow(prog, 1.8));
          return `<div class="energy-pop" style="left:${ep.xPct.toFixed(1)}%;top:calc(${ep.yPct.toFixed(1)}% - ${yOff.toFixed(1)}px);opacity:${alpha.toFixed(2)};color:${ep.color}">${ep.label}</div>`;
        })
        .join('');
    }

    const nowMs = performance.now();
    for (const idx of [0, 1] as PlayerIndex[]) {
      const p = state.players[idx];
      const accent = idx === 0 ? '#00d4ff' : '#f55b00';

      const statusEl = document.getElementById(`hw-status-${idx}`);
      if (statusEl) {
        if (p.statusTag) {
          statusEl.style.display = 'inline-block';
          statusEl.textContent = p.statusTag;
          statusEl.className = `hw-status-pill st-${p.debuffType ?? 'none'}`;
        } else {
          statusEl.style.display = 'none';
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
        ltFill.className = `trig-fill ${p.input.lt >= 0.2 ? 'mid' : ''}`;
      }
      const ltTxt = document.getElementById(`hw-lt-txt-${idx}`);
      if (ltTxt) ltTxt.textContent = `${ltPct}%`;

      const rtPct = Math.round(p.input.rt * 100);
      const rtFill = document.getElementById(`hw-rt-fill-${idx}`);
      if (rtFill) {
        rtFill.style.width = `${rtPct}%`;
        rtFill.className = `trig-fill ${p.input.rt >= 0.8 ? 'hot' : p.input.rt >= 0.3 ? 'mid' : ''}`;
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
    const rerolls = state.chipRerollsLeft ?? [0, 0];
    const comebacks = state.chipComebackTier ?? [0, 0];
    const isTwo = state.playMode === '2p';
    const renderSide = (idx: PlayerIndex) => {
      const choices = state.chipChoices[idx];
      const picked = state.chipPicked[idx];
      const rrLeft = rerolls[idx];
      const cbTier = comebacks[idx];
      const focusLabel = isTwo ? `P${idx + 1} 选中` : '当前选中';
      const comebackHtml =
        cbTier === 2
          ? `<div class="chip-comeback-badge tier-2">绝境翻盘加成 · 必出棱彩 + 送 1 次换一批</div>`
          : cbTier === 1
            ? `<div class="chip-comeback-badge tier-1">逆风翻盘加成 · 保底至少 2 张金/彩</div>`
            : `<div class="chip-comeback-badge tier-0">常规卡池 · 选后本局不再重复出现</div>`;
      return `
        <div class="chip-panel chip-player-${idx} comeback-tier-${cbTier}" data-player-panel="${idx}">
          <div class="chip-head-row">
            <h3>P${idx + 1} ${CHARACTERS[state.players[idx].charId].name} · 选一张海克斯</h3>
            <button class="chip-reroll-btn" data-action="reroll-chip" data-player="${idx}" ${picked !== null || rrLeft <= 0 ? 'disabled' : ''}>${ICONS.refresh}<span>换一批 (${rrLeft})</span></button>
          </div>
          ${comebackHtml}
          <div class="chip-list ${picked !== null ? 'has-picked' : 'has-cursor'}">
            ${choices
              .map((cid, ci) => {
                const c = CHIPS[cid];
                const rm = CHIP_RARITY_META[c.rarity];
                const synHint = getCardSynergyHint(state.players[idx].chips, cid);
                const synHtml = synHint
                  ? `<span class="chip-syn-tag ${synHint.completes ? 'completes' : ''}" style="--syn:${synHint.color}">${synHint.completes ? `凑齐羁绊：${synHint.name}` : `羁绊：${synHint.name}`}</span>`
                  : '';
                const isSelected = picked === cid;
                const isCursor = state.chipCursor[idx] === ci && picked === null;
                const pillText = isSelected ? '✓ 已锁定' : isCursor ? `▼ ${focusLabel}` : '';
                const ctaText = isSelected
                  ? '✓ 已装备此海克斯'
                  : isCursor
                    ? '按 A / 点击 确认选择'
                    : picked !== null
                      ? '未选择'
                      : '← / → 切换至此卡';
                return `<button class="chip-card rarity-${c.rarity} ${isSelected ? 'selected' : ''} ${isCursor ? 'cursor' : ''}" style="--chip:${c.color}" data-action="pick-chip" data-player="${idx}" data-index="${ci}" data-chip="${cid}" aria-pressed="${isCursor || isSelected}">
                  <span class="chip-cursor-pill">${pillText}</span>
                  <span class="chip-rarity-badge ${c.rarity}">${rm.label}</span>
                  <strong>${c.name}</strong>
                  <p>${c.desc}</p>
                  ${synHtml}
                  <span class="chip-card-cta">${ctaText}</span>
                </button>`;
              })
              .join('')}
          </div>
          <div class="chip-status">${picked ? `已选：【${CHIP_RARITY_META[CHIPS[picked].rarity].label}】${CHIPS[picked].name}` : '←→ / 鼠标移入切卡 · A / 点击确认 · X / Y / R 换一批（已选海克斯本局不再重复）'}</div>
        </div>
      `;
    };

    this.root.innerHTML = `
      <div class="overlay chip-overlay">
        <div id="chip-timer" class="chip-timer">海克斯三选一（${state.players[0].score} : ${state.players[1].score}）· ${Math.ceil(state.chipSelectTimer)}s</div>
        <div class="chip-grid ${isTwo ? 'two-col' : 'one-col'}">
          ${renderSide(0)}
          ${isTwo ? renderSide(1) : ''}
        </div>
      </div>
    `;
  }

  private patchChipSelect(state: GameHUDState): void {
    const timerEl = document.getElementById('chip-timer');
    if (timerEl) timerEl.textContent = `海克斯三选一（${state.players[0].score} : ${state.players[1].score}）· ${Math.ceil(state.chipSelectTimer)}s`;
    const isTwo = state.playMode === '2p';
    const panels = this.root.querySelectorAll('.chip-panel[data-player-panel]');
    panels.forEach((panel) => {
      const idx = Number((panel as HTMLElement).dataset.playerPanel ?? '0') as PlayerIndex;
      const picked = state.chipPicked[idx];
      const listEl = panel.querySelector('.chip-list');
      if (listEl) {
        listEl.classList.toggle('has-picked', picked !== null);
        listEl.classList.toggle('has-cursor', picked === null);
      }
      const focusLabel = isTwo ? `P${idx + 1} 选中` : '当前选中';
      const cards = panel.querySelectorAll('.chip-card[data-action="pick-chip"]');
      cards.forEach((node) => {
        const card = node as HTMLElement;
        const ci = Number(card.dataset.index ?? '-1');
        const cid = card.dataset.chip as ChipId;
        const isSelected = picked === cid;
        const isCursor = state.chipCursor[idx] === ci && picked === null;
        card.classList.toggle('selected', isSelected);
        card.classList.toggle('cursor', isCursor);
        card.setAttribute('aria-pressed', String(isCursor || isSelected));
        const pill = card.querySelector('.chip-cursor-pill');
        if (pill) pill.textContent = isSelected ? '✓ 已锁定' : isCursor ? `▼ ${focusLabel}` : '';
        const cta = card.querySelector('.chip-card-cta');
        if (cta) {
          cta.textContent = isSelected
            ? '✓ 已装备此海克斯'
            : isCursor
              ? '按 A / 点击 确认选择'
              : picked !== null
                ? '未选择'
                : '← / → 切换至此卡';
        }
      });
    });
  }

  private buildMatchOver(state: GameHUDState): void {
    const wIdx = state.winnerIndex ?? 0;
    const isEndless = state.ruleset === 'endless';
    const p0 = state.players[0];
    const p1 = state.players[1];
    const p0Char = CHARACTERS[p0.charId];
    const wChar = CHARACTERS[state.players[wIdx].charId];
    const stats = state.matchStats;
    const themeMeta = COURT_THEME_META[state.courtTheme ?? 'neon'];
    const grade = stats?.grade ?? 'A';
    const gradeTitle = stats?.gradeTitle ?? '节奏选手';
    const syns = stats?.synergies[0] ?? p0.synergies ?? [];
    const modeTag = isEndless
      ? `无尽生存 · W${stats?.endlessWave ?? state.endlessWave ?? 1}`
      : state.ruleset === 'chaos'
        ? `超频乱斗 · ${state.targetScore}局`
        : `经典竞技 · ${state.targetScore}分制`;
    const subTag = isEndless
      ? '单人挑战'
      : state.playMode === '2p'
        ? '双人分屏'
        : `AI ${AI_CONFIGS[state.aiDifficulty].name}`;
    const ctrlTag = p0.controlMode === 'motion' ? 'NS 体感' : '双摇杆';

    const buildChipsHtml =
      syns.length > 0 || p0.chips.length > 0
        ? `<div class="end-build-row">
            ${syns
              .map((sid) => `<span class="end-syn-pill" style="--syn:${SYNERGIES[sid].color}">${ICONS.bolt}${SYNERGIES[sid].name}</span>`)
              .join('')}
            ${p0.chips
              .slice(0, 8)
              .map((cid) => `<span class="end-chip-pill rarity-${CHIPS[cid].rarity}">${CHIPS[cid].name}</span>`)
              .join('')}
            ${p0.chips.length > 8 ? `<span class="end-chip-more">+${p0.chips.length - 8}</span>` : ''}
          </div>`
        : '';

    this.root.innerHTML = `
      <div class="overlay end-overlay">
        <div class="end-card end-stats-card">
          <div class="end-top-row">
            <div class="end-head-left">
              <div class="end-badge-row">
                <span class="end-badge" style="color:${isEndless ? '#f59e0b' : wChar.accentHex}">
                  ${isEndless ? '无尽挑战结束' : `P${wIdx + 1} ${wChar.name} 获胜`}
                </span>
                ${stats?.isNewRecord ? '<span class="end-new-rec">新纪录!</span>' : ''}
              </div>
              <div class="end-meta-row">
                <span>${modeTag}</span>
                <span>${subTag}</span>
                <span>${ctrlTag}</span>
                <span>${themeMeta.shortName}</span>
              </div>
              <div class="end-score ${isEndless ? 'endless' : ''}">
                ${isEndless ? `${(stats?.endlessScore ?? state.endlessScore ?? 0).toLocaleString()} 分` : `${p0.score} : ${p1.score}`}
              </div>
              <div class="end-sub-player">P1 ${p0Char.name} · 本机最佳：${stats?.bestMaxRally ?? 0}拍 / ${stats?.bestMaxSpeedKmh ?? 0}km/h</div>
            </div>
            <div class="grade-stamp grade-${grade.replace('+', 'p')}">
              <strong>${grade}</strong>
              <span>${gradeTitle}</span>
            </div>
          </div>
          <div class="end-stats-grid">
            <div class="end-stat-box">
              <em>${isEndless ? '坚持拍数' : '最长连拍'}</em>
              <b>${isEndless ? (stats?.endlessRallies ?? state.endlessRallies ?? 0) : (stats?.maxRally ?? 0)}<small> 拍</small></b>
            </div>
            <div class="end-stat-box">
              <em>最高球速</em>
              <b>${stats?.maxSpeedKmh ?? 0}<small> km/h</small></b>
            </div>
            <div class="end-stat-box">
              <em>极限弹反</em>
              <b>${stats?.parryCount[0] ?? 0}<small> 次</small></b>
            </div>
            <div class="end-stat-box">
              <em>${isEndless ? '到达波次' : '暴扣 / 必杀'}</em>
              <b>${isEndless ? `W${stats?.endlessWave ?? state.endlessWave ?? 1}` : `${stats?.smashCount[0] ?? 0} / ${stats?.ultHits[0] ?? 0}`}</b>
            </div>
          </div>
          ${buildChipsHtml}
          <div class="end-actions">
            <button class="btn-poster ${(state.matchOverCursor ?? 1) === 0 ? 'focused' : ''}" data-action="export-poster">${ICONS.download}<span>保存战绩图 ${kbd('X')}</span></button>
            <button class="btn-primary ${(state.matchOverCursor ?? 1) === 1 ? 'focused' : ''}" data-action="rematch"><span>再来一局 ${kbd('A')}</span></button>
            <button class="btn-secondary ${(state.matchOverCursor ?? 1) === 2 ? 'focused' : ''}" data-action="back-ready"><span>返回选人 ${kbd('B')}</span></button>
          </div>
          <div class="end-pad-hint">${kbd('←→')} 切换 · ${kbd('A')} 确认 · ${kbd('X/Y')} 存图 · ${kbd('B')} 返回选人 · ${kbd('Back')} 静音</div>
        </div>
      </div>
    `;
  }
}
