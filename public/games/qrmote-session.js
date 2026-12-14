/**
 * Shared 1-4 player QRmote session manager + lightweight Web Audio arcade synth.
 * Subscribes to <room>/p1/input .. <room>/p4/input over one MQTT-over-WSS socket,
 * enforces a 1500 ms liveness watchdog per slot, and pushes config and rumble
 * commands to each player's phone over <room>/pN/cmd.
 */

import { MqttWssClient, DEFAULT_BROKER } from '../mqtt-ws.js?v=6';

const MAX_INPUT_BYTES = 2048;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,16}$/;
function sanitizeControllerId(raw) {
  if (typeof raw !== 'string') return '';
  const clean = raw.trim();
  return SAFE_ID_RE.test(clean) ? clean : '';
}

export const PLAYER_SLOTS = [
  { id: 0, slot: 'p1', name: 'P1', color: '#00e5ff', glow: 'rgba(0, 229, 255, 0.55)' },
  { id: 1, slot: 'p2', name: 'P2', color: '#ff5a36', glow: 'rgba(255, 90, 54, 0.55)' },
  { id: 2, slot: 'p3', name: 'P3', color: '#22c55e', glow: 'rgba(34, 197, 94, 0.55)' },
  { id: 3, slot: 'p4', name: 'P4', color: '#f59e0b', glow: 'rgba(245, 158, 11, 0.55)' },
];

const LIVENESS_MS = 1500;

function randomCode(len = 4) {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

export class ArcadeAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  unlock() {
    if (!this.ctx && (window.AudioContext || window.webkitAudioContext)) {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new Ctx();
      } catch {}
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  tone(freq, dur = 0.08, { type = 'sine', gain = 0.12, slideTo = null, delay = 0 } = {}) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + dur);
      }
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(gain, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    } catch {}
  }

  playCrystal(step = 0) {
    const notes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const f = notes[step % notes.length];
    this.tone(f, 0.14, { type: 'triangle', gain: 0.14, slideTo: f * 1.12 });
    this.tone(f * 1.5, 0.11, { type: 'sine', gain: 0.07, delay: 0.04 });
  }

  playHop() {
    this.tone(240, 0.11, { type: 'sine', gain: 0.11, slideTo: 560 });
  }

  playBump() {
    this.tone(140, 0.07, { type: 'triangle', gain: 0.14, slideTo: 55 });
  }

  playDash() {
    this.tone(360, 0.13, { type: 'sawtooth', gain: 0.08, slideTo: 130 });
  }

  playLaser() {
    this.tone(720, 0.1, { type: 'square', gain: 0.07, slideTo: 240 });
  }

  playBoom() {
    this.tone(110, 0.28, { type: 'sawtooth', gain: 0.18, slideTo: 28 });
    this.tone(72, 0.34, { type: 'triangle', gain: 0.16, slideTo: 22, delay: 0.03 });
  }

  playTurn() {
    this.tone(440, 0.035, { type: 'square', gain: 0.045, slideTo: 520 });
  }

  playWin() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone(f, 0.18, { type: 'triangle', gain: 0.13, delay: i * 0.08 });
    });
  }

  playBeep(high = false) {
    this.tone(high ? 880 : 440, high ? 0.16 : 0.09, { type: 'sine', gain: 0.11 });
  }
}

