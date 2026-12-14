/**
 * Game 1: Neon Marble Labyrinth
 * Showcases: Gyro tilt (l=mini&m=gyro) & analog stick precision, vertical hop (s),
 * magnetic brake (e), wall/bumper/pit haptics, live phone HUD timer/crystal updates,
 * and fail-safe board leveling on lost contact.
 */

const W = 960;
const H = 540;
const BOARD_PAD = 42;

const LEVELS = [
  {
    name: 'Level 1 · Neon Courtyard',
    spawns: [{ x: 110, y: 270 }, { x: 110, y: 180 }],
    walls: [
      { x: 240, y: 42, w: 22, h: 280 },
      { x: 460, y: 210, w: 22, h: 288 },
      { x: 670, y: 42, w: 22, h: 280 },
    ],
    holes: [
      { x: 350, y: 150, r: 24 },
      { x: 350, y: 390, r: 24 },
      { x: 565, y: 150, r: 24 },
      { x: 790, y: 375, r: 25 },
    ],
    bumpers: [
      { x: 565, y: 340, r: 22 },
      { x: 785, y: 195, r: 22 },
    ],
    lasers: [],
    crystals: [
      { x: 175, y: 120 },
      { x: 350, y: 270 },
      { x: 565, y: 245 },
      { x: 790, y: 110 },
      { x: 855, y: 440 },
    ],
  },
  {
    name: 'Level 2 · Laser Vault',
    spawns: [{ x: 105, y: 430 }, { x: 105, y: 350 }],
    walls: [
      { x: 215, y: 170, w: 22, h: 328 },
      { x: 215, y: 170, w: 230, h: 22 },
      { x: 540, y: 42, w: 22, h: 300 },
      { x: 720, y: 200, w: 22, h: 298 },
    ],
    holes: [
      { x: 340, y: 315, r: 26 },
      { x: 440, y: 410, r: 24 },
      { x: 635, y: 145, r: 25 },
      { x: 635, y: 395, r: 25 },
      { x: 830, y: 270, r: 26 },
    ],
    bumpers: [
      { x: 340, y: 105, r: 20 },
      { x: 460, y: 270, r: 22 },
      { x: 830, y: 125, r: 20 },
    ],
    lasers: [
      { x1: 237, y1: 315, x2: 540, y2: 315, period: 3.4, onRatio: 0.48, phase: 0 },
      { x1: 562, y1: 270, x2: 720, y2: 270, period: 3.0, onRatio: 0.48, phase: 1.5 },
    ],
    crystals: [
      { x: 125, y: 110 },
      { x: 440, y: 105 },
      { x: 380, y: 440 },
      { x: 640, y: 270 },
      { x: 840, y: 430 },
    ],
  },
  {
    name: 'Level 3 · Orbital Gauntlet',
    spawns: [{ x: 110, y: 270 }, { x: 850, y: 270 }],
    walls: [
      { x: 265, y: 135, w: 185, h: 20 },
      { x: 265, y: 385, w: 185, h: 20 },
      { x: 510, y: 135, w: 185, h: 20 },
      { x: 510, y: 385, w: 185, h: 20 },
    ],
    holes: [
      { x: 220, y: 120, r: 25 },
      { x: 220, y: 420, r: 25 },
      { x: 740, y: 120, r: 25 },
      { x: 740, y: 420, r: 25 },
      { x: 480, y: 270, r: 30 },
    ],
    bumpers: [
      { x: 355, y: 270, r: 24 },
      { x: 605, y: 270, r: 24 },
      { x: 480, y: 105, r: 18 },
      { x: 480, y: 435, r: 18 },
    ],
    lasers: [
      { x1: 480, y1: 42, x2: 480, y2: 235, period: 2.8, onRatio: 0.45, phase: 0 },
      { x1: 480, y1: 305, x2: 480, y2: 498, period: 2.8, onRatio: 0.45, phase: 1.4 },
    ],
    crystals: [
      { x: 355, y: 88 },
      { x: 605, y: 88 },
      { x: 355, y: 452 },
      { x: 605, y: 452 },
      { x: 480, y: 215 },
      { x: 480, y: 325 },
    ],
  },
];

