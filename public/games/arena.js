/**
 * Game 2: Couch Bumper Arena (1-4 Players + smart AI bots when solo)
 * Showcases: Drop-in multi-phone QR play, twin-stick or mini controls, turbo ram dash (s),
 * repulsor pulse blaster (e), hitstop + screen shake, and per-player hit/explosion rumble.
 */

const W = 960;
const H = 540;
const CX = W / 2;
const CY = H / 2 - 8;
const MAX_R = 238;
const MIN_R = 112;
const DASH_CD = 1.25;

export class BumperArenaGame {
  constructor(session, audio) {
    this.session = session;
    this.audio = audio;
    this.time = 0;
    this.arenaR = MAX_R;
    this.hitstop = 0;
    this.shake = 0;
    this.particles = [];
    this.pulses = [];
    this.orbs = [];
    this.stars = Array.from({ length: 70 }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      r: 0.7 + Math.random() * 1.5,
      a: 0.15 + Math.random() * 0.45,
    }));
    this.banner = { text: '', sub: '', timer: 0 };
    this.countdown = 0;
    this.lastCountNum = 4;
    this.attractMode = false;
    this.roundOverTimer = 0;
    this.wins = [0, 0, 0, 0];
    this.ships = [];
    this._startRound();
  }

  getMeta() {
    return {
      id: 'arena',
      title: 'Couch Bumper Arena',
      layout: 'xbox',
      left: ['stick'],
      right: ['face', 'stick'],
      buttons: { s: 'Dash', e: 'Fire', '+': 'Restart' },
      dpad: 8,
      labelPrefix: 'Arena',
      controls: 'Left Stick Drift · Right Stick Aim · Dash · Fire · Restart',
    };
  }

  _hasRealPlayers() {
    return this.session.connectedCount() > 0;
  }

  _startRound({ resetWins = false } = {}) {
    if (resetWins) this.wins = [0, 0, 0, 0];
    this.arenaR = MAX_R;
    this.pulses = [];
    this.orbs = [];
    this.roundOverTimer = 0;

    const phoneCount = this.session.connectedCount();
    const hasHuman = this._hasRealPlayers();
    this.attractMode = !hasHuman;

    const totalActive = Math.max(3, phoneCount);
    this.ships = [0, 1, 2, 3].map((id) => {
      const meta = this.session.players[id];
      const isHumanSlot = meta.connected;
      const isBot = !isHumanSlot && id < totalActive;
      const active = isHumanSlot || isBot;
      const ang = (id / 4) * Math.PI * 2 + Math.PI * 0.25;
      const spawnDist = 142;
      return {
        id,
        name: isBot ? `BOT ${id + 1}` : meta.name,
        color: meta.color,
        isBot,
        active,
        alive: active,
        x: CX + Math.cos(ang) * spawnDist,
        y: CY + Math.sin(ang) * spawnDist,
        vx: 0,
        vy: 0,
        angle: ang + Math.PI,
        r: 16,
        dashCd: 0,
        dashTime: 0,
        dashReadyFlash: 0,
        fireCd: 0,
        fallScale: 1,
        lastHitBy: -1,
        aiTimer: Math.random() * 1.2,
      };
    });

    if (this.attractMode) {
      this.countdown = 0;
      this.lastCountNum = 4;
      this.banner = { text: '', sub: '', timer: 0 };
    } else {
      // 3-2-1 countdown before action begins so human players can spot their ship and prepare
      this.countdown = 2.55;
      this.lastCountNum = 4;
      this.banner = { text: '3', sub: 'Get ready!', timer: 0.9 };
    }
  }

  _spawnSparks(x, y, color, count = 18, speed = 240) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.85);
      this.particles.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: 0.25 + Math.random() * 0.35,
        maxLife: 0.6,
        size: 2 + Math.random() * 3.5,
        color,
      });
    }
  }

  _botInput(ship, dt) {
    ship.aiTimer -= dt;
    const distFromCenter = Math.hypot(ship.x - CX, ship.y - CY);
    let tx = CX;
    let ty = CY;

    // If near edge, strongly steer back to center
    let target = null;
    if (distFromCenter < this.arenaR * 0.72) {
      let bestD = Infinity;
      for (const other of this.ships) {
        if (!other.alive || other.id === ship.id) continue;
        const d = Math.hypot(other.x - ship.x, other.y - ship.y);
        if (d < bestD) { bestD = d; target = other; }
      }
      if (target) {
        tx = target.x;
        ty = target.y;
      }
    }

    const dx = tx - ship.x;
    const dy = ty - ship.y;
    const d = Math.hypot(dx, dy) || 1;
    const botScale = distFromCenter > this.arenaR * 0.72 ? 0.72 : 0.55;
    const lx = (dx / d) * botScale;
    const ly = (-dy / d) * botScale; // +Y up convention
    const justPressed = new Set();

    if (target && d < 120 && ship.dashCd <= 0 && distFromCenter < this.arenaR * 0.6 && Math.random() < dt * 0.6) {
      justPressed.add('s');
    } else if (target && d < 220 && ship.fireCd <= 0 && Math.random() < dt * 0.45) {
      justPressed.add('e');
    }
    return { lx, ly, rx: dx / d, ry: -dy / d, justPressed, buttons: new Set() };
  }

  update(dt) {
    this.time += dt;
    if (this.banner.timer > 0) this.banner.timer = Math.max(0, this.banner.timer - dt);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 32);

    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - dt);
      return;
    }

    // Transition immediately out of bot attract mode when a phone connects
    if (this.attractMode && this._hasRealPlayers()) {
      this._startRound({ resetWins: true });
      return;
    }

    // Drop-in live player replacement (if another phone connects during a live match)
    if (!this.attractMode) {
      for (const ship of this.ships) {
        const p = this.session.players[ship.id];
        if (p.connected && (ship.isBot || !ship.active)) {
          ship.isBot = false;
          ship.name = p.name;
          ship.active = true;
          if (!ship.alive && this.roundOverTimer === 0) {
            ship.alive = true;
            ship.fallScale = 1;
            ship.x = CX + (Math.random() - 0.5) * 90;
            ship.y = CY + (Math.random() - 0.5) * 90;
            ship.vx = 0; ship.vy = 0;
          }
        }
      }
    }

    // Update particles & pulses
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt; pt.y += pt.vy * dt;
      pt.vx *= 0.92; pt.vy *= 0.92;
      pt.life -= dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const pl = this.pulses[i];
      pl.r += 280 * dt;
      pl.life -= dt;
      if (pl.life <= 0) this.pulses.splice(i, 1);
    }

    // 3 / 2 / 1 countdown before live round starts
    if (this.countdown > 0) {
      this.countdown = Math.max(0, this.countdown - dt);
      const num = Math.ceil(this.countdown / 0.85);
      if (num < this.lastCountNum && num >= 1) {
        this.lastCountNum = num;
        this.audio.playBeep(false);
        this.banner = { text: `${num}`, sub: 'Get ready!', timer: 0.9 };
      }
      if (this.countdown === 0) {
        this.audio.playBeep(true);
        this.banner = { text: 'GO!', sub: 'Knock rivals off the ring!', timer: 0.7 };
      }
      // Consume any buffered button presses during countdown so players don't misfire on GO
      for (const ship of this.ships) {
        if (ship.active && !ship.isBot) this.session.readInput(ship.id);
      }
      return;
    }

    // Shrink arena steadily (relaxed pace for good reaction time)
    if (this.roundOverTimer === 0) {
      this.arenaR = Math.max(MIN_R, this.arenaR - dt * 2.8);
    }

    // Update ships
    for (const ship of this.ships) {
      if (!ship.active) continue;
      if (!ship.alive) {
        if (ship.fallScale > 0) {
          ship.fallScale = Math.max(0, ship.fallScale - dt * 2.2);
          ship.x += ship.vx * dt * 0.5;
          ship.y += ship.vy * dt * 0.5;
        }
        continue;
      }

      if (ship.dashCd > 0) {
        ship.dashCd = Math.max(0, ship.dashCd - dt);
        if (ship.dashCd === 0) ship.dashReadyFlash = 0.28;
      }
      if (ship.dashReadyFlash > 0) ship.dashReadyFlash = Math.max(0, ship.dashReadyFlash - dt);
      if (ship.dashTime > 0) ship.dashTime = Math.max(0, ship.dashTime - dt);
      if (ship.fireCd > 0) ship.fireCd = Math.max(0, ship.fireCd - dt);

      const inp = ship.isBot ? this._botInput(ship, dt) : this.session.readInput(ship.id);

      // Thrust physics (halved acceleration for fair, controllable positioning)
      const thrust = 250;
      ship.vx += inp.lx * thrust * dt;
      ship.vy += -inp.ly * thrust * dt;

      // Aim angle: Right stick if deflected, else follow movement direction
      if (Math.hypot(inp.rx, inp.ry) > 0.2) {
        ship.angle = Math.atan2(-inp.ry, inp.rx);
      } else if (Math.hypot(inp.lx, inp.ly) > 0.2) {
        ship.angle = Math.atan2(-inp.ly, inp.lx);
      }

      // Turbo Ram Dash (s)
      if (inp.justPressed.has('s') && ship.dashCd <= 0) {
        ship.dashCd = DASH_CD;
        ship.dashTime = 0.22;
        const dirX = Math.cos(ship.angle);
        const dirY = Math.sin(ship.angle);
        ship.vx = dirX * 270;
        ship.vy = dirY * 270;
        if (!this.attractMode) this.audio.playDash();
        this.pulses.push({ x: ship.x, y: ship.y, r: 14, life: 0.25, maxLife: 0.25, color: ship.color });
        this._spawnSparks(ship.x - dirX * 12, ship.y - dirY * 12, ship.color, 12, 140);
      }

      // Pulse Blaster (e)
      if (inp.justPressed.has('e') && ship.fireCd <= 0) {
        ship.fireCd = 0.72;
        const dx = Math.cos(ship.angle);
        const dy = Math.sin(ship.angle);
        this.orbs.push({
          owner: ship.id,
          color: ship.color,
          x: ship.x + dx * (ship.r + 7),
          y: ship.y + dy * (ship.r + 7),
          vx: dx * 380,
          vy: dy * 380,
          r: 6,
          life: 1.35,
        });
        ship.vx -= dx * 45; // Subtle recoil
        ship.vy -= dy * 45;
        if (!this.attractMode) this.audio.playLaser();
      }

      // Hover friction
      const drag = ship.dashTime > 0 ? Math.pow(0.4, dt) : Math.pow(0.11, dt);
      ship.vx *= drag;
      ship.vy *= drag;
      ship.x += ship.vx * dt;
      ship.y += ship.vy * dt;

      // Engine exhaust particles
      if (Math.hypot(inp.lx, inp.ly) > 0.35 && Math.random() < 0.45) {
        this.particles.push({
          x: ship.x - Math.cos(ship.angle) * 16,
          y: ship.y - Math.sin(ship.angle) * 16,
          vx: -Math.cos(ship.angle) * 80 + (Math.random() - 0.5) * 30,
          vy: -Math.sin(ship.angle) * 80 + (Math.random() - 0.5) * 30,
          life: 0.2,
          maxLife: 0.2,
          size: 3,
          color: ship.color,
        });
      }

      // Check ring-out!
      const dist = Math.hypot(ship.x - CX, ship.y - CY);
      if (dist > this.arenaR + ship.r * 0.45) {
        ship.alive = false;
        this.shake = this.attractMode ? 5 : 12;
        if (!this.attractMode) this.audio.playBoom();
        if (!ship.isBot) {
          this.session.rumble(ship.id, 'boom');
          this.session.setLabel(ship.id, `${ship.name} · Knocked out!`);
        }
        if (ship.lastHitBy >= 0 && !this.ships[ship.lastHitBy].isBot) {
          this.session.players[ship.lastHitBy].score += 1;
          this.session.rumble(ship.lastHitBy, 'hit');
        }
        this._spawnSparks(ship.x, ship.y, ship.color, 28, 260);
      }
    }

    // Ship-to-ship elastic bumper collisions
    for (let i = 0; i < this.ships.length; i++) {
      const a = this.ships[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.ships.length; j++) {
        const b = this.ships[j];
        if (!b.alive) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minDist = a.r + b.r;
        if (dist < minDist) {
          const nx = dx / (dist || 1);
          const ny = dy / (dist || 1);
          const overlap = minDist - dist;
          a.x -= nx * overlap * 0.5;
          a.y -= ny * overlap * 0.5;
          b.x += nx * overlap * 0.5;
          b.y += ny * overlap * 0.5;

          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const velAlongNormal = rvx * nx + rvy * ny;
          if (velAlongNormal < 0) {
            const boostA = a.dashTime > 0 ? 1.65 : 1.1;
            const boostB = b.dashTime > 0 ? 1.65 : 1.1;
            const imp = -velAlongNormal;
            a.vx -= nx * Math.max(90, imp * boostB);
            a.vy -= ny * Math.max(90, imp * boostB);
            b.vx += nx * Math.max(90, imp * boostA);
            b.vy += ny * Math.max(90, imp * boostA);
            a.lastHitBy = b.id;
            b.lastHitBy = a.id;

            this.hitstop = this.attractMode ? 0 : 0.032;
            this.shake = this.attractMode ? 3 : 7;
            if (!this.attractMode) this.audio.playBump();
            if (!a.isBot) this.session.rumble(a.id, 'hit');
            if (!b.isBot) this.session.rumble(b.id, 'hit');
            this._spawnSparks((a.x + b.x) / 2, (a.y + b.y) / 2, '#ffffff', 16, 220);
          }
        }
      }
    }

    // Orbs update & knockback hits
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.life -= dt;
      let hit = false;
      for (const s of this.ships) {
        if (!s.alive || s.id === o.owner) continue;
        if (Math.hypot(s.x - o.x, s.y - o.y) < s.r + o.r) {
          const sp = Math.hypot(o.vx, o.vy) || 1;
          s.vx += (o.vx / sp) * 165;
          s.vy += (o.vy / sp) * 165;
          s.lastHitBy = o.owner;
          this.shake = this.attractMode ? 2 : 5;
          if (!this.attractMode) this.audio.playBump();
          if (!s.isBot) this.session.rumble(s.id, 'hit');
          this._spawnSparks(o.x, o.y, o.color, 14, 180);
          hit = true;
          break;
        }
      }
      if (hit || o.life <= 0) this.orbs.splice(i, 1);
    }

    // Check round winner
    const alive = this.ships.filter((s) => s.active && s.alive);
    if (alive.length <= 1 && this.roundOverTimer === 0) {
      this.roundOverTimer = this.attractMode ? 1.8 : 2.6;
      if (this.attractMode) {
        // Keep bots battling cleanly in background without cluttering wins
      } else if (alive.length === 1) {
        const w = alive[0];
        this.wins[w.id] += 1;
        this.audio.playWin();
        if (!w.isBot) {
          this.session.players[w.id].score = this.wins[w.id];
          this.session.rumble(w.id, 'hit');
          this.session.setLabel(w.id, `${w.name} · Winner (${this.wins[w.id]})`);
        }
        this.banner = { text: `${w.name} WINS!`, sub: 'Next round starting…', timer: 2.4 };
      } else {
        this.banner = { text: 'DOUBLE KO!', sub: 'Next round starting…', timer: 2.4 };
      }
    }

    if (this.roundOverTimer > 0) {
      this.roundOverTimer -= dt;
      if (this.roundOverTimer <= 0) this._startRound();
    }
  }

  render(ctx) {
    ctx.save();
    ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);

    // Deep space background + starfield
    ctx.fillStyle = '#060910';
    ctx.fillRect(-20, -20, W + 40, H + 40);
    for (const st of this.stars) {
      ctx.fillStyle = `rgba(226, 232, 240, ${st.a})`;
      ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2); ctx.fill();
    }

    // Outer original boundary ghost ring
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.setLineDash([6, 8]);
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(CX, CY, MAX_R, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);

    // Active shrinking platform
    const danger = this.arenaR < 155;
    const platGrad = ctx.createRadialGradient(CX, CY, 10, CX, CY, this.arenaR);
    platGrad.addColorStop(0, '#172030');
    platGrad.addColorStop(0.84, '#0f1623');
    platGrad.addColorStop(1, danger ? 'rgba(255, 90, 54, 0.35)' : 'rgba(0, 229, 255, 0.2)');
    ctx.fillStyle = platGrad;
    ctx.beginPath(); ctx.arc(CX, CY, this.arenaR, 0, Math.PI * 2); ctx.fill();

    // Inner concentric deck rings
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    for (const frac of [0.35, 0.68]) {
      ctx.beginPath(); ctx.arc(CX, CY, this.arenaR * frac, 0, Math.PI * 2); ctx.stroke();
    }

    // Glowing arena edge
    ctx.save();
    const edgeColor = danger ? '#ff5a36' : '#00e5ff';
    ctx.strokeStyle = edgeColor;
    ctx.shadowColor = edgeColor;
    ctx.shadowBlur = 18;
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(CX, CY, this.arenaR, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();

    // Shockwave pulses
    for (const pl of this.pulses) {
      ctx.strokeStyle = pl.color;
      ctx.globalAlpha = pl.life / pl.maxLife;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(pl.x, pl.y, pl.r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Orbs
    for (const o of this.orbs) {
      ctx.save();
      ctx.fillStyle = o.color;
      ctx.shadowColor = o.color;
      ctx.shadowBlur = 14;
      ctx.beginPath(); ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(o.x, o.y, o.r * 0.45, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // Particles
    for (const pt of this.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Ships
    for (const s of this.ships) {
      if (!s.active || s.fallScale <= 0) continue;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.scale(s.fallScale, s.fallScale);

      // Pulsing spotlight ring around human players during 3-2-1 countdown so you spot your ship fast
      if (this.countdown > 0 && !s.isBot && s.alive) {
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 10);
        ctx.strokeStyle = s.color;
        ctx.globalAlpha = 0.35 + pulse * 0.55;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, s.r + 10 + pulse * 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Hover bumper body + built-in circular dash cooldown indicator on the ship's outer ring
      ctx.fillStyle = '#111827';
      ctx.beginPath();
      ctx.arc(0, 0, s.r, 0, Math.PI * 2);
      ctx.fill();

      if (s.dashCd > 0 && s.alive) {
        const pct = Math.max(0, Math.min(1, 1 - s.dashCd / DASH_CD));
        // Dimmed base ring while dash is recharging
        ctx.save();
        ctx.globalAlpha = 0.26;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(0, 0, s.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        // Crisp clockwise recharge progress arc around the ship's circle
        if (pct > 0.01) {
          ctx.save();
          ctx.strokeStyle = '#f8fafc';
          ctx.shadowColor = '#ffffff';
          ctx.shadowBlur = 8;
          ctx.lineWidth = 3.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(0, 0, s.r, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      } else {
        // Full glowing ring when dash is ready
        ctx.save();
        ctx.shadowColor = s.color;
        ctx.shadowBlur = s.dashTime > 0 ? 24 : 14;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(0, 0, s.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Quick expanding pop ring the instant dash finishes recharging
      if (s.dashReadyFlash > 0 && s.alive) {
        const t = 1 - s.dashReadyFlash / 0.28;
        ctx.save();
        ctx.strokeStyle = s.color;
        ctx.globalAlpha = (1 - t) * 0.85;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, s.r + 2 + t * 11, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Forward directional chevron / cannon nose
      ctx.rotate(s.angle);
      ctx.shadowColor = s.color;
      ctx.shadowBlur = s.dashTime > 0 ? 20 : 10;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.moveTo(s.r + 5, 0);
      ctx.lineTo(4, -9);
      ctx.lineTo(8, 0);
      ctx.lineTo(4, 9);
      ctx.closePath();
      ctx.fill();

      // Inner cockpit core
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath(); ctx.arc(-3, 0, 5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      // Player label tag
      if (s.alive) {
        ctx.font = '700 11px "Space Grotesk", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = s.color;
        ctx.fillText(s.name, s.x, s.y - s.r - 9);
      }
    }

    ctx.restore();

    // Top scoreboard strip (hidden during bot-only attract mode)
    if (!this.attractMode) {
      ctx.font = '600 13px "Space Grotesk", sans-serif';
      let xOff = 18;
      for (const s of this.ships) {
        if (!s.active) continue;
        ctx.fillStyle = 'rgba(8, 11, 16, 0.78)';
        ctx.fillRect(xOff, 12, 92, 26);
        ctx.fillStyle = s.color;
        ctx.fillRect(xOff, 12, 4, 26);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#f1f5f9';
        ctx.fillText(`${s.name}: ${this.wins[s.id]}`, xOff + 12, 29);
        xOff += 100;
      }
    }

    // Bottom key instructions bar
    ctx.save();
    ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
    ctx.font = '500 12px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Left Stick Drift  ·  Right Stick Aim  ·  Dash  ·  Fire  ·  Restart', CX, H - 15);
    ctx.restore();

    // Waiting for players overlay while bots play in attract mode
    if (this.attractMode) {
      ctx.save();
      ctx.fillStyle = 'rgba(8, 11, 16, 0.82)';
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(CX - 175, 14, 350, 56, 12);
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 18px "Space Grotesk", sans-serif';
      ctx.fillText('Waiting for players…', CX, 38);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 12px "Space Grotesk", sans-serif';
      ctx.fillText('Scan a QR code with your phone to join', CX, 57);
      ctx.restore();
    }

    // Center banner (countdown 3/2/1/GO or round winner)
    if (!this.attractMode && this.banner.timer > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, this.banner.timer * 1.6);
      const isCount = this.countdown > 0;
      const bw = isCount ? 210 : 380;
      const bh = isCount ? 92 : 80;
      ctx.fillStyle = 'rgba(8, 11, 16, 0.86)';
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(CX - bw / 2, CY - bh / 2, bw, bh, 14);
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f8fafc';
      ctx.font = isCount ? '700 44px "Space Grotesk", sans-serif' : '700 24px "Space Grotesk", sans-serif';
      ctx.fillText(this.banner.text, CX, isCount ? CY + 8 : CY - 3);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 14px "Space Grotesk", sans-serif';
      ctx.fillText(this.banner.sub, CX, isCount ? CY + 32 : CY + 22);
      ctx.restore();
    }
  }
}