export class QrmoteArcadeSession {
  constructor({ onPlayersChange = () => {}, onBrokerChange = () => {}, onRestart = () => {}, onRestartVote = () => {} } = {}) {
    this.room = `qrmote-play/${randomCode(6)}`;
    this.brokerUrl = DEFAULT_BROKER;
    this.onPlayersChange = onPlayersChange;
    this.onBrokerChange = onBrokerChange;
    this.onRestart = onRestart;
    this.onRestartVote = onRestartVote;
    this.restartVotes = new Set();
    this.restartVoteExpiresAt = 0;
    this.currentGameConfig = {
      layout: 'mini',
      dpad: 8,
      rate: 40,
      tapBuzz: true,
      dpadStick: true,
      invertGyroY: false,
      labelPrefix: 'QRmote',
    };

    this.players = PLAYER_SLOTS.map((meta) => ({
      ...meta,
      connected: false,
      ownerId: null,
      assignedAt: 0,
      lastMsgAt: 0,
      lx: 0,
      ly: 0,
      rx: 0,
      ry: 0,
      tbx: 0,
      tby: 0,
      wh: null,
      wv: null,
      gx: 0,
      gy: 0,
      gz: 0,
      tp: null,
      buttons: new Set(),
      prevButtons: new Set(),
      justPressed: new Set(),
      cfg: null,
      score: 0,
    }));
    this.maxPlayers = 4;
    this._kickThrottle = new Map(); // senderId -> lastKickMs

    this.mqtt = new MqttWssClient({
      brokerUrl: this.brokerUrl,
      clientIdPrefix: 'arcade_',
      onStateChange: (st) => this.onBrokerChange(st),
      onMessage: (topic, payload) => this._handleMessage(topic, payload),
    });

    // Shared Join Lobby topic (single QR auto-assigns phones via /cmd topic redirect)
    this.mqtt.subscribe(`${this.room}/input`);
    for (const p of this.players) {
      this.mqtt.subscribe(`${this.room}/${p.slot}/input`);
    }
    this.mqtt.connect();

    this.watchdog = setInterval(() => this._checkLiveness(), 200);
  }

  clearRestartVotes() {
    this.restartVotes.clear();
    this.restartVoteExpiresAt = 0;
  }

  _handleRestartPress(playerId) {
    const realIds = this.players.filter((p) => p.connected).map((p) => p.id);
    if (realIds.length === 0 || !this.players[playerId]?.connected) return;
    if (realIds.length === 1) {
      this.clearRestartVotes();
      this.rumble(realIds[0], 'tick');
      this.onRestart();
      return;
    }
    // 2+ real connected phones: unanimous vote required
    if (this.restartVotes.has(playerId)) {
      this.restartVotes.delete(playerId);
      if (this.restartVotes.size === 0) this.restartVoteExpiresAt = 0;
      this.onRestartVote(this.getRestartVoteStatus());
      return;
    }
    this.restartVotes.add(playerId);
    this.restartVoteExpiresAt = performance.now() + 12000;
    this.rumble(playerId, 'tick');
    if (realIds.every((id) => this.restartVotes.has(id))) {
      this.clearRestartVotes();
      for (const id of realIds) this.rumble(id, 'tick');
      this.onRestart();
    } else {
      this.onRestartVote(this.getRestartVoteStatus());
    }
  }

  getRestartVoteStatus() {
    const realPlayers = this.players.filter((p) => p.connected);
    if (realPlayers.length < 2 || this.restartVotes.size === 0) {
      return { active: false, votedIds: [], realPlayers };
    }
    const now = performance.now();
    if (now > this.restartVoteExpiresAt) {
      this.clearRestartVotes();
      return { active: false, votedIds: [], realPlayers };
    }
    const validVoted = realPlayers.filter((p) => this.restartVotes.has(p.id)).map((p) => p.id);
    if (validVoted.length === 0) {
      this.clearRestartVotes();
      return { active: false, votedIds: [], realPlayers };
    }
    return {
      active: true,
      votedIds: validVoted,
      realPlayers,
      remainingSec: Math.max(0, (this.restartVoteExpiresAt - now) / 1000),
    };
  }

  getJoinUrl() {
    const origin = window.location.origin;
    return `${origin}/c?t=${this.room}`;
  }

  getPlayerUrl(slotIndex) {
    const p = this.players[slotIndex];
    const origin = window.location.origin;
    return `${origin}/c?t=${this.room}/${p.slot}`;
  }

  setMaxPlayers(count) {
    this.maxPlayers = Math.max(1, Math.min(this.players.length, Number(count) || 4));
  }

