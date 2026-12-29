import type { NsGyroSnapshot, PlayerIndex } from './types';

// 精简 WebHID 类型声明（避免依赖额外 @types/w3c-web-hid 包）
interface HIDDeviceFilterLike {
  vendorId?: number;
  productId?: number;
  usagePage?: number;
  usage?: number;
}

interface HIDInputReportEventLike {
  data: DataView;
  device: HIDDeviceLike;
  reportId: number;
}

interface HIDReportItemLike {
  reportSize?: number;
  reportCount?: number;
}

interface HIDReportInfoLike {
  reportId: number;
  items?: HIDReportItemLike[];
}

interface HIDCollectionInfoLike {
  usagePage: number;
  usage: number;
  outputReports?: HIDReportInfoLike[];
}

interface HIDDeviceLike {
  opened: boolean;
  vendorId: number;
  productId: number;
  productName: string;
  collections?: HIDCollectionInfoLike[];
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
  addEventListener(type: 'inputreport', listener: (ev: HIDInputReportEventLike) => void): void;
  removeEventListener(type: 'inputreport', listener: (ev: HIDInputReportEventLike) => void): void;
}

interface HIDLike {
  getDevices(): Promise<HIDDeviceLike[]>;
  requestDevice(options: { filters: HIDDeviceFilterLike[] }): Promise<HIDDeviceLike[]>;
  addEventListener?(type: 'disconnect', listener: (ev: { device: HIDDeviceLike }) => void): void;
}

interface NavigatorWithHid extends Navigator {
  hid?: HIDLike;
}

// Switch Pro 标准 LSM6DS3 陀螺仪 (±2000 dps) 与加速度计 (±8G) 换算系数
const GYRO_DPS_PER_LSB = 4000 / 65535;
const ACCEL_G_PER_LSB = 1 / 4096;
const CALIB_TARGET_SECONDS = 0.45; // 时间无关静置校准时长（兼容 60Hz~1000Hz 回报率）

interface SlotState {
  device: HIDDeviceLike | null;
  listener: ((ev: HIDInputReportEventLike) => void) | null;
  subcmdCounter: number;
  lastReportId: number;
  packetCountWindow: number;
  windowStartMs: number;
  packetRateHz: number;
  lastPacketMs: number;
  calibrating: boolean;
  calibrated: boolean;
  calibSumX: number;
  calibSumY: number;
  calibSumZ: number;
  calibCount: number;
  calibElapsedSec: number;
  biasX: number;
  biasY: number;
  biasZ: number;
  // 低通重力基线（扣除重力得到动态提/砸加速度）
  gravInit: boolean;
  gravX: number;
  gravY: number;
  gravZ: number;
  // 最新 IMU 角速度（deg/s，已去零漂）与三轴诊断值
  gyroX: number;
  gyroY: number;
  gyroZ: number;
  pitchDps: number;
  yawDps: number;
  rollDps: number;
  vertAccelG: number;
  horizDps: number;
  vertDps: number;
  totalDps: number;
  instHorizDps: number;
  instVertDps: number;
  zlHeld: boolean;
  zrHeld: boolean;
  lastUpdateMs: number;
  zeroImuPackets: number;
  wakeRetries: number;
  lastWakeRetryMs: number;
}

