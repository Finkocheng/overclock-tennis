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

  // v7.1 深石板海蓝转播战报底色（零紫晕、零廉价大光球）
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#090f1c');
  bg.addColorStop(1, '#0f1829');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // 极克制的竞技球场斜向参考细线
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w * 0.56, 0);
  ctx.lineTo(w * 0.44, h);
  ctx.moveTo(w * 0.72, 0);
  ctx.lineTo(w * 0.60, h);
  ctx.stroke();
  ctx.restore();

  // 顶部双色细竞技饰条（P1 冰蓝 / 墨将橙）
  ctx.fillStyle = '#0ea5e9';
  ctx.fillRect(0, 0, w * 0.5, 4);
  ctx.fillStyle = '#f55b00';
  ctx.fillRect(w * 0.5, 0, w * 0.5, 4);

  // 静默细线外框
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, 20, 20, w - 40, h - 40, 14);
  ctx.stroke();

  const stats = state.matchStats;
  const p0 = state.players[0];
  const p1 = state.players[1];
  const isEndless = state.ruleset === 'endless';
  const charSpec = CHARACTERS[p0.charId];
  const themeMeta = COURT_THEME_META[state.courtTheme ?? 'neon'];

  // 左上墨将橙几何品牌徽标
  roundRect(ctx, 42, 38, 152, 32, 7);
  ctx.fillStyle = '#18253c';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.save();
  ctx.translate(58, 54);
  ctx.strokeStyle = '#f55b00';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -7);
  ctx.lineTo(7, 0);
  ctx.lineTo(0, 7);
  ctx.lineTo(-7, 0);
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = '#f55b00';
  ctx.beginPath();
  ctx.moveTo(0, -3);
  ctx.lineTo(3, 0);
  ctx.lineTo(0, 3);
  ctx.lineTo(-3, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f8fafc';
  ctx.font = `600 13px ${font}`;
  ctx.fillText('MOJHON · 墨将', 74, 54);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = `600 19px ${font}`;
  ctx.fillText('超频网球 · 赛后官方战报', 210, 54);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.font = `500 13px ui-monospace, "Cascadia Mono", ${font}`;
  ctx.fillText(formatNow(), w - 44, 54);

  // 分隔细线
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(42, 86);
  ctx.lineTo(w - 42, 86);
  ctx.stroke();

  // 模式标签条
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
  tags.push(p0.controlMode === 'motion' ? 'NS 体感' : '双摇杆');
  tags.push(themeMeta.shortName);

  let tagX = 42;
  ctx.font = `500 12px ${font}`;
  for (const t of tags) {
    const tw = ctx.measureText(t).width + 20;
    roundRect(ctx, tagX, 104, tw, 24, 6);
    ctx.fillStyle = '#18253c';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'center';
    ctx.fillText(t, tagX + tw / 2, 116);
    tagX += tw + 8;
  }

  // 左侧主角名与新纪录标签
  ctx.textAlign = 'left';
  ctx.fillStyle = charSpec.accentHex;
  ctx.fillRect(42, 150, 4, 22);
  ctx.fillStyle = '#f8fafc';
  ctx.font = `600 22px ${font}`;
  ctx.fillText(`P1 ${charSpec.name}`, 56, 162);

  if (stats?.isNewRecord) {
    const nw = 74;
    const rx = 56 + ctx.measureText(`P1 ${charSpec.name}`).width + 14;
    roundRect(ctx, rx, 149, nw, 24, 5);
    ctx.fillStyle = 'rgba(250, 204, 21, 0.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.font = `600 12px ${font}`;
    ctx.textAlign = 'center';
    ctx.fillText('新纪录', rx + nw / 2, 161);
  }

  // 比分或积分大数字
  ctx.textAlign = 'left';
  if (isEndless) {
    const es = stats?.endlessScore ?? state.endlessScore ?? 0;
    ctx.fillStyle = '#fbbf24';
    ctx.font = `600 66px ui-monospace, "Cascadia Mono", ${font}`;
    ctx.fillText(`${es.toLocaleString()}`, 42, 222);
    ctx.fillStyle = '#94a3b8';
    ctx.font = `500 15px ${font}`;
    ctx.fillText('无尽生存总积分', 42, 268);
  } else {
    ctx.fillStyle = '#f8fafc';
    ctx.font = `600 72px ui-monospace, "Cascadia Mono", ${font}`;
    ctx.fillText(`${p0.score} : ${p1.score}`, 42, 222);
    ctx.fillStyle = state.winnerIndex === 0 ? '#4ade80' : '#fb923c';
    ctx.font = `600 16px ${font}`;
    ctx.fillText(state.winnerIndex === 0 ? '对局胜利' : '对局惜败', 42, 268);
  }

  // 右侧双环金属评级印章
  const grade = stats?.grade ?? 'A';
  const gradeTitle = stats?.gradeTitle ?? '节奏选手';
  const gradeColor =
    grade === 'S+' ? '#eab308' : grade === 'S' ? '#f55b00' : grade === 'A' ? '#0ea5e9' : '#94a3b8';

  const gx = w - 150;
  const gy = 188;
  ctx.save();
  ctx.beginPath();
  ctx.arc(gx, gy, 72, 0, Math.PI * 2);
  ctx.fillStyle = '#0b1220';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = gradeColor;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(gx, gy, 60, 0, Math.PI * 2);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = gradeColor;
  ctx.font = `600 50px ui-monospace, "Cascadia Mono", ${font}`;
  ctx.fillText(grade, gx, gy - 8);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = `500 14px ${font}`;
  ctx.fillText(gradeTitle, gx, gy + 32);
  ctx.restore();

  // 中部 4 格等宽统计卡
  const cardItems = isEndless
    ? [
        { label: '坚持拍数', val: `${stats?.endlessRallies ?? state.endlessRallies ?? 0}`, unit: '拍', acc: '#0ea5e9' },
        { label: '最高球速', val: `${stats?.maxSpeedKmh ?? 0}`, unit: 'km/h', acc: '#f55b00' },
        { label: '极限弹反', val: `${stats?.parryCount[0] ?? 0}`, unit: '次', acc: '#eab308' },
        { label: '到达波次', val: `W${stats?.endlessWave ?? state.endlessWave ?? 1}`, unit: '', acc: '#a855f7' },
      ]
    : [
        { label: '最长连拍', val: `${stats?.maxRally ?? 0}`, unit: '拍', acc: '#0ea5e9' },
        { label: '最高球速', val: `${stats?.maxSpeedKmh ?? 0}`, unit: 'km/h', acc: '#f55b00' },
        { label: '极限弹反', val: `${stats?.parryCount[0] ?? 0}`, unit: '次', acc: '#eab308' },
        { label: '暴扣 / 必杀', val: `${stats?.smashCount[0] ?? 0} / ${stats?.ultHits[0] ?? 0}`, unit: '', acc: '#a855f7' },
      ];

  const cardW = 207;
  const cardGap = 16;
  const cardY = 296;
  cardItems.forEach((item, i) => {
    const cx = 42 + i * (cardW + cardGap);
    roundRect(ctx, cx, cardY, cardW, 92, 10);
    ctx.fillStyle = '#18253c';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 左侧 3px 细指示条
    ctx.fillStyle = item.acc;
    ctx.fillRect(cx, cardY + 14, 3, 64);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = `500 13px ${font}`;
    ctx.fillText(item.label, cx + 18, cardY + 28);

    ctx.fillStyle = '#f8fafc';
    ctx.font = `600 32px ui-monospace, "Cascadia Mono", ${font}`;
    ctx.fillText(item.val, cx + 18, cardY + 64);
    if (item.unit) {
      const vw = ctx.measureText(item.val).width;
      ctx.fillStyle = '#94a3b8';
      ctx.font = `500 13px ${font}`;
      ctx.fillText(item.unit, cx + 24 + vw, cardY + 68);
    }
  });

  // 底部海克斯与羁绊栏
  roundRect(ctx, 42, 404, w - 84, 68, 10);
  ctx.fillStyle = 'rgba(24, 37, 60, 0.62)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#94a3b8';
  ctx.font = `500 12px ${font}`;
  ctx.fillText('本局海克斯与羁绊', 58, 422);

  const syns = stats?.synergies[0] ?? p0.synergies ?? [];
  const chips = p0.chips;
  let bx = 58;
  const by = 438;
  if (syns.length === 0 && chips.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = `500 12.5px ${font}`;
    ctx.fillText('经典竞技模式（未携带海克斯强化）', bx, by + 11);
  } else {
    ctx.font = `600 11.5px ${font}`;
    for (const sid of syns) {
      const syn = SYNERGIES[sid];
      const label = syn.name;
      const pw = ctx.measureText(label).width + 18;
      if (bx + pw > w - 60) break;
      roundRect(ctx, bx, by, pw, 22, 6);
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
      const label = spec.name;
      const pw = ctx.measureText(label).width + 16;
      if (bx + pw > w - 108) {
        const rest = chips.length - i;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(`+${rest}`, bx + 2, by + 11);
        break;
      }
      roundRect(ctx, bx, by, pw, 22, 6);
      ctx.fillStyle = '#0f1829';
      ctx.fill();
      ctx.strokeStyle = rm.color;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'center';
      ctx.fillText(label, bx + pw / 2, by + 11);
      bx += pw + 6;
    }
  }

  // 页脚
  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748b';
  ctx.font = `500 12.5px ${font}`;
  ctx.fillText('在线免费试玩  finkocheng.github.io/overclock-tennis  ·  MOJHON 墨将手柄直连开打', w / 2, h - 38);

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