  kickPlayer(playerId, reason = 'Disconnected by host') {
    const p = this.players[playerId];
    if (!p) return;
    const payload = { kick: reason };
    if (p.ownerId) payload.to = p.ownerId;
    if (this.mqtt.state === 'connected') {
      this.mqtt.publish(`${this.room}/${p.slot}/cmd`, JSON.stringify(payload));
    }
    p.connected = false;
    p.ownerId = null;
    p.assignedAt = 0;
    p.lx = 0; p.ly = 0; p.rx = 0; p.ry = 0;
    p.tbx = 0; p.tby = 0;
    p.wh = null; p.wv = null;
    p.gx = 0; p.gy = 0; p.gz = 0; p.tp = null;
    p.buttons.clear();
    p.justPressed.clear();
    this.restartVotes.delete(p.id);
    this.onPlayersChange(this.players);
  }

  _buildPlayerConfig(p) {
    const { layout, left, center, right, touchpad, trackball, hwheel, vwheel, gyro, gyroGate, buttons, labels, dpad, rate, tapBuzz, dpadStick, invertGyroY, labelPrefix } = this.currentGameConfig;
    const cfg = {
      layout,
      gyro: gyro || false,
      dpad,
      rate,
      tapBuzz,
      dpadStick,
      invertGyroY,
      color: p.color,
      label: `${p.name} · ${labelPrefix}`,
    };
    if (Array.isArray(left)) cfg.left = left;
    if (Array.isArray(center)) cfg.center = center;
    if (Array.isArray(right)) cfg.right = right;
    if (touchpad !== undefined && touchpad !== null) cfg.touchpad = touchpad;
    if (trackball !== undefined && trackball !== null) cfg.trackball = trackball;
    if (hwheel !== undefined && hwheel !== null) cfg.hwheel = hwheel;
    if (vwheel !== undefined && vwheel !== null) cfg.vwheel = vwheel;
    if (gyroGate) cfg.gyroGate = gyroGate;
    if (buttons && typeof buttons === 'object') cfg.buttons = buttons;
    if (labels && typeof labels === 'object') cfg.labels = labels;
    return cfg;
  }

  setGameConfig({
    layout,
    left = null,
    center = null,
    right = null,
    touchpad = undefined,
    trackball = undefined,
    hwheel = undefined,
    vwheel = undefined,
    gyro = false,
    gyroGate = '',
    buttons = null,
    labels = null,
    dpad = 8,
    rate = 40,
    tapBuzz = true,
    dpadStick = true,
    invertGyroY = false,
    labelPrefix = 'QRmote',
  }) {
    this.currentGameConfig = { layout, left, center, right, touchpad, trackball, hwheel, vwheel, gyro, gyroGate, buttons, labels, dpad, rate, tapBuzz, dpadStick, invertGyroY, labelPrefix };
    // Dynamically push matching config, player color, and HUD label to every connected phone
    for (const p of this.players) {
      if (p.connected) {
        this.sendFeedback(p.id, this._buildPlayerConfig(p));
      }
    }
    this.onPlayersChange(this.players);
  }

  sendFeedback(playerId, obj) {
    const p = this.players[playerId];
    if (!p || !p.connected || this.mqtt.state !== 'connected') return;
    this.mqtt.publish(`${this.room}/${p.slot}/cmd`, JSON.stringify(obj));
  }

  rumble(playerId, presetOrPattern = 'hit') {
    if (typeof presetOrPattern === 'string') {
      this.sendFeedback(playerId, { rumble: presetOrPattern });
    } else {
      this.sendFeedback(playerId, { vibrate: presetOrPattern });
    }
  }

  setLabel(playerId, label) {
    this.sendFeedback(playerId, { label });
  }

