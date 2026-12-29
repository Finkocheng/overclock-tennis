import {
  AI_CONFIGS,
  CHARACTERS,
  CHIP_RARITY_META,
  CHIPS,
  COURT_THEME_META,
  GameHUDState,
  SYNERGIES,
} from './types';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function formatNow(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function renderMatchPosterDataUrl(state: GameHUDState): string {
  const w = 960;
  const h = 540;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const font = '"Microsoft YaHei", "PingFang SC", system-ui, sans-serif';

  // 深海军蓝赛事海报底图 + 橙青斜光氛围
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#071324');
  bg.addColorStop(0.55, '#0f2544');
  bg.addColorStop(1, '#1e1633');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const glowL = ctx.createRadialGradient(140, 120, 10, 140, 120, 320);
  glowL.addColorStop(0, 'rgba(0, 212, 255, 0.24)');
  glowL.addColorStop(1, 'rgba(0, 212, 255, 0)');
  ctx.fillStyle = glowL;
  ctx.fillRect(0, 0, w, h);

  const glowR = ctx.createRadialGradient(840, 420, 20, 840, 420, 360);
  glowR.addColorStop(0, 'rgba(245, 91, 0, 0.28)');
  glowR.addColorStop(1, 'rgba(245, 91, 0, 0)');
  ctx.fillStyle = glowR;
  ctx.fillRect(0, 0, w, h);

  // 细描边外框
  ctx.strokeStyle = 'rgba(245, 91, 0, 0.55)';
  ctx.lineWidth = 3;
  roundRect(ctx, 18, 18, w - 36, h - 36, 20);
  ctx.stroke();

  const stats = state.matchStats;
  const p0 = state.players[0];
  const p1 = state.players[1];
  const isEndless = state.ruleset === 'endless';
  const charSpec = CHARACTERS[p0.charId];
  const themeMeta = COURT_THEME_META[state.courtTheme ?? 'neon'];

  // 顶部品牌栏
  roundRect(ctx, 42, 38, 152, 34, 17);
  ctx.fillStyle = '#f55b00';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold 16px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MOJHON · 墨将', 118, 55);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#e2e8f0';
  ctx.font = `bold 20px ${font}`;
  ctx.fillText('超频网球挑战赛 · 官方战绩单', 210, 55);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.font = `600 14px ${font}`;
  ctx.fillText(formatNow(), w - 46, 55);

  // 分隔线
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(42, 88);
  ctx.lineTo(w - 42, 88);
  ctx.stroke();

  // 左侧主角与比分
  const tags: string[] = [];
  if (isEndless) {
    tags.push(`无尽生存 · W${stats?.endlessWave ?? state.endlessWave ?? 1}`);
  } else if (state.ruleset === 'chaos') {
    tags.push(`超频乱斗 · ${state.targetScore}局`);
  } else {
    tags.push(`经典竞技 · ${state.targetScore}分制`);
  }
  if (!isEndless && state.playMode === '1p') {
    tags.push(`AI ${AI_CONFIGS[state.aiDifficulty].name}`);
  } else if (state.playMode === '2p') {
    tags.push('双人分屏');
  }
  tags.push(p0.controlMode === 'motion' ? 'NS 体感模式' : '双摇杆模式');
  tags.push(themeMeta.name);

  let tagX = 42;
  ctx.font = `bold 13px ${font}`;
  for (const t of tags) {
    const tw = ctx.measureText(t).width + 22;
    roundRect(ctx, tagX, 108, tw, 26, 13);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    ctx.textAlign = 'center';
    ctx.fillText(t, tagX + tw / 2, 121);
    tagX += tw + 8;
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = charSpec.accentHex;
  ctx.font = `bold 24px ${font}`;
  ctx.fillText(`P1 ${charSpec.name}`, 42, 168);

  if (stats?.isNewRecord) {
    const nw = 92;
    roundRect(ctx, 240, 152, nw, 28, 14);
    ctx.fillStyle = '#facc15';
    ctx.fill();
    ctx.fillStyle = '#422006';
    ctx.font = `bold 14px ${font}`;
    ctx.textAlign = 'center';
    ctx.fillText('新纪录!', 240 + nw / 2, 166);
  }

  ctx.textAlign = 'left';
  if (isEndless) {
    const es = stats?.endlessScore ?? state.endlessScore ?? 0;
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold 64px ${font}`;
    ctx.fillText(`${es.toLocaleString()}`, 42, 226);
    ctx.fillStyle = '#fbbf24';
    ctx.font = `bold 22px ${font}`;
    ctx.fillText('生存积分', 42, 268);
  } else {
    const wLabel = state.winnerIndex === 0 ? '胜利 VICTORY' : '惜败 DEFEAT';
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold 72px ${font}`;
    ctx.fillText(`${p0.score} : ${p1.score}`, 42, 226);
    ctx.fillStyle = state.winnerIndex === 0 ? '#4ade80' : '#fb923c';
    ctx.font = `bold 20px ${font}`;
    ctx.fillText(wLabel, 42, 270);
  }

  // 右侧评级印章
  const grade = stats?.grade ?? 'A';
  const gradeTitle = stats?.gradeTitle ?? '节奏选手';
  const gradeColor =
    grade === 'S+' ? '#facc15' : grade === 'S' ? '#f97316' : grade === 'A' ? '#38bdf8' : '#94a3b8';

  const gx = w - 165;
  const gy = 192;
  ctx.save();
  ctx.beginPath();
  ctx.arc(gx, gy, 76, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = gradeColor;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(gx, gy, 62, 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = gradeColor;
  ctx.font = `bold 58px ${font}`;
  ctx.fillText(grade, gx, gy - 8);

  ctx.fillStyle = '#f8fafc';
  ctx.font = `bold 15px ${font}`;
  ctx.fillText(gradeTitle, gx, gy + 36);
  ctx.restore();

  // 中部 4 项核心数据卡
  const cardItems = isEndless
    ? [
        { label: '坚持拍数', val: `${stats?.endlessRallies ?? state.endlessRallies ?? 0}`, unit: '拍', col: '#38bdf8' },
        { label: '最高球速', val: `${stats?.maxSpeedKmh ?? 0}`, unit: 'km/h', col: '#fb923c' },
        { label: '极限弹反', val: `${stats?.parryCount[0] ?? 0}`, unit: '次', col: '#facc15' },
        { label: '到达波次', val: `W${stats?.endlessWave ?? state.endlessWave ?? 1}`, unit: '', col: '#c084fc' },
      ]
    : [
        { label: '最长连拍', val: `${stats?.maxRally ?? 0}`, unit: '拍', col: '#38bdf8' },
        { label: '最高球速', val: `${stats?.maxSpeedKmh ?? 0}`, unit: 'km/h', col: '#fb923c' },
        { label: '极限弹反', val: `${stats?.parryCount[0] ?? 0}`, unit: '次', col: '#facc15' },
        {
          label: '暴扣 / 大招',
          val: `${stats?.smashCount[0] ?? 0} / ${stats?.ultHits[0] ?? 0}`,
          unit: '',
          col: '#c084fc',
        },
      ];

  const cardW = 207;
  const cardGap = 16;
  const cardY = 296;
  cardItems.forEach((item, i) => {
    const cx = 42 + i * (cardW + cardGap);
    roundRect(ctx, cx, cardY, cardW, 92, 14);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = `600 14px ${font}`;
    ctx.fillText(item.label, cx + 18, cardY + 28);

    ctx.fillStyle = item.col;
    ctx.font = `bold 34px ${font}`;
    ctx.fillText(item.val, cx + 18, cardY + 66);
    if (item.unit) {
      const vw = ctx.measureText(item.val).width;
      ctx.fillStyle = '#cbd5e1';
      ctx.font = `600 14px ${font}`;
      ctx.fillText(item.unit, cx + 22 + vw, cardY + 71);
    }
  });

  // 底部海克斯与羁绊构筑条
  roundRect(ctx, 42, 404, w - 84, 68, 14);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.66)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#cbd5e1';
  ctx.font = `bold 13px ${font}`;
  ctx.fillText('本局海克斯 & 羁绊', 58, 424);

  const syns = stats?.synergies[0] ?? p0.synergies ?? [];
  const chips = p0.chips;
  let bx = 58;
  const by = 439;
  if (syns.length === 0 && chips.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = `600 13px ${font}`;
    ctx.fillText('经典竞技模式（未携带海克斯强化）', bx, by + 11);
  } else {
    ctx.font = `bold 12px ${font}`;
    for (const sid of syns) {
      const syn = SYNERGIES[sid];
      const label = `✦ ${syn.name}`;
      const pw = ctx.measureText(label).width + 18;
      if (bx + pw > w - 60) break;
      roundRect(ctx, bx, by, pw, 22, 11);
      ctx.fillStyle = syn.color;
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(label, bx + pw / 2, by + 11);
      bx += pw + 8;
    }
    const maxChips = 9;
    for (let i = 0; i < Math.min(chips.length, maxChips); i++) {
      const spec = CHIPS[chips[i]];
      const rm = CHIP_RARITY_META[spec.rarity];
      const label = `${spec.name}`;
      const pw = ctx.measureText(label).width + 16;
      if (bx + pw > w - 108) {
        const rest = chips.length - i;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(`+${rest}`, bx + 2, by + 11);
        break;
      }
      roundRect(ctx, bx, by, pw, 22, 11);
      ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
      ctx.fill();
      ctx.strokeStyle = rm.color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.fillText(label, bx + pw / 2, by + 11);
      bx += pw + 6;
    }
  }

  // 页脚
  ctx.textAlign = 'center';
  ctx.fillStyle = '#94a3b8';
  ctx.font = `600 13px ${font}`;
  ctx.fillText('免费在线试玩：finkocheng.github.io/overclock-tennis  ·  插上墨将手柄即刻开打', w / 2, h - 38);

  return canvas.toDataURL('image/png');
}

export function downloadMatchPoster(state: GameHUDState): string {
  const url = renderMatchPosterDataUrl(state);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = '超频网球_战绩单.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch {
    // 忽略下载拦截异常
  }
  return url;
}
