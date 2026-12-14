/**
 * Game 3: Neon Light-Cycles (1-4 Players + smart lookahead AI rivals when solo)
 * Showcases: 0 ms immediate discrete D-pad turns (u/d/l/r on l=retro), turbo boost (s),
 * glowing neon ribbon trails, crash explosions + rumble, and rapid couch rounds.
 */

const W = 960;
const H = 540;
const CELL = 10;
const HUD_H = 46;
const ARENA_X = 10;
const ARENA_Y = HUD_H;
const COLS = (W - ARENA_X * 2) / CELL;      // 94
const ROWS = 46;                            // 460 px tall -> clean 34 px footer for key legend

const DIRS = {
  u: { dx: 0, dy: -1 },
  d: { dx: 0, dy: 1 },
  l: { dx: -1, dy: 0 },
  r: { dx: 1, dy: 0 },
};
const OPPOSITE = { u: 'd', d: 'u', l: 'r', r: 'l' };

export class LightCyclesGame {
  constructor(session, audio) {
    this.session = session;
    this.audio = audio;
    this.grid = new Int8Array(COLS * ROWS);
    this.cycles = [];
    this.particles = [];
    this.wins = [0, 0, 0, 0];
    this.shake = 0;
    this.countdown = 0;
    this.lastCountNum = 4;
    this.attractMode = false;
    this.roundOverTimer = 0;
    this.banner = { text: '', sub: '', timer: 0 };
    this._startRound();
  }

  getMeta() {
    return {
      id: 'cycles',
      title: 'Neon Light-Cycles',
      layout: 'retro',
      left: ['dpad'],
      right: ['face'],
      buttons: { s: 'Boost', '+': 'Restart' },
      dpad: 4,
      labelPrefix: 'Cycles',
      controls: '4-Way D-pad Turn · Hold Boost · Restart',
    };
  }

  _startRound({ resetWins = false } = {}) {
    if (resetWins) this.wins = [0, 0, 0, 0];
    this.grid.fill(-1);
    this.roundOverTimer = 0;

    const humanCount = this.session.connectedCount();
    this.attractMode = humanCount === 0;
    this.countdown = this.attractMode ? 0 : 1.65;
    this.lastCountNum = 4;

    const totalActive = Math.max(3, humanCount);

    const spawns = [
      { gx: 15, gy: 12, dir: 'r' },
      { gx: COLS - 16, gy: ROWS - 13, dir: 'l' },
      { gx: COLS - 16, gy: 12, dir: 'd' },
      { gx: 15, gy: ROWS - 13, dir: 'u' },
    ];

    this.cycles = [0, 1, 2, 3].map((id) => {
      const meta = this.session.players[id];
      const isHumanSlot = meta.connected;
      const isBot = !isHumanSlot && id < totalActive;
      const active = isHumanSlot || isBot;
      const sp = spawns[id];
      const c = {
        id,
        name: isBot ? `BOT ${id + 1}` : meta.name,
        color: meta.color,
        isBot,
        active,
        alive: active,
        gx: sp.gx,
        gy: sp.gy,
        dir: sp.dir,
        queuedDir: null,
        moveAccum: 0,
        boostEnergy: 1,
        boosting: false,
        trail: [{ gx: sp.gx, gy: sp.gy }],
      };
      if (active) this.grid[sp.gy * COLS + sp.gx] = id;
      return c;
    });

    this.banner = this.attractMode
      ? { text: '', sub: '', timer: 0 }
      : { text: 'LIGHT-CYCLES', sub: 'Get ready…', timer: 1.5 };
  }