  _sendLobbyKick(senderId, reason) {
    if (this.mqtt.state !== 'connected') return;
    const now = performance.now();
    const key = `lobby:${senderId || 'anon'}`;
    if (now - (this._kickThrottle.get(key) || 0) < 350) return;
    this._kickThrottle.set(key, now);
    const cmd = { kick: reason };
    if (senderId) cmd.to = senderId;
    this.mqtt.publish(`${this.room}/cmd`, JSON.stringify(cmd));
  }

  _handleLobbyJoin(msg) {
    const now = performance.now();
    const senderId = sanitizeControllerId(msg.id);

    // Idempotent check: if this phone already owns a slot (e.g. redirect QoS 0 packet dropped), re-send redirect
    if (senderId) {
      const existing = this.players.find((pl) => pl.ownerId === senderId);
      if (existing) {
        existing.assignedAt = now;
        const redirectCmd = {
          ...this._buildPlayerConfig(existing),
          to: senderId,
          topic: `${this.room}/${existing.slot}`,
        };
        this.mqtt.publish(`${this.room}/cmd`, JSON.stringify(redirectCmd));
        return;
      }
    }

    // Find first open slot within current game's maxPlayers
    const free = this.players
      .slice(0, this.maxPlayers)
      .find((pl) => !pl.connected && (!pl.ownerId || now - pl.assignedAt > 3000));

    if (!free) {
      this._sendLobbyKick(senderId, `Room is full (${this.maxPlayers}/${this.maxPlayers} players)`);
      return;
    }

    free.ownerId = senderId || `anon_${Math.random().toString(36).slice(2, 6)}`;
    free.assignedAt = now;
    const redirectCmd = {
      ...this._buildPlayerConfig(free),
      topic: `${this.room}/${free.slot}`,
    };
    if (senderId) redirectCmd.to = senderId;
    this.mqtt.publish(`${this.room}/cmd`, JSON.stringify(redirectCmd));
  }

  _handleMessage(topic, raw) {
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_INPUT_BYTES) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;

    // Shared Join Lobby topic (<room>/input) -> auto-assign first free slot & redirect
    if (topic === `${this.room}/input`) {
      this._handleLobbyJoin(msg);
      return;
    }

    const parts = topic.split('/');
    const slotName = parts[parts.length - 2];
    const p = this.players.find((pl) => pl.slot === slotName);
    if (!p) return;

    const senderId = sanitizeControllerId(msg.id);
    // Duplicate protection on assigned slot: reject stray phones without clobbering owner
    if (p.connected && p.ownerId && senderId && senderId !== p.ownerId) {
      const now = performance.now();
      const key = `${p.slot}:${senderId}`;
      if (now - (this._kickThrottle.get(key) || 0) >= 400) {
        this._kickThrottle.set(key, now);
        this.mqtt.publish(
          `${this.room}/${p.slot}/cmd`,
          JSON.stringify({ to: senderId, kick: `${p.name} is already taken by another phone` }),
        );
      }
      return;
    }

    const wasConnected = p.connected;
    const ownerChanged = !!(senderId && p.ownerId !== senderId);
    if (senderId) p.ownerId = senderId;
    p.connected = true;
    p.lastMsgAt = performance.now();
    const lx = Array.isArray(msg.l) ? msg.l[0] : msg.lx;
    const ly = Array.isArray(msg.l) ? msg.l[1] : msg.ly;
    const rx = Array.isArray(msg.r) ? msg.r[0] : msg.rx;
    const ry = Array.isArray(msg.r) ? msg.r[1] : msg.ry;
    p.lx = Math.max(-1, Math.min(1, Number(lx) || 0));
    p.ly = Math.max(-1, Math.min(1, Number(ly) || 0));
    p.rx = Math.max(-1, Math.min(1, Number(rx) || 0));
    p.ry = Math.max(-1, Math.min(1, Number(ry) || 0));
    if (Array.isArray(msg.tb)) {
      p.tbx = Math.max(-1, Math.min(1, Number(msg.tb[0]) || 0));
      p.tby = Math.max(-1, Math.min(1, Number(msg.tb[1]) || 0));
    } else {
      p.tbx = 0; p.tby = 0;
    }
    p.wh = (typeof msg.wh === 'number' && Number.isFinite(msg.wh)) ? msg.wh : null;
    p.wv = (typeof msg.wv === 'number' && Number.isFinite(msg.wv)) ? msg.wv : null;
    if (Array.isArray(msg.g)) {
      p.gx = Math.max(-1, Math.min(1, Number(msg.g[0]) || 0));
      p.gy = Math.max(-1, Math.min(1, Number(msg.g[1]) || 0));
      p.gz = Math.max(-1, Math.min(1, Number(msg.g[2]) || 0));
    } else {
      p.gx = 0; p.gy = 0; p.gz = 0;
    }
    p.tp = Array.isArray(msg.tp) ? msg.tp : null;

