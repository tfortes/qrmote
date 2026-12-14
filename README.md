# QRmote

**Scan a code. Play from any phone.**

QRmote is an open-source, zero-install mobile web game controller over MQTT-over-WSS. Any game (web, desktop, Unity, Godot, Python, C++, Rust, or hardware) can render a compact QR code pointing to `https://qrmote.web.app/c?t=<topic>` and receive low-latency phone gamepad, touchpad, trackball, scroll wheel, and gyroscope inputs with zero backend or signaling server.

- **Live site:** https://qrmote.web.app
- **4 playable arcade demos:** https://qrmote.web.app/play
- **Live test host & custom `/cmd` builder:** https://qrmote.web.app/test
- **Protocol specification:** https://qrmote.web.app/spec
- **AI-agent integration spec:** https://qrmote.web.app/llms.txt

---

## Highlights

- **Zero install, tiny payload:** `/c` is a single static page (~38 KB Brotli with `mqtt-ws.js`) with zero external JS, font, or image dependencies.
- **9 default layouts + custom `/cmd` composition:** `ps`, `xbox`, `switch`, `retro`, `mini`, `trackball`, `gyro`, `wheel`, and `trackpad` — or declare exact `left`, `center`, and `right` widgets and custom button labels/icons live over `<topic>/cmd`.
- **Independent input streams:** Analog sticks (`l`, `r`), single-character positional buttons (`n`, `e`, `s`, `w`, `u`, `d`, `l`, `r`, `1`–`4`, `-`, `+`), 1–2 finger touchpad (`tp`), 3D inertial trackball (`tb`), milled scroll drums with local detent haptics (`wh`, `wv`), and 3-axis rate / 2-axis tilt gyro (`g`).
- **Single-QR multiplayer & collision guard:** Every `/input` packet carries a per-tab `id` (`"k7p2"`), and `/cmd` supports `"to"` targeting, in-place `"topic"` redirects (auto-assigning P1–P4 from one lobby QR code), `"kick"`, and modal `"prompt"` takeover confirmations.
- **Haptics & liveness:** Android `navigator.vibrate()` with iOS screen-edge flash + subtle Web Audio thump fallback, plus a 600 ms idle heartbeat so games detect dropped phones cleanly.

---

## Quick Start (Browser / JavaScript)

```js
import { MqttWssClient } from 'https://qrmote.web.app/mqtt-ws.js';

const BROKER = 'wss://broker.hivemq.com:8884/mqtt';
const topic  = `mygame-v1/${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
const qrUrl  = `https://qrmote.web.app/c?t=${topic}`;

const input = { lx: 0, ly: 0, rx: 0, ry: 0, buttons: new Set(), connected: false, ownerId: null };
let lastMsgAt = 0;

const sendCmd = (patch) => client.publish(`${topic}/cmd`, JSON.stringify(patch));

const client = new MqttWssClient({
  brokerUrl: BROKER,
  clientIdPrefix: 'game_',
  onMessage: (_t, raw) => {
    if (raw.length > 2048) return;
    const msg = JSON.parse(raw);
    const id = typeof msg.id === 'string' && /^[a-zA-Z0-9_-]{1,16}$/.test(msg.id) ? msg.id : null;
    if (input.connected && input.ownerId && id && id !== input.ownerId) {
      sendCmd({ to: id, kick: 'Controller slot is already in use' });
      return;
    }
    const wasConnected = input.connected;
    if (id) input.ownerId = id;
    input.lx = Math.max(-1, Math.min(1, Number(msg.l?.[0]) || 0));
    input.ly = Math.max(-1, Math.min(1, Number(msg.l?.[1]) || 0));
    input.rx = Math.max(-1, Math.min(1, Number(msg.r?.[0]) || 0));
    input.ry = Math.max(-1, Math.min(1, Number(msg.r?.[1]) || 0));
    input.buttons = new Set(Array.isArray(msg.b) ? msg.b.slice(0, 32) : []);
    input.connected = true;
    lastMsgAt = performance.now();

    if (!wasConnected || msg.hello) {
      sendCmd({ layout: 'mini', dpad: 8, label: 'MyGame', color: '#00e5ff' });
    }
  },
});

client.subscribe(`${topic}/input`);
client.connect();

setInterval(() => {
  if (input.connected && performance.now() - lastMsgAt > 1500) {
    input.lx = input.ly = input.rx = input.ry = 0;
    input.buttons.clear();
    input.connected = false;
    input.ownerId = null;
  }
}, 250);
```

See [public/llms.txt](public/llms.txt) or https://qrmote.web.app/spec for the full wire protocol, JSON schemas, Python starter, and single-QR multiplayer guide.

---

## Project Structure

```text
public/
  c.html                # Standalone mobile web controller (/c)
  mqtt-ws.js            # Zero-dependency MQTT 3.1.1 over WebSocket client
  index.html            # Overview landing page & interactive layout carousel
  play.html             # 4-game arcade with single-QR P1–P4 auto-assignment
  test.html             # Live test workbench & custom /cmd layout builder
  spec.html             # Human-readable protocol specification
  llms.txt              # Machine-readable Markdown spec for AI coding agents
  styles.css            # Shared dark hardware design system
  404.html              # Branded 404 page
  games/                # Shared session manager + 4 Canvas/3D arcade demos
  assets/               # Logo, hero/lifestyle photography, and 3D layout renders
render-assets/          # Headless screenshot capture + Blender studio render pipeline
firebase.json           # Firebase Hosting clean URLs, CORS, and caching headers
```

---

## Local Development & Deployment

No build step is required — everything in `public/` is pure static HTML, CSS, and ES modules.

```bash
# Serve locally (e.g. via Firebase Hosting emulator or any static HTTP server)
npx firebase-tools@latest serve --only hosting

# Deploy to Firebase Hosting
npx firebase-tools@latest deploy --only hosting
```

---

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