function createEmptySlot(): SlotState {
  return {
    device: null,
    listener: null,
    subcmdCounter: 0,
    lastReportId: 0,
    packetCountWindow: 0,
    windowStartMs: 0,
    packetRateHz: 0,
    lastPacketMs: 0,
    calibrating: false,
    calibrated: false,
    calibSumX: 0,
    calibSumY: 0,
    calibSumZ: 0,
    calibCount: 0,
    calibElapsedSec: 0,
    biasX: 0,
    biasY: 0,
    biasZ: 0,
    gravInit: false,
    gravX: 0,
    gravY: 0,
    gravZ: 1,
    gyroX: 0,
    gyroY: 0,
    gyroZ: 0,
    pitchDps: 0,
    yawDps: 0,
    rollDps: 0,
    vertAccelG: 0,
    horizDps: 0,
    vertDps: 0,
    totalDps: 0,
    instHorizDps: 0,
    instVertDps: 0,
    zlHeld: false,
    zrHeld: false,
    lastUpdateMs: 0,
    zeroImuPackets: 0,
    wakeRetries: 0,
    lastWakeRetryMs: 0,
  };
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export class NsGyroManager {
  private slots: [SlotState, SlotState] = [createEmptySlot(), createEmptySlot()];
  private disconnectBound = false;

  constructor() {
    this.bindGlobalDisconnect();
  }

  private getHid(): HIDLike | null {
    if (typeof navigator === 'undefined') return null;
    return (navigator as NavigatorWithHid).hid ?? null;
  }

  public isSupported(): boolean {
    return this.getHid() !== null;
  }

  private bindGlobalDisconnect(): void {
    const hid = this.getHid();
    if (!hid || this.disconnectBound || !hid.addEventListener) return;
    this.disconnectBound = true;
    hid.addEventListener('disconnect', (ev) => {
      for (const idx of [0, 1] as PlayerIndex[]) {
        if (this.slots[idx].device === ev.device) {
          this.clearSlot(idx);
        }
      }
    });
  }

  private isGamepadDevice(dev: HIDDeviceLike): boolean {
    if (!dev.collections || dev.collections.length === 0) return true;
    return dev.collections.some((c) => c.usagePage === 0x0001 && (c.usage === 0x0004 || c.usage === 0x0005));
  }

  private getOutputReportLength(device: HIDDeviceLike, reportId: number, fallback: number): number {
    if (!device.collections) return fallback;
    for (const col of device.collections) {
      if (!col.outputReports) continue;
      for (const rep of col.outputReports) {
        if (rep.reportId !== reportId || !rep.items) continue;
        let totalBits = 0;
        for (const item of rep.items) {
          totalBits += (item.reportSize ?? 0) * (item.reportCount ?? 0);
        }
        const bytes = Math.ceil(totalBits / 8);
        if (bytes > 0) return bytes;
      }
    }
    return fallback;
  }

  public async tryAutoReconnect(): Promise<void> {
    const hid = this.getHid();
    if (!hid) return;
    try {
      const devices = await hid.getDevices();
      const switchDevices = devices.filter((d) => d.vendorId === 0x057e && this.isGamepadDevice(d));
      for (const dev of switchDevices) {
        if (this.slots[0].device === dev || this.slots[1].device === dev) continue;
        const targetIdx: PlayerIndex | null = !this.slots[0].device ? 0 : !this.slots[1].device ? 1 : null;
        if (targetIdx === null) break;
        await this.attachDevice(targetIdx, dev);
      }
    } catch {
      // 自动重连失败静默降级
    }
  }

  public async connect(playerIdx: PlayerIndex, allowAnyHid = false): Promise<{ ok: boolean; message: string }> {
    const hid = this.getHid();
    if (!hid) {
      return { ok: false, message: '当前浏览器不支持 WebHID（请使用桌面版 Chrome 或 Edge）' };
    }
    try {
      const filters: HIDDeviceFilterLike[] = allowAnyHid
        ? [
            { usagePage: 0x0001, usage: 0x0005 },
            { usagePage: 0x0001, usage: 0x0004 },
          ]
        : [
            { vendorId: 0x057e, productId: 0x2009, usagePage: 0x0001, usage: 0x0005 },
            { vendorId: 0x057e, productId: 0x2009, usagePage: 0x0001, usage: 0x0004 },
            { vendorId: 0x057e, usagePage: 0x0001, usage: 0x0005 },
            { vendorId: 0x057e, usagePage: 0x0001, usage: 0x0004 },
          ];
      const devices = await hid.requestDevice({ filters });
      if (!devices || devices.length === 0) {
        return { ok: false, message: '未选择任何设备' };
      }
      const dev = devices[0];
      await this.disconnect(playerIdx);
      const otherIdx: PlayerIndex = playerIdx === 0 ? 1 : 0;
      if (this.slots[otherIdx].device === dev) {
        await this.disconnect(otherIdx);
      }
      await this.attachDevice(playerIdx, dev);
      return { ok: true, message: `已连接 ${dev.productName || 'NS 手柄'}` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, message: `连接失败：${msg}` };
    }
  }

  public async disconnect(playerIdx: PlayerIndex): Promise<void> {
    const slot = this.slots[playerIdx];
    const dev = slot.device;
    this.clearSlot(playerIdx);
    if (dev && dev.opened) {
      try {
        await dev.close();
      } catch {
        // 忽略关闭异常
      }
    }
  }

  public recalibrate(playerIdx: PlayerIndex): void {
    const slot = this.slots[playerIdx];
    slot.calibrating = true;
    slot.calibrated = false;
    slot.calibSumX = 0;
    slot.calibSumY = 0;
    slot.calibSumZ = 0;
    slot.calibCount = 0;
    slot.calibElapsedSec = 0;
  }

  private clearSlot(playerIdx: PlayerIndex): void {
    const slot = this.slots[playerIdx];
    if (slot.device && slot.listener) {
      try {
        slot.device.removeEventListener('inputreport', slot.listener);
      } catch {
        // ignore
      }
    }
    this.slots[playerIdx] = createEmptySlot();
  }

  private async attachDevice(playerIdx: PlayerIndex, device: HIDDeviceLike): Promise<void> {
    const slot = this.slots[playerIdx];
    slot.device = device;
    slot.windowStartMs = performance.now();
    slot.packetCountWindow = 0;
    slot.calibrating = true;
    slot.calibrated = false;
    slot.calibSumX = 0;
    slot.calibSumY = 0;
    slot.calibSumZ = 0;
    slot.calibCount = 0;
    slot.calibElapsedSec = 0;
    slot.lastPacketMs = 0;

    if (!device.opened) {
      await device.open();
    }

    const listener = (ev: HIDInputReportEventLike) => {
      this.handleInputReport(playerIdx, ev);
    };
    slot.listener = listener;
    device.addEventListener('inputreport', listener);

    // 1. USB 有线模式发送 0x80 握手序列（蓝牙连接时若报不支持则静默跳过）
    await this.trySendUsbHandshake(device);

    // 2. 开启 6 轴 IMU（子命令 0x40 -> 0x01）
    await this.sendSubcommand(playerIdx, 0x40, [0x01]);
    await sleepMs(30);

    // 3. 切换至标准全量 60Hz 输入报告（子命令 0x03 -> 0x30，每包内含 3 帧 IMU）
    await this.sendSubcommand(playerIdx, 0x03, [0x30]);
    await sleepMs(20);
  }

  private async trySendUsbHandshake(device: HIDDeviceLike): Promise<void> {
    const primaryLen = this.getOutputReportLength(device, 0x80, 63);
    const lens = Array.from(new Set([primaryLen, 63, 1]));
    for (const cmd of [0x01, 0x02, 0x03, 0x04]) {
      let sent = false;
      for (const len of lens) {
        try {
          const buf = new Uint8Array(Math.max(1, len));
          buf[0] = cmd;
          await device.sendReport(0x80, buf);
          sent = true;
          break;
        } catch {
          // 尝试下一种输出包长
        }
      }
      if (!sent) break;
      await sleepMs(45);
    }
  }

  private async sendSubcommand(playerIdx: PlayerIndex, subcmd: number, args: number[]): Promise<void> {
    const slot = this.slots[playerIdx];
    const dev = slot.device;
    if (!dev || !dev.opened) return;
    // Report ID 0x01 的 data 载荷（不含 Report ID 本身）：[counter, 8B rumble, subcmd, ...args]
    const counter = slot.subcmdCounter & 0x0f;
    slot.subcmdCounter = (slot.subcmdCounter + 1) & 0x0f;
    const targetLen = Math.max(10 + args.length, this.getOutputReportLength(dev, 0x01, 63));
    const fallbackLen = targetLen === 63 ? 48 : 63;

    const buildPayload = (len: number): Uint8Array<ArrayBuffer> => {
      const payload = new Uint8Array(new ArrayBuffer(len));
      payload[0] = counter;
      // bytes 1..8 保持 0（空震动数据，仅初始化协议，不绕过标准震动通道）
      payload[9] = subcmd & 0xff;
      for (let i = 0; i < args.length && 10 + i < payload.length; i++) {
        payload[10 + i] = args[i] & 0xff;
      }
      return payload;
    };

    try {
      await dev.sendReport(0x01, buildPayload(targetLen));
    } catch {
      try {
        await dev.sendReport(0x01, buildPayload(fallbackLen));
      } catch {
        // 个别接收器模式拒绝子命令时静默记录，界面通过 packetRateHz=0 / 全零唤醒提示
      }
    }
  }

  private handleInputReport(playerIdx: PlayerIndex, ev: HIDInputReportEventLike): void {
    const slot = this.slots[playerIdx];
    if (!slot.device) return;
    const nowMs = performance.now();
    const dtSec = slot.lastPacketMs > 0 ? Math.min(0.05, Math.max(0.0005, (nowMs - slot.lastPacketMs) / 1000)) : 1 / 60;
    const subDt = dtSec / 3;
    slot.lastPacketMs = nowMs;
    slot.lastReportId = ev.reportId;
    slot.lastUpdateMs = nowMs;

    slot.packetCountWindow++;
    const elapsed = nowMs - slot.windowStartMs;
    if (elapsed >= 400) {
      slot.packetRateHz = Math.round((slot.packetCountWindow * 1000) / elapsed);
      slot.packetCountWindow = 0;
      slot.windowStartMs = nowMs;
    }

    // 标准 0x30 全量输入报告（WebHID event.data 不含 byte 0 的 Report ID）
    // byte 2: 右侧按键 (0x80=ZR/RT, 0x40=R/RB)
    // byte 4: 左侧按键 (0x80=ZL/LT, 0x40=L/LB)
    // byte 12..47: 连续 3 帧 12 字节 IMU 数据 (accel XYZ + gyro XYZ, int16 LE)
    if (ev.reportId !== 0x30) return;
    const d = ev.data;
    if (d.byteLength < 48) return;

    const rightBtns = d.getUint8(2);
    const leftBtns = d.getUint8(4);
    slot.zrHeld = (rightBtns & 0x80) !== 0;
    slot.zlHeld = (leftBtns & 0x80) !== 0;

    let maxHoriz = 0;
    let maxVert = 0;
    let maxTotal = 0;
    let maxPitch = 0;
    let maxYaw = 0;
    let maxRoll = 0;
    let maxVertAccelG = 0;
    let lastGx = 0;
    let lastGy = 0;
    let lastGz = 0;

    const gravAlpha = 1 - Math.exp(-subDt / 0.35);
    const visualDecay = Math.exp(-dtSec / 0.09);
    const instDecay = Math.exp(-dtSec / 0.024);
    const diagDecay = Math.exp(-dtSec / 0.18);

    for (let s = 0; s < 3; s++) {
      const off = 12 + s * 12;
      // 对照 SDL_hidapi_switch.c 实测 Switch Pro 三轴物理定义：
      // raw accel: X=前后, Y=左右, Z=垂直上下 (G)
      // raw gyro:  X=Roll(侧倾翻腕), Y=Pitch(俯仰:抬向天空/砸向地面), Z=Yaw(偏航:左右横挥)
      const rawAx = d.getInt16(off + 0, true) * ACCEL_G_PER_LSB;
      const rawAy = d.getInt16(off + 2, true) * ACCEL_G_PER_LSB;
      const rawAz = d.getInt16(off + 4, true) * ACCEL_G_PER_LSB;
      const rawGx = d.getInt16(off + 6, true) * GYRO_DPS_PER_LSB;
      const rawGy = d.getInt16(off + 8, true) * GYRO_DPS_PER_LSB;
      const rawGz = d.getInt16(off + 10, true) * GYRO_DPS_PER_LSB;

      if (s === 0) {
        if (rawAx === 0 && rawAy === 0 && rawAz === 0 && rawGx === 0 && rawGy === 0 && rawGz === 0) {
          slot.zeroImuPackets++;
          if (slot.zeroImuPackets >= 12 && slot.wakeRetries < 4 && nowMs - slot.lastWakeRetryMs > 600) {
            slot.zeroImuPackets = 0;
            slot.wakeRetries++;
            slot.lastWakeRetryMs = nowMs;
            void this.sendSubcommand(playerIdx, 0x40, [0x01]).then(() =>
              this.sendSubcommand(playerIdx, 0x03, [0x30]),
            );
          }
        } else {
          slot.zeroImuPackets = 0;
        }
      }

      if (!slot.gravInit) {
        slot.gravX = rawAx;
        slot.gravY = rawAy;
        slot.gravZ = rawAz;
        slot.gravInit = true;
      } else {
        slot.gravX += (rawAx - slot.gravX) * gravAlpha;
        slot.gravY += (rawAy - slot.gravY) * gravAlpha;
        slot.gravZ += (rawAz - slot.gravZ) * gravAlpha;
      }

      if (slot.calibrating) {
        const mag = Math.hypot(rawGx, rawGy, rawGz);
        if (mag < 28) {
          slot.calibSumX += rawGx;
          slot.calibSumY += rawGy;
          slot.calibSumZ += rawGz;
          slot.calibCount++;
          slot.calibElapsedSec += subDt;
          if (slot.calibElapsedSec >= CALIB_TARGET_SECONDS && slot.calibCount >= 12) {
            slot.biasX = slot.calibSumX / slot.calibCount;
            slot.biasY = slot.calibSumY / slot.calibCount;
            slot.biasZ = slot.calibSumZ / slot.calibCount;
            slot.calibrating = false;
            slot.calibrated = true;
          }
        }
      }

      const gx = rawGx - slot.biasX;
      const gy = rawGy - slot.biasY;
      const gz = rawGz - slot.biasZ;

      const roll = Math.abs(gx);
      const pitch = Math.abs(gy);
      const yaw = Math.abs(gz);
      const dynAz = Math.abs(rawAz - slot.gravZ);
      const dynAy = Math.abs(rawAy - slot.gravY);

      // 纯化分离（剔除 Roll 防止单手上下甩侧倾串到左右蓝色条）：
      // 上下甩 = Pitch(|gy|) 与垂直加速度 accelZ；左右甩 = Yaw(|gz|) 与横向加速度 accelY
      const vert = Math.max(pitch, dynAz * 175);
      const horiz = Math.max(yaw, dynAy * 145);
      const total = Math.hypot(gx, gy, gz);

      if (horiz > maxHoriz) maxHoriz = horiz;
      if (vert > maxVert) maxVert = vert;
      if (total > maxTotal) maxTotal = total;
      if (pitch > maxPitch) maxPitch = pitch;
      if (yaw > maxYaw) maxYaw = yaw;
      if (roll > maxRoll) maxRoll = roll;
      if (dynAz > maxVertAccelG) maxVertAccelG = dynAz;
      lastGx = gx;
      lastGy = gy;
      lastGz = gz;
    }

    slot.gyroX = lastGx;
    slot.gyroY = lastGy;
    slot.gyroZ = lastGz;
    // 时间无关峰值保持与回落，兼容 60Hz 蓝牙与 721Hz~1000Hz 有线高回报率
    slot.pitchDps = Math.max(maxPitch, slot.pitchDps * diagDecay);
    slot.yawDps = Math.max(maxYaw, slot.yawDps * diagDecay);
    slot.rollDps = Math.max(maxRoll, slot.rollDps * diagDecay);
    slot.vertAccelG = Math.max(maxVertAccelG, slot.vertAccelG * diagDecay);
    slot.horizDps = Math.max(maxHoriz, slot.horizDps * visualDecay);
    slot.vertDps = Math.max(maxVert, slot.vertDps * visualDecay);
    slot.totalDps = Math.max(maxTotal, slot.totalDps * visualDecay);
    slot.instHorizDps = Math.max(maxHoriz, slot.instHorizDps * instDecay);
    slot.instVertDps = Math.max(maxVert, slot.instVertDps * instDecay);
  }

  public getSnapshot(playerIdx: PlayerIndex): NsGyroSnapshot {
    const slot = this.slots[playerIdx];
    const nowMs = performance.now();
    const fresh = slot.device !== null && nowMs - slot.lastUpdateMs < 1200;
    // 若长时间无新包，角速度缓慢归零
    if (!fresh) {
      slot.horizDps *= 0.7;
      slot.vertDps *= 0.7;
      slot.totalDps *= 0.7;
      slot.instHorizDps *= 0.5;
      slot.instVertDps *= 0.5;
      slot.pitchDps *= 0.7;
      slot.yawDps *= 0.7;
      slot.rollDps *= 0.7;
      slot.vertAccelG *= 0.7;
      if (nowMs - slot.lastUpdateMs > 1500) slot.packetRateHz = 0;
    }
    return {
      supported: this.isSupported(),
      connected: slot.device !== null,
      deviceName: slot.device ? slot.device.productName || 'NS Pro 手柄' : '',
      lastReportId: slot.lastReportId,
      packetRateHz: slot.packetRateHz,
      calibrating: slot.calibrating,
      calibrated: slot.calibrated,
      horizDps: slot.horizDps,
      vertDps: slot.vertDps,
      totalDps: slot.totalDps,
      instHorizDps: slot.instHorizDps,
      instVertDps: slot.instVertDps,
      pitchDps: slot.pitchDps,
      yawDps: slot.yawDps,
      rollDps: slot.rollDps,
      vertAccelG: slot.vertAccelG,
      zlHeld: slot.zlHeld,
      zrHeld: slot.zrHeld,
      lastUpdateMs: slot.lastUpdateMs,
    };
  }
}