    if (msg.cfg && typeof msg.cfg === 'object') {
      p.cfg = msg.cfg;
    }

    const rawBtns = Array.isArray(msg.b) ? msg.b.slice(0, 32) : [];
    const nextBtns = new Set(rawBtns.filter((x) => typeof x === 'string' && x.length > 0 && x.length <= 8));
    const restartNow = nextBtns.has('+') || nextBtns.has('p');
    const restartPrev = p.buttons.has('+') || p.buttons.has('p');
    const restartJustPressed = restartNow && !restartPrev;
    for (const b of nextBtns) {
      if (!p.buttons.has(b)) p.justPressed.add(b);
    }
    p.buttons = nextBtns;
    if (restartJustPressed) {
      this._handleRestartPress(p.id);
    }

    if (!wasConnected || msg.hello || ownerChanged) {
      // Immediately push game config, player color, and HUD label on connect/reconnect
      this.sendFeedback(p.id, this._buildPlayerConfig(p));
    }
    if (!wasConnected || ownerChanged) {
      this.onPlayersChange(this.players);
    }
  }

  _checkLiveness() {
    const now = performance.now();
    let changed = false;
    for (const p of this.players) {
      if (p.connected && now - p.lastMsgAt > LIVENESS_MS) {
        p.connected = false;
        p.ownerId = null;
        p.assignedAt = 0;
        p.lx = 0; p.ly = 0; p.rx = 0; p.ry = 0;
        p.tbx = 0; p.tby = 0;
        p.wh = null; p.wv = null;
        p.gx = 0; p.gy = 0; p.gz = 0; p.tp = null;
        p.buttons.clear();
        p.justPressed.clear();
        this.restartVotes.delete(p.id);
        changed = true;
      } else if (!p.connected && p.ownerId && now - p.assignedAt > 4000) {
        p.ownerId = null;
        p.assignedAt = 0;
      }
    }
    if (this.restartVotes.size > 0 && now > this.restartVoteExpiresAt) {
      this.clearRestartVotes();
    }
    if (changed) this.onPlayersChange(this.players);
  }

  /**
   * Returns live input for a connected QRmote phone slot.
   */
  readInput(playerId) {
    const p = this.players[playerId];
    if (p.connected) {
      const pressed = new Set(p.justPressed);
      p.justPressed.clear();
      return {
        connected: true,
        lx: p.lx,
        ly: p.ly,
        rx: p.rx,
        ry: p.ry,
        tbx: p.tbx,
        tby: p.tby,
        wh: p.wh,
        wv: p.wv,
        gx: p.gx,
        gy: p.gy,
        gz: p.gz,
        tp: p.tp,
        buttons: p.buttons,
        justPressed: pressed,
      };
    }

    return { connected: false, lx: 0, ly: 0, rx: 0, ry: 0, tbx: 0, tby: 0, wh: null, wv: null, gx: 0, gy: 0, gz: 0, tp: null, buttons: new Set(), justPressed: new Set() };
  }

  connectedCount() {
    return this.players.filter((p) => p.connected).length;
  }
}
