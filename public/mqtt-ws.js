/**
 * Minimal MQTT 3.1.1 over WebSocket ("mqtt" subprotocol) client for QRmote.
 * - Protocol level 4, Clean Session (0x02), 25 s keepalive
 * - Client ID: webpad_<8 lowercase hex> (customizable prefix)
 * - QoS 0 publish & subscribe
 * - PINGREQ (0xC0 0x00) every 15 s
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function randomHex(bytes = 4) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

function encodeRemainingLength(len) {
  const out = [];
  do {
    let digit = len % 128;
    len = Math.floor(len / 128);
    if (len > 0) digit |= 0x80;
    out.push(digit);
  } while (len > 0);
  return out;
}

function encodeUtf8String(str) {
  const bytes = textEncoder.encode(str);
  const out = new Uint8Array(2 + bytes.length);
  out[0] = (bytes.length >> 8) & 0xff;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

function concatBytes(chunks) {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function buildConnectPacket(clientId, keepaliveSec = 25) {
  const protocolName = encodeUtf8String('MQTT');
  const varHeader = new Uint8Array([
    ...protocolName,
    0x04, // Protocol level 4 (MQTT 3.1.1)
    0x02, // Connect flags: Clean Session = 1
    (keepaliveSec >> 8) & 0xff,
    keepaliveSec & 0xff,
  ]);
  const payload = encodeUtf8String(clientId);
  const remLen = encodeRemainingLength(varHeader.length + payload.length);
  return concatBytes([new Uint8Array([0x10, ...remLen]), varHeader, payload]);
}

function buildSubscribePacket(packetId, topic) {
  const topicBytes = encodeUtf8String(topic);
  const body = concatBytes([
    new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]),
    topicBytes,
    new Uint8Array([0x00]), // QoS 0
  ]);
  const remLen = encodeRemainingLength(body.length);
  return concatBytes([new Uint8Array([0x82, ...remLen]), body]);
}

function buildUnsubscribePacket(packetId, topic) {
  const topicBytes = encodeUtf8String(topic);
  const body = concatBytes([
    new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]),
    topicBytes,
  ]);
  const remLen = encodeRemainingLength(body.length);
  return concatBytes([new Uint8Array([0xa2, ...remLen]), body]);
}

function buildPublishPacket(topic, payloadText) {
  const topicBytes = encodeUtf8String(topic);
  const payloadBytes = textEncoder.encode(payloadText);
  const remLen = encodeRemainingLength(topicBytes.length + payloadBytes.length);
  return concatBytes([new Uint8Array([0x30, ...remLen]), topicBytes, payloadBytes]);
}

const PACKET_PINGREQ = new Uint8Array([0xc0, 0x00]);
const PACKET_DISCONNECT = new Uint8Array([0xe0, 0x00]);

export class MqttWssClient {
  constructor({
    brokerUrl = 'wss://broker.hivemq.com:8884/mqtt',
    clientIdPrefix = 'webpad_',
    keepaliveSec = 25,
    pingIntervalMs = 15000,
    maxPacketBytes = 8192,
    maxRxBufferBytes = 32768,
    onStateChange = () => {},
    onMessage = () => {},
  } = {}) {
    this.brokerUrl = resolveBroker(brokerUrl);
    this.clientId = `${clientIdPrefix}${randomHex(4)}`;
    this.keepaliveSec = keepaliveSec;
    this.pingIntervalMs = pingIntervalMs;
    this.maxPacketBytes = Math.max(1024, Number(maxPacketBytes) || 8192);
    this.maxRxBufferBytes = Math.max(this.maxPacketBytes * 2, Number(maxRxBufferBytes) || 32768);
    this.onStateChange = onStateChange;
    this.onMessage = onMessage;

    this.ws = null;
    this.state = 'disconnected'; // disconnected | connecting | connected | reconnecting
    this.subscriptions = new Set();
    this.nextPacketId = 1;
    this.pingTimer = null;
    this.reconnectTimer = null;
    this._subackTimer = null;
    this._pendingSubacks = 0;
    this._subackCallbacks = new Map();
    this.reconnectAttempt = 0;
    this.manualClose = false;
    this.rxBuffer = new Uint8Array(0);
  }

  setState(next, detail = '') {
    this.state = next;
    this.onStateChange(next, detail);
  }

  connect() {
    this.manualClose = false;
    this._clearTimers();
    if (this.ws) {
      try { this.ws.close(); } catch {}
      this.ws = null;
    }

    this.setState(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');
    let ws;
    try {
      ws = new WebSocket(this.brokerUrl, 'mqtt');
    } catch (err) {
      this.setState('disconnected', err.message || 'Invalid broker URL');
      this._scheduleReconnect();
      return;
    }

    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.rxBuffer = new Uint8Array(0);

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      ws.send(buildConnectPacket(this.clientId, this.keepaliveSec));
    });

    ws.addEventListener('message', (ev) => {
      if (this.ws !== ws) return;
      if (!(ev.data instanceof ArrayBuffer)) return;
      this._handleBytes(new Uint8Array(ev.data));
    });

    ws.addEventListener('error', () => {
      if (this.ws !== ws) return;
      // Close event handles reconnect
    });

    ws.addEventListener('close', (ev) => {
      if (this.ws !== ws) return;
      this._clearPing();
      this.ws = null;
      if (this.manualClose) {
        this.setState('disconnected', 'Closed');
      } else {
        this.setState('reconnecting', `Code ${ev.code}`);
        this._scheduleReconnect();
      }
    });
  }

  disconnect() {
    this.manualClose = true;
    this._clearTimers();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try { this.ws.send(PACKET_DISCONNECT); } catch {}
      try { this.ws.close(1000, 'Client disconnect'); } catch {}
    }
    this.ws = null;
    this.setState('disconnected', 'Disconnected');
  }

  subscribe(topic, onSuback = null) {
    this.subscriptions.add(topic);
    if (this.state === 'connected' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      const pid = this._nextPid();
      if (typeof onSuback === 'function') {
        const timer = setTimeout(() => {
          const entry = this._subackCallbacks.get(pid);
          if (entry) {
            this._subackCallbacks.delete(pid);
            entry.cb();
          }
        }, 300);
        this._subackCallbacks.set(pid, { cb: onSuback, timer });
      }
      this.ws.send(buildSubscribePacket(pid, topic));
    } else if (typeof onSuback === 'function') {
      onSuback();
    }
  }

  unsubscribe(topic) {
    this.subscriptions.delete(topic);
    if (this.state === 'connected' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      const pid = this._nextPid();
      this.ws.send(buildUnsubscribePacket(pid, topic));
    }
  }

  publish(topic, payloadText) {
    if (this.state !== 'connected' || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(buildPublishPacket(topic, payloadText));
    return true;
  }

  bufferedAmount() {
    return this.ws ? this.ws.bufferedAmount : 0;
  }

  _nextPid() {
    const pid = this.nextPacketId;
    this.nextPacketId = (this.nextPacketId % 65535) + 1;
    return pid;
  }

  _startPing() {
    this._clearPing();
    this.pingTimer = setInterval(() => {
      if (this.state === 'connected' && this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(PACKET_PINGREQ);
      }
    }, this.pingIntervalMs);
  }

  _clearPing() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  _clearTimers() {
    this._clearPing();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this._subackTimer) {
      clearTimeout(this._subackTimer);
      this._subackTimer = null;
    }
    for (const entry of this._subackCallbacks.values()) {
      clearTimeout(entry.timer);
    }
    this._subackCallbacks.clear();
    this._pendingSubacks = 0;
  }

  _scheduleReconnect() {
    if (this.manualClose) return;
    const delays = [500, 1000, 2000, 4000, 5000];
    const waitMs = delays[Math.min(this.reconnectAttempt, delays.length - 1)];
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => this.connect(), waitMs);
  }

  _handleBytes(chunk) {
    if (this.rxBuffer.length + chunk.length > this.maxRxBufferBytes) {
      this.rxBuffer = new Uint8Array(0);
      try { this.ws?.close(1009, 'Buffer overflow'); } catch {}
      return;
    }
    this.rxBuffer = concatBytes([this.rxBuffer, chunk]);
    while (this.rxBuffer.length >= 2) {
      // Decode MQTT variable-byte Remaining Length (1..4 bytes per MQTT 3.1.1)
      let multiplier = 1;
      let remLen = 0;
      let idx = 1;
      let done = false;
      while (idx < this.rxBuffer.length && idx <= 4) {
        const byte = this.rxBuffer[idx++];
        remLen += (byte & 0x7f) * multiplier;
        if ((byte & 0x80) === 0) {
          done = true;
          break;
        }
        multiplier *= 128;
      }
      if (!done) {
        if (idx > 4) {
          // Malformed >4-byte Remaining Length header
          this.rxBuffer = new Uint8Array(0);
          try { this.ws?.close(1002, 'Malformed MQTT header'); } catch {}
        }
        return;
      }

      if (remLen > this.maxPacketBytes) {
        this.rxBuffer = new Uint8Array(0);
        try { this.ws?.close(1009, 'Packet too large'); } catch {}
        return;
      }

      const totalLen = idx + remLen;
      if (this.rxBuffer.length < totalLen) return; // Wait for full packet

      const packet = this.rxBuffer.subarray(0, totalLen);
      this.rxBuffer = this.rxBuffer.subarray(totalLen);
      this._dispatchPacket(packet[0], packet.subarray(idx, totalLen));
    }
  }

  _dispatchPacket(fixedHeader, body) {
    const type = fixedHeader & 0xf0;
    if (type === 0x20) {
      // CONNACK
      const rc = body[1];
      if (rc === 0) {
        this.reconnectAttempt = 0;
        this._startPing();
        // Subscribe BEFORE transitioning to 'connected' so initial hello/cmd handshake never races SUBACK
        this._pendingSubacks = this.subscriptions.size;
        if (this._pendingSubacks > 0) {
          for (const topic of this.subscriptions) {
            this.ws.send(buildSubscribePacket(this._nextPid(), topic));
          }
          clearTimeout(this._subackTimer);
          this._subackTimer = setTimeout(() => {
            if (this.state !== 'connected' && this.ws && this.ws.readyState === WebSocket.OPEN) {
              this._pendingSubacks = 0;
              this.setState('connected');
            }
          }, 400);
        } else {
          this.setState('connected');
        }
      } else {
        this.setState('disconnected', `CONNACK error ${rc}`);
        this.ws?.close();
      }
    } else if (type === 0x90) {
      // SUBACK
      if (body.length >= 2) {
        const pid = (body[0] << 8) | body[1];
        const entry = this._subackCallbacks.get(pid);
        if (entry) {
          clearTimeout(entry.timer);
          this._subackCallbacks.delete(pid);
          entry.cb();
        }
      }
      if (this._pendingSubacks > 0) {
        this._pendingSubacks -= 1;
        if (this._pendingSubacks === 0) {
          clearTimeout(this._subackTimer);
          this._subackTimer = null;
          if (this.state !== 'connected') {
            this.setState('connected');
          }
        }
      }
    } else if (type === 0x30) {
      // PUBLISH
      if (body.length < 2) return;
      const topicLen = (body[0] << 8) | body[1];
      let pos = 2 + topicLen;
      if (body.length < pos) return;
      const topic = textDecoder.decode(body.subarray(2, pos));
      const qos = (fixedHeader >> 1) & 0x03;
      if (qos > 0) pos += 2; // Skip Packet Identifier if QoS 1/2
      const payload = textDecoder.decode(body.subarray(pos));
      this.onMessage(topic, payload);
    }
    // SUBACK (0x90) & PINGRESP (0xD0) require no action
  }
}

export const DEFAULT_BROKER = 'wss://broker.hivemq.com:8884/mqtt';

export const BROKER_PRESETS = {
  hivemq: 'wss://broker.hivemq.com:8884/mqtt',
  h: 'wss://broker.hivemq.com:8884/mqtt',
  mosquitto: 'wss://test.mosquitto.org:8081',
  m: 'wss://test.mosquitto.org:8081',
  emqx: 'wss://broker.emqx.io:8084/mqtt',
  e: 'wss://broker.emqx.io:8084/mqtt',
};

export function resolveBroker(value) {
  const raw = String(value || '').trim();
  if (!raw || raw.length > 256) return DEFAULT_BROKER;
  const preset = Object.prototype.hasOwnProperty.call(BROKER_PRESETS, raw.toLowerCase())
    ? BROKER_PRESETS[raw.toLowerCase()]
    : null;
  if (preset) return preset;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'wss:') return parsed.href;
    const isLocalPage = typeof window !== 'undefined'
      && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    const isLocalTarget = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (isLocalPage && isLocalTarget && parsed.protocol === 'ws:') return parsed.href;
  } catch {}
  return DEFAULT_BROKER;
}