  _spawnExplosion(x, y, color) {
    for (let i = 0; i < 34; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 90 + Math.random() * 280;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: 0.35 + Math.random() * 0.45,
        maxLife: 0.8,
        size: 2 + Math.random() * 4,
        color: i % 3 === 0 ? '#ffffff' : color,
      });
    }
  }

  _isFree(gx, gy) {
    if (gx < 0 || gx >= COLS || gy < 0 || gy >= ROWS) return false;
    return this.grid[gy * COLS + gx] === -1;
  }

  _rayDist(gx, gy, dir, maxSteps = 18) {
    const d = DIRS[dir];
    let steps = 0;
    let cx = gx;
    let cy = gy;
    while (steps < maxSteps) {
      cx += d.dx;
      cy += d.dy;
      if (!this._isFree(cx, cy)) break;
      steps++;
    }
    return steps;
  }

  _chooseBotDir(c) {
    const forward = this._rayDist(c.gx, c.gy, c.dir);
    if (forward > 6 && Math.random() > 0.04) return c.dir;

    const candidates = ['u', 'd', 'l', 'r'].filter((d) => d !== OPPOSITE[c.dir]);
    let bestDir = c.dir;
    let bestScore = -1;
    for (const d of candidates) {
      const dist = this._rayDist(c.gx, c.gy, d);
      const score = dist + (d === c.dir ? 1.5 : 0) + Math.random() * 1.4;
      if (score > bestScore) {
        bestScore = score;
        bestDir = d;
      }
    }
    return bestDir;
  }

  update(dt) {
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 30);
    if (this.banner.timer > 0) this.banner.timer = Math.max(0, this.banner.timer - dt);

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt; pt.y += pt.vy * dt;
      pt.vx *= 0.93; pt.vy *= 0.93;
      pt.life -= dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }

    // Transition immediately out of attract mode when a phone scans in
    if (this.attractMode && this.session.connectedCount() > 0) {
      this._startRound({ resetWins: true });
      return;
    }

    // Countdown before round starts
    if (this.countdown > 0) {
      this.countdown = Math.max(0, this.countdown - dt);
      const num = Math.ceil(this.countdown * 1.8);
      if (num < this.lastCountNum && num >= 1) {
        this.lastCountNum = num;
        this.audio.playBeep(false);
        this.banner = { text: `${num}`, sub: 'Tap D-pad to steer', timer: 0.6 };
      }
      if (this.countdown === 0) {
        this.audio.playBeep(true);
        this.banner = { text: 'GO!', sub: '', timer: 0.55 };
      }
      return;
    }

    if (this.roundOverTimer > 0) {
      this.roundOverTimer -= dt;
      if (this.roundOverTimer <= 0) this._startRound();
      return;
    }

    // Read human inputs every frame (captures 0 ms immediate D-pad taps between grid steps!)
    for (const c of this.cycles) {
      if (!c.alive || c.isBot) continue;
      const inp = this.session.readInput(c.id);

      let want = null;
      const dpadHeld = ['u', 'd', 'l', 'r'].filter((k) => inp.buttons.has(k));
      if (dpadHeld.length === 1) {
        // Pure cardinal D-pad press (zero diagonal ambiguity)
        want = dpadHeld[0];
      } else if (dpadHeld.length === 0 && Math.hypot(inp.lx, inp.ly) > 0.65) {
        // Analog stick fallback: require clear dominant cardinal axis
        if (Math.abs(inp.lx) > Math.abs(inp.ly) * 1.45) {
          want = inp.lx > 0 ? 'r' : 'l';
        } else if (Math.abs(inp.ly) > Math.abs(inp.lx) * 1.45) {
          want = inp.ly > 0 ? 'u' : 'd';
        }
      }

      if (want && want !== c.dir && want !== OPPOSITE[c.dir]) {
        c.queuedDir = want;
      }

      const wantBoost = inp.buttons.has('s');
      if (wantBoost && c.boostEnergy > 0.08) {
        c.boosting = true;
        c.boostEnergy = Math.max(0, c.boostEnergy - dt * 0.55);
      } else {
        c.boosting = false;
        c.boostEnergy = Math.min(1, c.boostEnergy + dt * 0.25);
      }
    }

    // Advance cycles on grid
    for (const c of this.cycles) {
      if (!c.alive) continue;
      const cellsPerSec = c.boosting ? 26 : 16.5;
      c.moveAccum += dt * cellsPerSec;

      while (c.moveAccum >= 1 && c.alive) {
        c.moveAccum -= 1;
        if (c.isBot) {
          const next = this._chooseBotDir(c);
          if (next !== c.dir) c.dir = next;
        } else if (c.queuedDir && c.queuedDir !== OPPOSITE[c.dir]) {
          c.dir = c.queuedDir;
          c.queuedDir = null;
          this.audio.playTurn();
        }

        const step = DIRS[c.dir];
        const nx = c.gx + step.dx;
        const ny = c.gy + step.dy;

        if (!this._isFree(nx, ny)) {
          c.alive = false;
          this.shake = this.attractMode ? 4 : 11;
          if (!this.attractMode) this.audio.playBoom();
          if (!c.isBot) {
            this.session.rumble(c.id, 'boom');
            this.session.setLabel(c.id, `${c.name} · Derezzed!`);
          }
          this._spawnExplosion(ARENA_X + c.gx * CELL + CELL / 2, ARENA_Y + c.gy * CELL + CELL / 2, c.color);
          break;
        }

        c.gx = nx;
        c.gy = ny;
        this.grid[ny * COLS + nx] = c.id;
        c.trail.push({ gx: nx, gy: ny });

        if (c.boosting) {
          this.particles.push({
            x: ARENA_X + nx * CELL + CELL / 2,
            y: ARENA_Y + ny * CELL + CELL / 2,
            vx: -step.dx * 70 + (Math.random() - 0.5) * 35,
            vy: -step.dy * 70 + (Math.random() - 0.5) * 35,
            life: 0.18,
            maxLife: 0.18,
            size: 2.5,
            color: c.color,
          });
        }
      }
    }

    // Check round winner
    const alive = this.cycles.filter((c) => c.active && c.alive);
    if (alive.length <= 1) {
      this.roundOverTimer = this.attractMode ? 1.5 : 2.4;
      if (this.attractMode) {
        // Silent attract loop while waiting for phones
      } else if (alive.length === 1) {
        const w = alive[0];
        this.wins[w.id] += 1;
        this.audio.playWin();
        if (!w.isBot) {
          this.session.players[w.id].score = this.wins[w.id];
          this.session.rumble(w.id, 'hit');
          this.session.setLabel(w.id, `${w.name} · Winner (${this.wins[w.id]})`);
        }
        this.banner = { text: `${w.name} WINS!`, sub: 'Next round starting…', timer: 2.2 };
      } else {
        this.banner = { text: 'DRAW!', sub: 'Next round starting…', timer: 2.2 };
      }
    }
  }

  render(ctx) {
    // Full dark background
    ctx.fillStyle = '#060911';
    ctx.fillRect(0, 0, W, H);

    // Dedicated top scoreboard & boost header bar (completely separate from arena)
    ctx.fillStyle = '#0b101b';
    ctx.fillRect(0, 0, W, HUD_H - 4);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, HUD_H - 4);
    ctx.lineTo(W, HUD_H - 4);
    ctx.stroke();

    let xOff = 14;
    for (const c of this.cycles) {
      if (!c.active) continue;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.fillRect(xOff, 8, 128, 30);
      ctx.fillStyle = c.color;
      ctx.fillRect(xOff, 8, 4, 30);
      ctx.font = '600 12px "Space Grotesk", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillStyle = c.alive ? '#f1f5f9' : '#64748b';
      ctx.fillText(`${c.name}: ${this.wins[c.id]}`, xOff + 11, 22);
      // Mini boost gauge
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(xOff + 11, 28, 106, 4);
      ctx.fillStyle = c.color;
      ctx.fillRect(xOff + 11, 28, 106 * c.boostEnergy, 4);
      xOff += 138;
    }

    // Playable Arena (clipped & translated cleanly below the header bar)
    const arenaW = COLS * CELL;
    const arenaH = ROWS * CELL;
    ctx.save();
    ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);

    ctx.strokeStyle = 'rgba(0, 229, 255, 0.06)';
    ctx.lineWidth = 1;
    for (let x = ARENA_X; x <= ARENA_X + arenaW; x += CELL * 4) {
      ctx.beginPath(); ctx.moveTo(x, ARENA_Y); ctx.lineTo(x, ARENA_Y + arenaH); ctx.stroke();
    }
    for (let y = ARENA_Y; y <= ARENA_Y + arenaH; y += CELL * 4) {
      ctx.beginPath(); ctx.moveTo(ARENA_X, y); ctx.lineTo(ARENA_X + arenaW, y); ctx.stroke();
    }

    // Glowing arena wall border
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.45)';
    ctx.shadowColor = '#00e5ff';
    ctx.shadowBlur = 12;
    ctx.lineWidth = 2;
    ctx.strokeRect(ARENA_X, ARENA_Y, arenaW, arenaH);
    ctx.restore();

    // Neon light ribbons
    for (const c of this.cycles) {
      if (!c.active || c.trail.length < 1) continue;
      ctx.save();
      ctx.strokeStyle = c.color;
      ctx.shadowColor = c.color;
      ctx.shadowBlur = c.alive ? 14 : 5;
      ctx.globalAlpha = c.alive ? 1 : 0.35;
      ctx.lineWidth = c.boosting ? 7 : 5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i < c.trail.length; i++) {
        const px = ARENA_X + c.trail[i].gx * CELL + CELL / 2;
        const py = ARENA_Y + c.trail[i].gy * CELL + CELL / 2;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Crisp bright inner core
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Cycle head beacon
      if (c.alive) {
        const hx = ARENA_X + c.gx * CELL + CELL / 2;
        const hy = ARENA_Y + c.gy * CELL + CELL / 2;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(hx, hy, 5.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    // Particles
    for (const pt of this.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.restore();

    // Bottom key instructions bar
    ctx.save();
    ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
    ctx.font = '500 12px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('4-Way D-pad Turn  ·  Hold Boost  ·  Restart', W / 2, H - 13);
    ctx.restore();

    // Waiting for players badge during bot-only attract mode
    if (this.attractMode) {
      ctx.save();
      ctx.fillStyle = 'rgba(8, 11, 16, 0.84)';
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 175, ARENA_Y + 14, 350, 54, 12);
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 17px "Space Grotesk", sans-serif';
      ctx.fillText('Waiting for players…', W / 2, ARENA_Y + 37);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 12px "Space Grotesk", sans-serif';
      ctx.fillText('Scan a QR code with your phone to join', W / 2, ARENA_Y + 55);
      ctx.restore();
    }

    // Center banner inside arena center
    const arenaMidY = ARENA_Y + arenaH / 2;
    if (this.banner.timer > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, this.banner.timer * 1.5);
      ctx.fillStyle = 'rgba(8, 11, 16, 0.86)';
      ctx.fillRect(W / 2 - 170, arenaMidY - 38, 340, 76);
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.5)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(W / 2 - 170, arenaMidY - 38, 340, 76);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 26px "Space Grotesk", sans-serif';
      ctx.fillText(this.banner.text, W / 2, arenaMidY - 2);
      if (this.banner.sub) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '500 13px "Space Grotesk", sans-serif';
        ctx.fillText(this.banner.sub, W / 2, arenaMidY + 22);
      }
      ctx.restore();
    }
  }
}