export class MarbleGame {
  constructor(session, audio) {
    this.session = session;
    this.audio = audio;
    this.levelIdx = 0;
    this.time = 0;
    this.levelTimer = 0;
    this.bestTimes = [null, null, null];
    this.particles = [];
    this.shake = 0;
    this.banner = { text: '', sub: '', timer: 0 };
    this.boardTiltX = 0;
    this.boardTiltY = 0;
    this.lastHudSync = 0;
    this.balls = [];
    this.crystals = [];
    this._loadLevel(0);
  }

  getMeta() {
    return {
      id: 'marble',
      title: 'Neon Marble Labyrinth',
      layout: 'mini',
      left: ['gyro'],
      center: ['sys'],
      right: ['face'],
      gyro: 'tilt',
      buttons: { s: 'Hop', e: 'Brake', '+': 'Restart' },
      dpad: 8,
      invertGyroY: false,
      labelPrefix: 'Marble',
      controls: 'Gyro Tilt · Hop · Brake · Restart',
    };
  }

  _loadLevel(idx) {
    this.levelIdx = idx % LEVELS.length;
    const lv = LEVELS[this.levelIdx];
    this.levelTimer = 0;
    this.crystals = lv.crystals.map((c, i) => ({ ...c, id: i, collected: false, pulse: i * 0.9 }));
    this.balls = [0, 1].map((pid) => {
      const sp = lv.spawns[pid] || lv.spawns[0];
      return {
        pid,
        x: sp.x,
        y: sp.y,
        vx: 0,
        vy: 0,
        z: 0,
        vz: 0,
        r: 15,
        falling: 0,
        respawnTimer: 0,
        trail: [],
        bumpCooldown: 0,
      };
    });
    this.banner = { text: lv.name, sub: 'Collect all neon crystals', timer: 2.1 };
    this._syncPhoneLabels(true);
  }

  _spawnParticles(x, y, color, count = 16, speed = 170) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.35 + Math.random() * 0.85);
      this.particles.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: 0.35 + Math.random() * 0.35,
        maxLife: 0.7,
        size: 2 + Math.random() * 3.5,
        color,
      });
    }
  }

  _syncPhoneLabels(force = false) {
    const now = performance.now();
    if (!force && now - this.lastHudSync < 750) return;
    this.lastHudSync = now;
    const got = this.crystals.filter((c) => c.collected).length;
    const tot = this.crystals.length;
    const label = `${got}/${tot} · ${this.levelTimer.toFixed(1)}s`;
    for (let i = 0; i < 2; i++) {
      if (this.session.players[i].connected) {
        this.session.setLabel(i, `P${i + 1} · ${label}`);
      }
    }
  }

  _laserActive(laser) {
    const t = (this.time + laser.phase) % laser.period;
    const onDur = laser.period * laser.onRatio;
    return {
      on: t < onDur,
      warn: t >= laser.period - 0.55,
    };
  }

  update(dt) {
    this.time += dt;
    this.levelTimer += dt;
    if (this.banner.timer > 0) this.banner.timer = Math.max(0, this.banner.timer - dt);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 28);

    const lv = LEVELS[this.levelIdx];

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.94;
      pt.vy *= 0.94;
      pt.life -= dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }

    // Active balls: P1 shown ready on board, P2 active when P2 phone connected
    let targetTiltX = 0;
    let targetTiltY = 0;

    for (const ball of this.balls) {
      const pMeta = this.session.players[ball.pid];
      if (ball.pid === 1 && !pMeta.connected) continue;

      const inp = this.session.readInput(ball.pid);
      const steerX = (Math.abs(inp.gx) > 0.001 || Math.abs(inp.gy) > 0.001) ? inp.gx : inp.lx;
      const steerY = (Math.abs(inp.gx) > 0.001 || Math.abs(inp.gy) > 0.001) ? inp.gy : inp.ly;
      if (ball.pid === 0) {
        targetTiltX = steerX;
        targetTiltY = steerY;
      }

      if (ball.bumpCooldown > 0) ball.bumpCooldown -= dt;

      if (ball.falling > 0) {
        ball.falling += dt * 2.8;
        ball.vx *= 0.88;
        ball.vy *= 0.88;
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;
        if (ball.falling >= 1) {
          const sp = lv.spawns[ball.pid] || lv.spawns[0];
          ball.x = sp.x;
          ball.y = sp.y;
          ball.vx = 0;
          ball.vy = 0;
          ball.z = 0;
          ball.vz = 0;
          ball.falling = 0;
          ball.trail = [];
        }
        continue;
      }

      // Gravity acceleration from phone gyro tilt (`g`) or stick fallback (+Y up -> -Y screen)
      const accel = 980;
      const braking = inp.buttons.has('e');
      ball.vx += steerX * accel * dt;
      ball.vy += -steerY * accel * dt;

      // Damping / magnetic brake
      const drag = braking ? Math.pow(0.08, dt) : Math.pow(0.28, dt);
      ball.vx *= drag;
      ball.vy *= drag;

      // Cap speed
      const spd = Math.hypot(ball.vx, ball.vy);
      if (spd > 520) {
        ball.vx = (ball.vx / spd) * 520;
        ball.vy = (ball.vy / spd) * 520;
      }

      // Vertical hop (button 's')
      if (inp.justPressed.has('s') && ball.z <= 0.01) {
        ball.vz = 420;
        this.audio.playHop();
      }
      if (ball.z > 0 || ball.vz > 0) {
        ball.z += ball.vz * dt;
        ball.vz -= 1350 * dt;
        if (ball.z <= 0) {
          ball.z = 0;
          ball.vz = 0;
        }
      }

      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;

      // Outer border collision
      const minX = BOARD_PAD + ball.r;
      const maxX = W - BOARD_PAD - ball.r;
      const minY = BOARD_PAD + ball.r;
      const maxY = H - BOARD_PAD - ball.r;
      let bounced = false;

      if (ball.x < minX) { ball.x = minX; ball.vx = Math.abs(ball.vx) * 0.62; bounced = spd > 120; }
      if (ball.x > maxX) { ball.x = maxX; ball.vx = -Math.abs(ball.vx) * 0.62; bounced = spd > 120; }
      if (ball.y < minY) { ball.y = minY; ball.vy = Math.abs(ball.vy) * 0.62; bounced = spd > 120; }
      if (ball.y > maxY) { ball.y = maxY; ball.vy = -Math.abs(ball.vy) * 0.62; bounced = spd > 120; }

      // Interior walls collision (walls are tall — still collide while hopping)
      for (const wall of lv.walls) {
        const cx = Math.max(wall.x, Math.min(ball.x, wall.x + wall.w));
        const cy = Math.max(wall.y, Math.min(ball.y, wall.y + wall.h));
        const dx = ball.x - cx;
        const dy = ball.y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 < ball.r * ball.r) {
          const d = Math.sqrt(d2) || 0.001;
          const nx = dx / d;
          const ny = dy / d;
          ball.x = cx + nx * ball.r;
          ball.y = cy + ny * ball.r;
          const vn = ball.vx * nx + ball.vy * ny;
          if (vn < 0) {
            ball.vx -= 1.65 * vn * nx;
            ball.vy -= 1.65 * vn * ny;
            if (-vn > 110) bounced = true;
          }
        }
      }

      if (bounced && ball.bumpCooldown <= 0) {
        ball.bumpCooldown = 0.14;
        this.audio.playBump();
        this.session.rumble(ball.pid, 'tick');
        this._spawnParticles(ball.x, ball.y, pMeta.color, 6, 95);
      }

      // Neon bumpers (energetic bounce!)
      for (const b of lv.bumpers) {
        const dx = ball.x - b.x;
        const dy = ball.y - b.y;
        const dist = Math.hypot(dx, dy);
        const minDist = ball.r + b.r;
        if (dist < minDist && ball.z < 24) {
          const nx = dx / (dist || 1);
          const ny = dy / (dist || 1);
          ball.x = b.x + nx * minDist;
          ball.y = b.y + ny * minDist;
          ball.vx = nx * Math.max(360, spd * 1.15);
          ball.vy = ny * Math.max(360, spd * 1.15);
          this.shake = 5;
          this.audio.playBump();
          this.session.rumble(ball.pid, 'hit');
          this._spawnParticles(b.x + nx * b.r, b.y + ny * b.r, '#ff5a36', 14, 180);
        }
      }

      // Holes (can be jumped over when z > 12!)
      if (ball.z < 12) {
        for (const h of lv.holes) {
          const dx = h.x - ball.x;
          const dy = h.y - ball.y;
          const dist = Math.hypot(dx, dy);
          if (dist < h.r + 12) {
            // Subtle gravity lip pull
            ball.vx += (dx / (dist || 1)) * 260 * dt;
            ball.vy += (dy / (dist || 1)) * 260 * dt;
          }
          if (dist < h.r * 0.72) {
            ball.falling = 0.05;
            ball.vx = dx * 4;
            ball.vy = dy * 4;
            this.shake = 8;
            this.audio.playBoom();
            this.session.rumble(ball.pid, 'heavy');
            this._spawnParticles(h.x, h.y, '#ff5a36', 18, 130);
            break;
          }
        }
      }

      // Laser gates (can be jumped over when z > 14!)
      if (ball.falling === 0 && ball.z < 14) {
        for (const l of lv.lasers) {
          const st = this._laserActive(l);
          if (!st.on) continue;
          const d = this._pointToSegDist(ball.x, ball.y, l.x1, l.y1, l.x2, l.y2);
          if (d < ball.r + 4) {
            ball.falling = 0.05;
            this.shake = 9;
            this.audio.playBoom();
            this.session.rumble(ball.pid, 'heavy');
            this._spawnParticles(ball.x, ball.y, '#ff5a36', 22, 200);
            break;
          }
        }
      }

      // Crystals
      for (const c of this.crystals) {
        if (c.collected) continue;
        if (Math.hypot(ball.x - c.x, ball.y - c.y) < ball.r + 16) {
          c.collected = true;
          const got = this.crystals.filter((k) => k.collected).length;
          this.audio.playCrystal(got - 1);
          this.session.rumble(ball.pid, 'tick');
          this._spawnParticles(c.x, c.y, '#00e5ff', 20, 210);
          pMeta.score += 1;
          this._syncPhoneLabels(true);

          if (got === this.crystals.length) {
            const prevBest = this.bestTimes[this.levelIdx];
            if (prevBest === null || this.levelTimer < prevBest) {
              this.bestTimes[this.levelIdx] = this.levelTimer;
            }
            this.audio.playWin();
            this.session.rumble(ball.pid, 'hit');
            this.banner = {
              text: `Cleared in ${this.levelTimer.toFixed(1)}s!`,
              sub: 'Loading next labyrinth…',
              timer: 1.9,
            };
            const nextIdx = (this.levelIdx + 1) % LEVELS.length;
            setTimeout(() => this._loadLevel(nextIdx), 1800);
          }
        }
      }

      // Motion trail
      ball.trail.push({ x: ball.x, y: ball.y, z: ball.z });
      if (ball.trail.length > 16) ball.trail.shift();
    }

    // Smooth visual board tilt parallax
    this.boardTiltX += (targetTiltX - this.boardTiltX) * Math.min(1, dt * 10);
    this.boardTiltY += (targetTiltY - this.boardTiltY) * Math.min(1, dt * 10);
    this._syncPhoneLabels(false);
  }

  _pointToSegDist(px, py, x1, y1, x2, y2) {
    const vx = x2 - x1;
    const vy = y2 - y1;
    const l2 = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / l2));
    return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
  }

  render(ctx) {
    const lv = LEVELS[this.levelIdx];
    ctx.save();

    // Screen shake + subtle 2.5D tilt parallax shift
    const sx = (Math.random() - 0.5) * this.shake + this.boardTiltX * 8;
    const sy = (Math.random() - 0.5) * this.shake - this.boardTiltY * 8;
    ctx.translate(sx, sy);

    // Outer void
    ctx.fillStyle = '#070a10';
    ctx.fillRect(-20, -20, W + 40, H + 40);

    // Board base plate
    ctx.fillStyle = '#111722';
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.25)';
    ctx.lineWidth = 2;
    this._roundRect(ctx, BOARD_PAD, BOARD_PAD, W - BOARD_PAD * 2, H - BOARD_PAD * 2, 16);
    ctx.fill();
    ctx.stroke();

    // Subtle precision grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.lineWidth = 1;
    for (let x = BOARD_PAD + 40; x < W - BOARD_PAD; x += 40) {
      ctx.beginPath(); ctx.moveTo(x, BOARD_PAD); ctx.lineTo(x, H - BOARD_PAD); ctx.stroke();
    }
    for (let y = BOARD_PAD + 40; y < H - BOARD_PAD; y += 40) {
      ctx.beginPath(); ctx.moveTo(BOARD_PAD, y); ctx.lineTo(W - BOARD_PAD, y); ctx.stroke();
    }

    // Dynamic shadow vector opposite tilt
    const shX = -this.boardTiltX * 12 + 4;
    const shY = this.boardTiltY * 12 + 6;

    // Holes (deep dark void wells)
    for (const h of lv.holes) {
      const grad = ctx.createRadialGradient(h.x, h.y, 4, h.x, h.y, h.r + 6);
      grad.addColorStop(0, '#020305');
      grad.addColorStop(0.75, '#07090e');
      grad.addColorStop(1, 'rgba(255, 90, 54, 0.35)');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255, 90, 54, 0.5)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Laser gates
    for (const l of lv.lasers) {
      const st = this._laserActive(l);
      // Emitter nodes
      ctx.fillStyle = '#334155';
      ctx.beginPath(); ctx.arc(l.x1, l.y1, 6, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(l.x2, l.y2, 6, 0, Math.PI * 2); ctx.fill();

      if (st.on) {
        ctx.save();
        ctx.strokeStyle = '#ff3b30';
        ctx.shadowColor = '#ff3b30';
        ctx.shadowBlur = 16;
        ctx.lineWidth = 4.5;
        ctx.beginPath(); ctx.moveTo(l.x1, l.y1); ctx.lineTo(l.x2, l.y2); ctx.stroke();
        ctx.strokeStyle = '#ffd6d1';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      } else if (st.warn) {
        ctx.strokeStyle = 'rgba(255, 90, 54, 0.45)';
        ctx.setLineDash([6, 6]);
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(l.x1, l.y1); ctx.lineTo(l.x2, l.y2); ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Walls + dynamic shadows
    for (const wall of lv.walls) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      this._roundRect(ctx, wall.x + shX, wall.y + shY, wall.w, wall.h, 6);
      ctx.fill();

      const wg = ctx.createLinearGradient(wall.x, wall.y, wall.x + wall.w, wall.y + wall.h);
      wg.addColorStop(0, '#2a3548');
      wg.addColorStop(1, '#18202e');
      ctx.fillStyle = wg;
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.35)';
      ctx.lineWidth = 1.5;
      this._roundRect(ctx, wall.x, wall.y, wall.w, wall.h, 6);
      ctx.fill();
      ctx.stroke();
    }

    // Neon bumpers
    for (const b of lv.bumpers) {
      ctx.save();
      ctx.fillStyle = '#25141a';
      ctx.strokeStyle = '#ff5a36';
      ctx.shadowColor = '#ff5a36';
      ctx.shadowBlur = 12;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ff8569';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.38, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // Collectible crystals
    for (const c of this.crystals) {
      if (c.collected) continue;
      const bob = Math.sin(this.time * 4 + c.pulse) * 3;
      ctx.save();
      ctx.translate(c.x, c.y + bob);
      ctx.rotate(this.time * 1.4 + c.pulse);
      ctx.fillStyle = '#00e5ff';
      ctx.shadowColor = '#00e5ff';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.moveTo(0, -13);
      ctx.lineTo(10, 0);
      ctx.lineTo(0, 13);
      ctx.lineTo(-10, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e0fbff';
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(4.5, 0);
      ctx.lineTo(0, 6);
      ctx.lineTo(-4.5, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Particles
    for (const pt of this.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Marbles
    for (const ball of this.balls) {
      const pMeta = this.session.players[ball.pid];
      if (ball.pid === 1 && !pMeta.connected) continue;

      const scale = ball.falling > 0 ? Math.max(0.05, 1 - ball.falling) : (1 + ball.z * 0.008);

      // Trail
      for (let i = 0; i < ball.trail.length; i++) {
        const tr = ball.trail[i];
        const frac = (i + 1) / ball.trail.length;
        ctx.fillStyle = pMeta.color;
        ctx.globalAlpha = frac * 0.22 * (ball.falling > 0 ? 0.3 : 1);
        ctx.beginPath(); ctx.arc(tr.x, tr.y - tr.z * 0.45, ball.r * frac * 0.72, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Ground drop shadow
      if (ball.falling === 0) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.beginPath();
        ctx.ellipse(ball.x + shX * 0.7, ball.y + shY * 0.7 + 4, ball.r * (1 - ball.z * 0.003), ball.r * 0.85, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Metallic neon sphere
      const drawY = ball.y - ball.z * 0.5;
      const drawR = ball.r * scale;
      ctx.save();
      ctx.shadowColor = pMeta.color;
      ctx.shadowBlur = 16;
      const bg = ctx.createRadialGradient(ball.x - drawR * 0.35, drawY - drawR * 0.35, drawR * 0.12, ball.x, drawY, drawR);
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(0.35, pMeta.color);
      bg.addColorStop(1, '#091420');
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.arc(ball.x, drawY, drawR, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    ctx.restore();

    // Crisp HUD overlay
    const got = this.crystals.filter((c) => c.collected).length;
    ctx.fillStyle = 'rgba(8, 11, 16, 0.75)';
    this._roundRect(ctx, 18, 10, 320, 26, 8);
    ctx.fill();
    ctx.font = '600 13px "Space Grotesk", sans-serif';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(`${lv.name}   ·   Crystals ${got}/${this.crystals.length}   ·   ${this.levelTimer.toFixed(1)}s`, 28, 28);

    // Subtle live tilt vector indicator (top-right corner)
    ctx.fillStyle = 'rgba(8, 11, 16, 0.75)';
    this._roundRect(ctx, W - 150, 10, 132, 26, 8);
    ctx.fill();
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 12px "JetBrains Mono", monospace';
    ctx.fillText(`TILT ${this.boardTiltX >= 0 ? '+' : ''}${this.boardTiltX.toFixed(2)}, ${this.boardTiltY >= 0 ? '+' : ''}${this.boardTiltY.toFixed(2)}`, W - 142, 27);

    // Bottom key instructions bar
    ctx.save();
    ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
    ctx.font = '500 12px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Tilt Gyro / Stick Roll  ·  Hop  ·  Brake  ·  Restart', W / 2, H - 15);
    ctx.restore();

    // Center level/clear banner
    if (this.banner.timer > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, this.banner.timer * 1.4);
      ctx.fillStyle = 'rgba(8, 11, 16, 0.84)';
      this._roundRect(ctx, W / 2 - 210, H / 2 - 42, 420, 84, 14);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 24px "Space Grotesk", sans-serif';
      ctx.fillText(this.banner.text, W / 2, H / 2 - 4);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 14px "Space Grotesk", sans-serif';
      ctx.fillText(this.banner.sub, W / 2, H / 2 + 22);
      ctx.restore();
    }
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}
