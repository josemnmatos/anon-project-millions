/* Sueca Nuggers — Gestor de Sessão (Modo Treino Local + Online Real-Time via MQTT/WSS)
 *
 * Arquitetura Host-Authoritative sem dependências externas (0 CDNs):
 * - Usa WebSocket seguro (WSS) com protocolo MQTT 3.1.1 nativo (~180 linhas), atravessando
 *   qualquer NAT, 4G/5G, Wi-Fi corporativo, iOS Safari, Android e Desktop.
 * - Failover automático entre 3 brokers públicos (primário em porta 443 + 2 backups), com
 *   o 1.º caráter do código da sala a identificar o broker de forma determinística.
 * - Privacidade estrita: cada convidado subscreve um tópico privado com token aleatório
 *   (clientId nunca é exposto no estado) e recebe exclusivamente a sua getSanitizedView(seat).
 */
(function (global) {
  "use strict";

  const T = global.SuecaI18n ? global.SuecaI18n.T : (text) => text; // verify.html não carrega as traduções

  const E = global.SuecaEngine;
  const B = global.SuecaBots;

  const TOPIC_NS = "sueca-nuggers-v2";
  const CODE_TAIL_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

  // 3 brokers públicos com WSS: primário em porta 443 (passa todas as firewalls), + 2 backups
  const BROKERS = [
    { id: 0, name: "shiftr", url: "wss://public.cloud.shiftr.io", user: "public", pass: "public", prefixes: "ABCDEFGH" },
    { id: 1, name: "emqx",   url: "wss://broker.emqx.io:8084/mqtt", user: null, pass: null, prefixes: "JKMNPQRS" },
    { id: 2, name: "hivemq", url: "wss://broker.hivemq.com:8884/mqtt", user: null, pass: null, prefixes: "TUVWXYZ2" },
  ];

  function randomBytesHex(nBytes) {
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      const buf = new Uint8Array(nBytes);
      crypto.getRandomValues(buf);
      let out = "";
      for (let i = 0; i < buf.length; i++) out += buf[i].toString(16).padStart(2, "0");
      return out;
    }
    let out = "";
    for (let i = 0; i < nBytes; i++) out += Math.floor(Math.random() * 256).toString(16).padStart(2, "0");
    return out;
  }

  function randomInt(max) {
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      const a = new Uint32Array(1);
      crypto.getRandomValues(a);
      return a[0] % max;
    }
    return Math.floor(Math.random() * max);
  }

  // Partida de treino guardada no browser, para sobreviver a F5 ou a fechar o separador
  const PRACTICE_SAVE_KEY = "sueca_nuggers_practice_v1";

  function readPracticeSave() {
    try {
      const data = JSON.parse(localStorage.getItem(PRACTICE_SAVE_KEY));
      if (!data || !data.match || !data.lobbySeats || !data.lobbyConfig) return null;
      if (data.match.phase === "MATCH_END") return null;
      return data;
    } catch (_) {
      return null;
    }
  }

  function clearPracticeSave() {
    try { localStorage.removeItem(PRACTICE_SAVE_KEY); } catch (_) {}
  }

  function generateRoomCode(brokerIndex) {
    const broker = BROKERS[brokerIndex] || BROKERS[0];
    let code = broker.prefixes[randomInt(broker.prefixes.length)];
    for (let i = 0; i < 4; i++) {
      code += CODE_TAIL_ALPHABET[randomInt(CODE_TAIL_ALPHABET.length)];
    }
    return code;
  }

  function parseRoomCode(raw) {
    const str = String(raw || "").trim();
    // Aceita também links completos colados na caixa de texto (ex.: https://.../?sala=A7M3P)
    const urlMatch = str.match(/[?&]sala=([A-Za-z0-9]{4,8})/i);
    const candidate = urlMatch ? urlMatch[1] : str;
    return candidate.toUpperCase().replace(/[^A-Z0-9]/g, "");
  }

  function brokerForCode(code) {
    if (!code) return BROKERS[0];
    const ch = code[0];
    for (const b of BROKERS) {
      if (b.prefixes.includes(ch)) return b;
    }
    return BROKERS[0];
  }

  function getOrCreateClientId() {
    // Usar sessionStorage (único por separador, mas sobrevive a F5 para reconexão!)
    // Evita colisões quando se testa ou joga em vários separadores do mesmo browser.
    try {
      let id = sessionStorage.getItem("sueca_nuggers_tab_client_id");
      if (!id) {
        id = "sn_" + randomBytesHex(10);
        sessionStorage.setItem("sueca_nuggers_tab_client_id", id);
      }
      return id;
    } catch (_) {
      return "sn_" + randomBytesHex(10);
    }
  }

  /** Marca deste browser, diferente em cada sala: serve só para quem foi tirado da mesa não voltar noutro separador. */
  async function deviceTag(room) {
    const KEY = "sueca_nuggers_device";
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = randomBytesHex(16);
      localStorage.setItem(KEY, id);
    }
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id + "|" + room));
    return Array.from(new Uint8Array(hash).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function defaultBotName(botType, slot, usedBaseNames, keepBaseName) {
    if (keepBaseName && B.formatBotName) {
      return { baseName: keepBaseName, fullName: B.formatBotName(keepBaseName, botType) };
    }
    if (B.pickBotName) {
      return B.pickBotName(botType, usedBaseNames);
    }
    const info = B.BOT_CATALOG.find((x) => x.id === botType);
    const base = info ? info.label.split(" (")[0] : botType;
    return { baseName: "Bot " + base, fullName: "Bot " + base + (slot === "C" ? " II" : "") };
  }

  // =========================================================================
  // Cliente MQTT 3.1.1 mínimo sobre WebSocket nativo (sem dependências)
  // =========================================================================

  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder();

  function concatBytes(arrays) {
    let total = 0;
    for (const a of arrays) total += a.length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const a of arrays) {
      out.set(a, offset);
      offset += a.length;
    }
    return out;
  }

  function encodeMqttString(str) {
    const bytes = textEncoder.encode(str);
    const out = new Uint8Array(2 + bytes.length);
    out[0] = (bytes.length >> 8) & 0xff;
    out[1] = bytes.length & 0xff;
    out.set(bytes, 2);
    return out;
  }

  function encodeRemainingLength(len) {
    const out = [];
    let x = len;
    do {
      let digit = x % 128;
      x = Math.floor(x / 128);
      if (x > 0) digit |= 0x80;
      out.push(digit);
    } while (x > 0);
    return new Uint8Array(out);
  }

  function buildPacket(headerByte, bodyParts) {
    const body = concatBytes(bodyParts);
    const rem = encodeRemainingLength(body.length);
    return concatBytes([new Uint8Array([headerByte]), rem, body]);
  }

  class MqttWsClient {
    constructor(broker, opts) {
      this.broker = broker;
      this.opts = opts || {};
      this.mqttClientId = "snc_" + randomBytesHex(8);
      this.ws = null;
      this.connected = false;
      this.closedByUser = false;
      this._rxBuf = new Uint8Array(0);
      this._pktId = 1;
      this._subs = new Set();
      this._subCallbacks = new Map();
      this._pingTimer = null;
      this._connectTimer = null;
      this._reconnectTimer = null;
      this._reconnectAttempt = 0;
      this._pendingConnect = null;
    }

    connect(timeoutMs) {
      return new Promise((resolve, reject) => {
        this._pendingConnect = { resolve, reject };
        this._openSocket(timeoutMs || 5500);
      });
    }

    _openSocket(timeoutMs) {
      if (this.closedByUser) return;
      this._cleanupSocket();

      let ws;
      try {
        ws = new global.WebSocket(this.broker.url, ["mqtt"]);
      } catch (err) {
        this._failConnect(err);
        return;
      }
      ws.binaryType = "arraybuffer";
      this.ws = ws;
      this._rxBuf = new Uint8Array(0);

      this._connectTimer = setTimeout(() => {
        if (!this.connected) {
          try { ws.close(); } catch (_) {}
          this._failConnect(new Error("Tempo esgotado a ligar ao servidor " + this.broker.name));
        }
      }, timeoutMs || 5500);

      ws.onopen = () => {
        if (this.ws !== ws || this.closedByUser) return;
        const will = this.opts.will || null;
        let flags = 0x02; // Clean Session
        if (will) flags |= 0x04; // Will Flag (QoS 0, non-retained)
        if (this.broker.user) flags |= 0x80;
        if (this.broker.pass) flags |= 0x40;

        const keepAlive = 45;
        const parts = [
          encodeMqttString("MQTT"),
          new Uint8Array([0x04, flags, (keepAlive >> 8) & 0xff, keepAlive & 0xff]),
          encodeMqttString(this.mqttClientId),
        ];
        if (will) {
          parts.push(encodeMqttString(will.topic));
          parts.push(encodeMqttString(will.payload));
        }
        if (this.broker.user) parts.push(encodeMqttString(this.broker.user));
        if (this.broker.pass) parts.push(encodeMqttString(this.broker.pass));

        try {
          ws.send(buildPacket(0x10, parts));
        } catch (err) {
          this._failConnect(err);
        }
      };

      ws.onmessage = (ev) => {
        if (this.ws !== ws || this.closedByUser) return;
        const data = ev.data;
        if (!data) return;
        const ingest = (buf) => {
          if (this.ws !== ws || this.closedByUser) return;
          const chunk = new Uint8Array(buf);
          if (chunk.length === 0) return;
          this._rxBuf = concatBytes([this._rxBuf, chunk]);
          this._drainRx();
        };
        if (typeof data.byteLength === "number") {
          ingest(data);
        } else if (typeof data.arrayBuffer === "function") {
          data.arrayBuffer().then(ingest).catch(() => {});
        }
      };

      ws.onerror = () => {
        if (this.ws !== ws) return;
        if (!this.connected) {
          this._failConnect(new Error("Falha WebSocket em " + this.broker.name));
        }
      };

      ws.onclose = () => {
        if (this.ws !== ws) return;
        const wasConnected = this.connected;
        this.connected = false;
        this._stopPing();
        clearTimeout(this._connectTimer);
        if (!wasConnected && this._pendingConnect) {
          this._failConnect(new Error("Ligação encerrada pelo servidor " + this.broker.name));
          return;
        }
        if (!this.closedByUser && this.opts.autoReconnect !== false) {
          if (this.opts.onDisconnect) this.opts.onDisconnect();
          this._scheduleReconnect();
        }
      };
    }

    _failConnect(err) {
      clearTimeout(this._connectTimer);
      if (this._pendingConnect) {
        const p = this._pendingConnect;
        this._pendingConnect = null;
        p.reject(err);
      }
    }

    _scheduleReconnect() {
      if (this.closedByUser || this._reconnectTimer) return;
      const delay = Math.min(8000, 1200 * Math.pow(1.5, this._reconnectAttempt));
      this._reconnectAttempt += 1;
      this._reconnectTimer = setTimeout(() => {
        this._reconnectTimer = null;
        if (!this.closedByUser) this._openSocket(6000);
      }, delay);
    }

    _startPing() {
      this._stopPing();
      this._pingTimer = setInterval(() => {
        if (this.connected && this.ws && this.ws.readyState === 1) {
          try { this.ws.send(new Uint8Array([0xc0, 0x00])); } catch (_) {}
        }
      }, 20000);
    }

    _stopPing() {
      if (this._pingTimer) {
        clearInterval(this._pingTimer);
        this._pingTimer = null;
      }
    }

    _cleanupSocket() {
      clearTimeout(this._connectTimer);
      this._stopPing();
      if (this.ws) {
        const old = this.ws;
        this.ws = null;
        old.onopen = old.onmessage = old.onerror = old.onclose = null;
        try { old.close(); } catch (_) {}
      }
    }

    _nextPacketId() {
      const id = this._pktId;
      this._pktId = (this._pktId % 65535) + 1;
      return id;
    }

    _drainRx() {
      while (this._rxBuf.length >= 2) {
        // Decodificar Remaining Length (1 a 4 bytes)
        let mult = 1;
        let remLen = 0;
        let idx = 1;
        let byte = 0;
        let completeLen = false;
        while (idx < this._rxBuf.length && idx <= 4) {
          byte = this._rxBuf[idx];
          remLen += (byte & 0x7f) * mult;
          idx++;
          if ((byte & 0x80) === 0) {
            completeLen = true;
            break;
          }
          mult *= 128;
        }
        if (!completeLen) return; // Esperar mais bytes
        const totalLen = idx + remLen;
        if (this._rxBuf.length < totalLen) return; // Pacote incompleto

        const header = this._rxBuf[0];
        const body = this._rxBuf.subarray(idx, totalLen);
        this._rxBuf = this._rxBuf.subarray(totalLen);
        this._handlePacket(header, body);
      }
    }

    _handlePacket(header, body) {
      const type = header >> 4;
      if (type === 2) {
        // CONNACK
        const code = body.length >= 2 ? body[1] : 255;
        if (code !== 0) {
          this._failConnect(new Error("CONNACK recusado (código " + code + ")"));
          return;
        }
        clearTimeout(this._connectTimer);
        this.connected = true;
        const wasReconnect = this._reconnectAttempt > 0;
        this._reconnectAttempt = 0;
        this._startPing();

        // Resubscrever tópicos se for reconexão
        if (this._subs.size > 0) {
          for (const topic of this._subs) {
            this._sendSubscribe(topic, null);
          }
        }
        if (this._pendingConnect) {
          const p = this._pendingConnect;
          this._pendingConnect = null;
          p.resolve();
        } else if (wasReconnect && this.opts.onReconnect) {
          this.opts.onReconnect();
        }
      } else if (type === 9) {
        // SUBACK
        if (body.length >= 2) {
          const pid = (body[0] << 8) | body[1];
          const cb = this._subCallbacks.get(pid);
          if (cb) {
            this._subCallbacks.delete(pid);
            cb();
          }
        }
      } else if (type === 3) {
        // PUBLISH
        const qos = (header >> 1) & 0x03;
        if (body.length < 2) return;
        const topicLen = (body[0] << 8) | body[1];
        let pos = 2 + topicLen;
        if (body.length < pos) return;
        const topic = textDecoder.decode(body.subarray(2, pos));
        if (qos > 0) {
          if (body.length < pos + 2) return;
          const pid = (body[pos] << 8) | body[pos + 1];
          pos += 2;
          if (qos === 1 && this.ws && this.ws.readyState === 1) {
            // Enviar PUBACK
            try { this.ws.send(new Uint8Array([0x40, 0x02, (pid >> 8) & 0xff, pid & 0xff])); } catch (_) {}
          }
        }
        const payloadStr = textDecoder.decode(body.subarray(pos));
        if (this.opts.onMessage) {
          try {
            this.opts.onMessage(topic, payloadStr);
          } catch (_) {}
        }
      }
      // type === 4 (PUBACK) e type === 13 (PINGRESP) não requerem ação extra
    }

    _sendSubscribe(topic, onAck) {
      if (!this.connected || !this.ws || this.ws.readyState !== 1) return;
      const pid = this._nextPacketId();
      if (onAck) this._subCallbacks.set(pid, onAck);
      const pkt = buildPacket(0x82, [
        new Uint8Array([(pid >> 8) & 0xff, pid & 0xff]),
        encodeMqttString(topic),
        new Uint8Array([0x00]), // QoS 0
      ]);
      this.ws.send(pkt);
    }

    subscribe(topic) {
      this._subs.add(topic);
      return new Promise((resolve) => {
        if (!this.connected) {
          resolve();
          return;
        }
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(t);
          resolve();
        };
        const t = setTimeout(finish, 2500);
        try {
          this._sendSubscribe(topic, finish);
        } catch (_) {
          finish();
        }
      });
    }

    publish(topic, obj) {
      if (!this.connected || !this.ws || this.ws.readyState !== 1) return false;
      const payload = typeof obj === "string" ? obj : JSON.stringify(obj);
      const pkt = buildPacket(0x30, [
        encodeMqttString(topic),
        textEncoder.encode(payload),
      ]);
      try {
        this.ws.send(pkt);
        return true;
      } catch (_) {
        return false;
      }
    }

    close(flushMs) {
      this.closedByUser = true;
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
      this.opts.onMessage = null;
      this.opts.onDisconnect = null;
      this.opts.onReconnect = null;
      const wsRef = this.ws;
      const wasConn = this.connected;
      this.connected = false;
      this._subCallbacks.clear();
      clearTimeout(this._connectTimer);
      this._stopPing();
      this.ws = null;
      if (wsRef) {
        wsRef.onopen = wsRef.onmessage = wsRef.onerror = wsRef.onclose = null;
        if (wasConn && wsRef.readyState === 1 && flushMs && flushMs > 0) {
          setTimeout(() => {
            try { wsRef.send(new Uint8Array([0xe0, 0x00])); } catch (_) {}
            setTimeout(() => { try { wsRef.close(); } catch (_) {} }, 60);
          }, flushMs);
        } else {
          if (wasConn && wsRef.readyState === 1) {
            try { wsRef.send(new Uint8Array([0xe0, 0x00])); } catch (_) {}
          }
          try { wsRef.close(); } catch (_) {}
        }
      }
    }
  }

  // =========================================================================
  // SessionManager — Local Practice + Online Host/Guest via MQTT/WSS
  // =========================================================================

  const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const fromB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

  /** Cifra da conversa da sala. Os brokers são públicos, por isso o anfitrião cria uma chave AES-GCM e
   *  entrega-a a cada convidado por ECDH: quem só escuta o tópico não lê as mensagens. */
  class RoomCipher {
    static available() {
      return !!(global.crypto && global.crypto.subtle);
    }

    constructor() {
      this.key = null;
      this._raw = null;
      this._pair = null;
    }

    async publicKey() {
      if (!this._pair) this._pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveKey"]);
      return toB64(await crypto.subtle.exportKey("raw", this._pair.publicKey));
    }

    async _shared(pub) {
      const other = await crypto.subtle.importKey("raw", fromB64(pub), { name: "ECDH", namedCurve: "P-256" }, false, []);
      return crypto.subtle.deriveKey({ name: "ECDH", public: other }, this._pair.privateKey, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    }

    async _setKey(raw) {
      this.key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
      this._raw = raw;
    }

    async create() {
      await this.publicKey();
      await this._setKey(crypto.getRandomValues(new Uint8Array(32)));
    }

    async wrapFor(pub) {
      return { pub: await this.publicKey(), data: await this.seal(toB64(this._raw), await this._shared(pub)) };
    }

    async unwrap(box) {
      await this._setKey(fromB64(await this.open(box.data, await this._shared(box.pub))));
    }

    async seal(value, key) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key || this.key, new TextEncoder().encode(JSON.stringify(value)));
      return toB64(iv) + "." + toB64(data);
    }

    async open(text, key) {
      const [iv, data] = String(text).slice(0, 4000).split(".").map(fromB64);
      return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key || this.key, data)));
    }
  }

  const CHAT_MAX = 200;

  const FAST = { meta: 5, card: 5, think: 10 }; // modo rápido: pontos para ganhar e segundos (cartas; leilão, trunfo e trocas)
  const AUCTION_SECONDS = 20; // apostar demora menos do que escolher uma carta

  // Quem deixa acabar o tempo muitas vezes seguidas
  const IDLE_BOT = "HA-B";
  const IDLE_TRICKS = 4; // à 4.ª vaza falhada sai da mesa
  const IDLE_TRICKS_BACK = 2; // depois de voltar, à 2.ª sai de vez
  const IDLE_BIDS = 4; // à 4.ª aposta falhada fica fora do leilão dessa ronda

  const PUBLIC_TOPIC = TOPIC_NS + "/publicas";
  const PUBLIC_EVERY = 8000;
  const PUBLIC_TTL = 21000;

  function configFrom(opts) {
    const fast = !!opts.fast;
    const rawSeries = Number(opts.seriesTotal);
    const italiana5 = !!opts.italiana5;
    const classic4 = !italiana5 && !!opts.classic4;
    const altMode = classic4 || italiana5;
    return {
      classic4,
      italiana5,
      desempate: opts.desempate || "maior",
      showPoints: !!opts.showPoints,
      fast,
      isPublic: !!opts.isPublic,
      turnSeconds: fast ? FAST.card : opts.turnSeconds || 0,
      review: altMode ? false : !!opts.review,
      arcade: altMode ? false : !!opts.arcade,
      seriesTotal: altMode ? 1 : (rawSeries === 3 || rawSeries === 5 ? rawSeries : 1),
    };
  }

  /** Perfil que chega de outra pessoa: só passa o que tem a forma certa. */
  function cleanProfile(p) {
    const int = (x) => (Number.isInteger(x) && x >= 0 && x < 1e6 ? x : 0);
    const elo = (x) => (Number.isInteger(x) && x >= 100 && x <= 4000 ? x : 1000);
    if (!p || typeof p !== "object") return null;
    const isDev = !!p.dev;
    let title = typeof p.title === "string" ? p.title.trim().slice(0, 28) : "";
    if (title === "Criador" && !isDev) title = "";
    const frame = typeof p.frame === "string" && ["", "gelo", "chamas", "diamante", "ouro"].includes(p.frame) ? p.frame : "";
    const trickFx = typeof p.trickFx === "string" && ["nenhum", "raio", "fogo", "gelo", "nuggets"].includes(p.trickFx) ? p.trickFx : "nenhum";
    return {
      acc: !!p.acc,
      got: (Array.isArray(p.got) ? p.got : []).filter((x) => typeof x === "string" && /^[a-z0-9]{1,16}$/.test(x)).slice(0, 60),
      wins: int(p.wins),
      played: int(p.played),
      tag: typeof p.tag === "string" && /^[0-9a-f]{32}$/.test(p.tag) ? p.tag : "",
      pub: typeof p.pub === "string" ? p.pub.slice(0, 200) : "",
      nameColor: typeof p.nameColor === "string" && /^[a-z]{1,16}$/.test(p.nameColor) ? p.nameColor : "branco",
      dev: isDev,
      title,
      frame,
      trickFx,
      eloOnline: elo(p.eloOnline),
      eloPractice: elo(p.eloPractice),
    };
  }

  /** Lista das mesas públicas. Não há servidor: cada anfitrião anuncia a sua num tópico comum do seu broker, e quem
   * está a ver escuta os três. Uma mesa sai da lista quando enche, começa, fecha ou deixa de dar sinal. */
  function watchPublic(onChange) {
    const rooms = new Map();
    const clients = [];
    let stopped = false;
    const emit = () => { if (!stopped) onChange([...rooms.values()].sort((a, b) => b.n - a.n || a.since - b.since), clients.some((c) => c.connected)); };

    for (const broker of BROKERS) {
      const ask = () => client.publish(PUBLIC_TOPIC, { type: "ASK" });
      const client = new MqttWsClient(broker, {
        autoReconnect: true,
        onReconnect: ask,
        onMessage: (_, text) => {
          if (stopped || text.length > 600) return;
          let m;
          try { m = JSON.parse(text); } catch (_) { return; }
          if (!m || typeof m.code !== "string" || !/^[A-Z0-9]{5}$/.test(m.code) || brokerForCode(m.code) !== broker) return;
          if (m.type === "GONE") {
            if (rooms.delete(m.code)) emit();
            return;
          }
          const maxOpen = m.italiana5 ? 4 : m.classic4 ? 3 : 2;
          if (m.type !== "ROOM" || !Number.isInteger(m.n) || m.n < 1 || m.n > maxOpen) return;
          const old = rooms.get(m.code);
          if (!old && rooms.size >= 40) return;
          rooms.set(m.code, {
            code: m.code, name: String(m.name || "").trim().slice(0, 18) || "Anfitrião", n: m.n, maxN: m.italiana5 ? 5 : m.classic4 ? 4 : 3, classic4: !!m.classic4, italiana5: !!m.italiana5, fast: !!m.fast,
            at: Date.now(), since: old ? old.since : Date.now(),
          });
          emit();
        },
      });
      clients.push(client);
      client.connect(6000).then(() => client.subscribe(PUBLIC_TOPIC)).then(() => { if (!stopped) { ask(); emit(); } }).catch(() => client.close());
    }
    const timer = setInterval(() => {
      for (const [code, r] of rooms) if (Date.now() - r.at > PUBLIC_TTL) rooms.delete(code);
      emit();
    }, 3000);

    return () => {
      stopped = true;
      clearInterval(timer);
      for (const c of clients) c.close();
    };
  }

  class SessionManager {
    constructor(callbacks) {
      this.cb = callbacks || {};
      this.clientId = getOrCreateClientId();
      this.mode = "IDLE"; // IDLE | LOCAL | ONLINE_HOST | ONLINE_GUEST
      this.roomCode = null;
      this.mySeat = null;
      this.mqtt = null;
      this.guestPeers = {}; // seat -> { clientId, name, lastSeen }
      this.spectators = []; // [{ clientId, name, device, lastSeen, prophetPts, guess, lastGuessResult }] — fila Rei da Mesa
      this.match = null;
      this.series = null; // Campeonato "Noite de Sueca" (melhor de 3 ou 5)
      this._specScoredKey = "";
      this._specResetKey = "";
      this._timers = [];
      this._intervals = [];
      this._stateSeq = 0;
      this._lastGuestSeq = 0;
      this._joinRetryTimer = null;
      this._joinTimeoutTimer = null;
      this._joined = false;
      this._guestName = null;
      this._sessionToken = 0;
      this.lobbySeats = null;
      this.lobbyConfig = configFrom({});
      this._resetSocial();
      this._resetIdle();
      this.cipher = null;
      this._chatPub = null;
      this._chatTimes = {}; // seat -> horas das últimas mensagens
      this._turnKey = "";
      this._turnTimer = null;
      this._turnEndsAt = 0;
      this._timeout = null;

      // Avisar o anfitrião antes de sair: fechar a página termina a partida para todos.
      this._onBeforeUnload = (ev) => {
        const midMatch = this.mode === "ONLINE_HOST" && this.match && this.match.phase !== "MATCH_END";
        if (midMatch) {
          ev.preventDefault();
          ev.returnValue = "";
        }
      };
      // A despedida só é enviada em "pagehide", ou seja, se a pessoa sair mesmo.
      this._onPageHide = () => {
        if (!this.mqtt || !this.mqtt.connected || !this.roomCode) return;
        if (this.mode === "ONLINE_HOST") {
          this._hidePublic();
          this.mqtt.publish(this._topic("room"), { type: "HOST_CLOSED" });
        } else if (this.mode === "ONLINE_GUEST") {
          this.mqtt.publish(this._topic("host"), { type: "LEAVE", clientId: this.clientId });
        }
      };
      if (typeof global.addEventListener === "function") {
        global.addEventListener("beforeunload", this._onBeforeUnload);
        global.addEventListener("pagehide", this._onPageHide);
      }
    }

    _seats() {
      if (this.lobbyConfig && this.lobbyConfig.italiana5) return E.JOGADORES_5;
      if (this.lobbyConfig && this.lobbyConfig.classic4) return E.JOGADORES_4;
      return E.JOGADORES;
    }

    _guestSeats() {
      return this._seats().slice(1);
    }

    _resetSocial() {
      this.profiles = {}; // seat -> perfil público de cada pessoa
      this.rematchReady = { A: false, B: false, C: false, D: false, E: false };
      this._banned = new Set(); // clientId e aparelho de quem o anfitrião tirou
      this._out = {}; // clientId -> { seat, matchId, final } de quem saiu por estar ausente
      this._device = "";
      this._shown = false; // está na lista das mesas públicas
    }

    _resetIdle() {
      this._idle = {};
      for (const seat of E.JOGADORES_5) this._idle[seat] = { tricks: 0, bids: 0, back: false };
    }

    _topic(suffix) {
      return TOPIC_NS + "/" + this.roomCode + "/" + suffix;
    }

    _clearTimers() {
      for (const t of this._timers) clearTimeout(t);
      this._timers = [];
      for (const iv of this._intervals) clearInterval(iv);
      this._intervals = [];
      clearTimeout(this._turnTimer);
      this._turnKey = "";
      if (this._joinRetryTimer) {
        clearInterval(this._joinRetryTimer);
        this._joinRetryTimer = null;
      }
      if (this._joinTimeoutTimer) {
        clearTimeout(this._joinTimeoutTimer);
        this._joinTimeoutTimer = null;
      }
    }

    _after(ms, fn) {
      const t = setTimeout(() => {
        this._timers = this._timers.filter((x) => x !== t);
        fn();
      }, ms);
      this._timers.push(t);
      return t;
    }

    _every(ms, fn) {
      const iv = setInterval(fn, ms);
      this._intervals.push(iv);
      return iv;
    }

    _publicSeats() {
      const out = {};
      for (const seat of this._seats()) {
        const s = this.lobbySeats[seat];
        if (!s) continue;
        out[seat] = {
          name: s.name,
          isBot: !!s.isBot,
          botType: s.botType || null,
          connected: !!s.connected,
          away: !!s.away, // anfitrião ausente: o bot joga por ele
        };
      }
      return out;
    }

    _initSeries(total) {
      if (!total || total <= 1) return null;
      return {
        total,
        current: 1,
        finishedMatches: 0,
        wins: { A: 0, B: 0, C: 0 },
        totalPts: { A: 0, B: 0, C: 0 },
        history: [],
        champion: null,
        recordedMatchId: null,
      };
    }

    _recordSeriesIfMatchEnd() {
      if (!this.series || !this.match || this.match.phase !== "MATCH_END") return;
      if (this.series.recordedMatchId === this.match.matchId) return;
      this.series.recordedMatchId = this.match.matchId;
      for (const w of this.match.winners || []) {
        this.series.wins[w] = (this.series.wins[w] || 0) + 1;
      }
      for (const s of E.JOGADORES) {
        this.series.totalPts[s] = (this.series.totalPts[s] || 0) + (this.match.scores[s] || 0);
      }
      this.series.finishedMatches += 1;
      this.series.history.push({
        matchNum: this.series.current,
        winners: (this.match.winners || []).slice(),
        scores: Object.assign({}, this.match.scores),
      });
      if (this.series.finishedMatches >= this.series.total) {
        const maxWins = Math.max(this.series.wins.A, this.series.wins.B, this.series.wins.C);
        let top = E.JOGADORES.filter((s) => this.series.wins[s] === maxWins);
        if (top.length > 1) {
          const maxPts = Math.max(...top.map((s) => this.series.totalPts[s]));
          top = top.filter((s) => this.series.totalPts[s] === maxPts);
        }
        this.series.champion = top;
      }
    }

    _canSpectatorGuess() {
      if (!this.match || !this.match.apostador) return false;
      const p = this.match.phase;
      return p === "TRUMP" || p === "EXCHANGE" || (p === "PLAY" && this.match.trickNumber <= 3);
    }

    _scoreSpectatorGuessesIfRoundEnd() {
      if (!this.match) return;
      const key = this.match.matchId + "-" + this.match.roundNumber;
      if (this.match.phase === "AUCTION") {
        if (this._specResetKey !== key) {
          this._specResetKey = key;
          for (const sp of this.spectators) {
            sp.guess = null;
            sp.lastGuessResult = null;
          }
        }
        return;
      }
      if ((this.match.phase === "ROUND_END" || this.match.phase === "MATCH_END") && this.match.resolution) {
        if (this._specScoredKey !== key) {
          this._specScoredKey = key;
          const won = !!this.match.resolution.ganhou;
          for (const sp of this.spectators) {
            if (sp.guess === "WIN" || sp.guess === "FAIL") {
              const hit = (sp.guess === "WIN") === won;
              if (hit) sp.prophetPts = (sp.prophetPts || 0) + 1;
              sp.lastGuessResult = hit ? "HIT" : "MISS";
            } else {
              sp.lastGuessResult = null;
            }
          }
        }
      }
    }

    _buildHostOrLocalView(viewerSeat, spectatorPos) {
      // CORREÇÃO CRÍTICA: convidados (B, C e espectadores) recebem SEMPRE mode = "ONLINE_GUEST"
      const isSpec = viewerSeat === "SPEC";
      const viewMode =
        this.mode === "ONLINE_HOST" && viewerSeat !== "A"
          ? "ONLINE_GUEST"
          : this.mode;
      const seatsPub = this._publicSeats();
      const specNames = (this.spectators || []).map((sp) => sp.name);
      const specStats = (this.spectators || []).map((sp) => ({
        name: sp.name,
        prophetPts: sp.prophetPts || 0,
        guess: sp.guess || null,
      }));
      const mySpecObj = isSpec && spectatorPos ? this.spectators[spectatorPos - 1] : null;
      const seriesSnap = this.series
        ? {
            total: this.series.total,
            current: this.series.current,
            finishedMatches: this.series.finishedMatches,
            wins: Object.assign({}, this.series.wins),
            totalPts: Object.assign({}, this.series.totalPts),
            history: this.series.history.slice(),
            champion: this.series.champion ? this.series.champion.slice() : null,
          }
        : null;

      if (!this.match) {
        return {
          seq: this._stateSeq,
          mode: viewMode,
          roomCode: this.roomCode,
          viewerSeat,
          isSpectator: isSpec,
          spectatorPos: isSpec ? (spectatorPos || 1) : 0,
          spectators: specNames,
          spectatorStats: specStats,
          myProphetPts: mySpecObj ? (mySpecObj.prophetPts || 0) : 0,
          mySpecGuess: null,
          myLastGuessResult: null,
          canSpecGuess: false,
          series: seriesSnap,
          seriesTotal: this.lobbyConfig.seriesTotal || 1,
          phase: "LOBBY",
          isClassic4: !!this.lobbyConfig.classic4,
          classic4: !!this.lobbyConfig.classic4,
          isItaliana5: !!this.lobbyConfig.italiana5,
          italiana5: !!this.lobbyConfig.italiana5,
          desempate: this.lobbyConfig.desempate,
          showPoints: this.lobbyConfig.showPoints,
          arcade: !!this.lobbyConfig.arcade,
          turnSeconds: this.lobbyConfig.turnSeconds || 0,
          fast: !!this.lobbyConfig.fast,
          isPublic: !!this.lobbyConfig.isPublic,
          seats: seatsPub,
          canStart: this._canStartLobby(),
        };
      }
      const view = this.match.getSanitizedView(isSpec ? null : viewerSeat);
      view.viewerSeat = viewerSeat;
      view.isSpectator = isSpec;
      view.spectatorPos = isSpec ? (spectatorPos || 1) : 0;
      view.spectators = specNames;
      view.spectatorStats = specStats;
      view.myProphetPts = mySpecObj ? (mySpecObj.prophetPts || 0) : 0;
      view.mySpecGuess = mySpecObj ? (mySpecObj.guess || null) : null;
      view.myLastGuessResult = mySpecObj ? (mySpecObj.lastGuessResult || null) : null;
      const rr = {};
      for (const s of this._seats()) rr[s] = !!(this.rematchReady && this.rematchReady[s]);
      view.rematchReady = rr;
      view.isClassic4 = !!this.match.isClassic4;
      view.classic4 = !!this.match.isClassic4;
      view.isItaliana5 = !!this.match.isItaliana5;
      view.italiana5 = !!this.match.isItaliana5;
      view.canSpecGuess = isSpec && this._canSpectatorGuess();
      view.series = seriesSnap;
      view.seriesTotal = this.lobbyConfig.seriesTotal || 1;
      view.seq = this._stateSeq;
      view.mode = viewMode;
      view.roomCode = this.roomCode;
      view.seats = seatsPub;
      view.canStart = true;
      view.fast = !!this.lobbyConfig.fast;
      view.turnSeconds = this.lobbyConfig.turnSeconds || 0;
      view.reviewEnabled = this.mode === "LOCAL" && !!this.lobbyConfig.review;
      view.towerFloor = this.lobbyConfig.towerFloor || null;
      view.liveEval = (this.mode === "LOCAL" || isSpec) && !this.match.isClassic4 && !this.match.isItaliana5 && E.computeLiveEval
        ? E.computeLiveEval(this.match)
        : null;
      // Tempo que falta, e não a hora: os relógios dos aparelhos podem não estar certos
      view.turnLeft = this._turnKey ? Math.max(0, this._turnEndsAt - Date.now()) : null;
      view.timeout = this._timeout;
      return view;
    }

    /** Segundos para a jogada atual (0 = sem limite). */
    _turnLimit(phase) {
      const base = this.lobbyConfig.turnSeconds || 0;
      if (!base) return 0;
      if (this.lobbyConfig.fast) return phase === "PLAY" ? FAST.card : FAST.think;
      return phase === "AUCTION" ? Math.min(base, AUCTION_SECONDS) : base;
    }

    /** Quem joga por esta cadeira é um bot? (também quando o anfitrião está ausente) */
    _botPlays(seat) {
      const cfg = this.match && this.match.config.seats[seat];
      return !!cfg && (cfg.isBot || !!cfg.away);
    }

    /** Liga o relógio quando começa a vez de uma pessoa. Só corre em quem manda na mesa. */
    _updateTurnClock() {
      const m = this.match;
      const limit = m ? this._turnLimit(m.phase) : 0;
      const waiting = limit && ["AUCTION", "TRUMP", "CALL", "EXCHANGE", "PLAY"].includes(m.phase) && !this.lobbySeats[m.currentTurn].isBot && !this.lobbySeats[m.currentTurn].away;
      const key = waiting
        ? [m.matchId, m.roundNumber, m.phase, m.currentTurn, (m.auctionHistory ? m.auctionHistory.length : 0), m.allPlaysFlat.length].join("|")
        : "";
      if (key === this._turnKey) return;
      clearTimeout(this._turnTimer);
      this._turnKey = key;
      if (!key) return;
      const seat = m.currentTurn;
      this._turnEndsAt = Date.now() + limit * 1000;
      // Pequena folga para jogadas feitas no último segundo por quem está longe
      this._turnTimer = setTimeout(() => { if (this._turnKey === key) this._timeUp(seat); }, limit * 1000 + 700);
    }

    /** Acabou o tempo: passa no leilão, não troca cartas e, no resto, decide o bot Equilibrado. */
    _timeUp(seat) {
      const m = this.match;
      const phase = m.phase;
      const callAuto = m.phase === "CALL" ? B.decideCallItaliana(m.hands[seat]) : null;
      const action =
        m.phase === "AUCTION" ? { kind: "PASS" } :
        m.phase === "TRUMP" ? { kind: "TRUMP", suit: B.decideTrump("HA-B", m.hands[seat]) } :
        m.phase === "CALL" ? { kind: "CALL_PARTNER", suit: callAuto.suit, card: callAuto.card } :
        m.phase === "EXCHANGE" ? { kind: "EXCHANGE", discards: [] } :
        {
          kind: "PLAY_CARD",
          card: m.isItaliana5
            ? B.decidePlayItaliana(m.getBotPlayVista(seat))
            : m.isClassic4
            ? B.decidePlay2v2(m.getBotPlayVista(seat))
            : B.decidePlay("HA-B", m.getBotPlayVista(seat)),
        };
      const idle = this._idle[seat];
      // Aviso na penúltima oportunidade
      const last = phase === "PLAY" && this.mode === "ONLINE_HOST" && seat !== "A" && idle.tricks + 2 === (idle.back ? IDLE_TRICKS_BACK : IDLE_TRICKS);
      this._timeout = { seat, key: this._turnKey, last };
      this._handleAction(seat, action);
      this._timeout = null;
      this._countMiss(seat, phase);
    }

    /** Conta as jogadas falhadas seguidas; jogar a tempo põe a conta a zero (em _handleAction). */
    _countMiss(seat, phase) {
      const idle = this._idle[seat];
      if (phase === "AUCTION") {
        idle.bids += 1;
        if (idle.bids >= IDLE_BIDS && this.match.phase === "AUCTION") {
          this.match.banFromAuction(seat);
          this._emitState();
        }
      } else if (phase === "PLAY" && this.mode === "ONLINE_HOST") {
        idle.tricks += 1;
        if (idle.tricks >= (idle.back ? IDLE_TRICKS_BACK : IDLE_TRICKS)) this._removeIdle(seat);
      }
    }

    /** O bot Equilibrado fica no lugar de quem está ausente. A partida corre no browser do anfitrião, por isso esse não sai. */
    _removeIdle(seat) {
      const idle = this._idle[seat];
      const s = this.lobbySeats[seat];
      idle.tricks = 0;
      if (seat === "A") {
        s.away = true;
      } else {
        const id = s.clientId;
        const final = idle.back;
        this._out[id] = { seat, matchId: this.match.matchId, final };
        this._sendOut(seat, {
          reason: "IDLE",
          canReturn: !final,
          message: final ? "Voltaste a faltar: ficaste fora desta partida." : "Ficaste ausente e o bot está a jogar por ti. Podes voltar uma vez.",
        });
        this._seatBot(seat, IDLE_BOT, { name: s.name, clientId: id });
      }
      this._seatsChanged();
    }

    /** Anfitrião de volta: deixa de ser o bot a jogar por ele. */
    comeBack() {
      if (this.mode !== "ONLINE_HOST" || !this.lobbySeats.A.away) return;
      this.lobbySeats.A.away = false;
      this._idle.A.tricks = 0;
      this._seatsChanged();
    }

    _seatsChanged() {
      if (this.match) this.match.config.seats = this._publicSeats();
      this._emitState();
      this._driveBotsIfNeeded();
    }

    /** Avisa a pessoa de que saiu e esquece-a. */
    _sendOut(seat, extra) {
      const g = this.guestPeers[seat];
      if (g && this.mqtt && this.mqtt.connected) {
        this.mqtt.publish(this._topic("to/" + g.clientId), Object.assign({ type: "KICKED" }, extra));
      }
      delete this.guestPeers[seat];
    }

    /** `standIn`: a pessoa por quem o bot joga (fica com o nome dela, para se perceber quem é). */
    _seatBot(seat, botType, standIn) {
      const usedBases = this._seats()
        .filter((s) => s !== seat && this.lobbySeats[s] && this.lobbySeats[s].botBaseName)
        .map((s) => this.lobbySeats[s].botBaseName);
      const picked = standIn
        ? { baseName: standIn.name, fullName: B.formatBotName(standIn.name, botType) }
        : defaultBotName(botType, seat, usedBases);
      delete this.profiles[seat];
      this.lobbySeats[seat] = {
        name: picked.fullName, isBot: true, botType, botBaseName: picked.baseName, connected: true, clientId: null,
        standIn: standIn ? standIn.clientId : null,
      };
    }

    /** Anfitrião tira uma pessoa, que não volta a entrar nesta sala. A meio da partida fica um bot no lugar. */
    removePlayer(seat) {
      const s = this.mode === "ONLINE_HOST" && seat !== "A" && this.lobbySeats[seat];
      if (!s || s.isBot || !s.clientId) return;
      this._banned.add(s.clientId);
      if (s.device) this._banned.add(s.device);
      this._sendOut(seat, { reason: "HOST", message: "Foste removido da mesa pelo anfitrião." });
      if (this.match) this._seatBot(seat, IDLE_BOT);
      else {
        delete this.profiles[seat];
        this.lobbySeats[seat] = { name: "À espera...", isBot: false, botType: null, connected: false, clientId: null };
      }
      this._seatsChanged();
    }

    // --- Mesas públicas (anfitrião) ---

    _announcePublic() {
      if (this.mode !== "ONLINE_HOST" || !this.lobbyConfig.isPublic || !this.mqtt || !this.roomCode) return;
      const seats = this._seats();
      const n = seats.filter((s) => this.lobbySeats[s] && (this.lobbySeats[s].isBot || this.lobbySeats[s].connected)).length;
      if (this.match || n >= seats.length) {
        this._hidePublic();
        return;
      }
      this._shown = true;
      this.mqtt.publish(PUBLIC_TOPIC, { type: "ROOM", code: this.roomCode, name: this.lobbySeats.A.name, n, classic4: !!this.lobbyConfig.classic4, italiana5: !!this.lobbyConfig.italiana5, fast: !!this.lobbyConfig.fast });
    }

    _hidePublic() {
      if (this._shown && this.mqtt) this.mqtt.publish(PUBLIC_TOPIC, { type: "GONE", code: this.roomCode });
      this._shown = false;
    }

    // --- Perfis e pedidos de amizade (cifrados com a chave da sala; o pedido, só para quem o recebe) ---

    /** Envia o meu perfil à sala. Chamado ao entrar e quando ganho conquistas. */
    async shareProfile() {
      const cipher = this.cipher;
      if (!this.chatReady() || !this.cb.getProfile || (this.mode === "ONLINE_GUEST" && !this._joined)) return;
      const mine = cleanProfile(await this.cb.getProfile(this.roomCode));
      if (!mine || cipher !== this.cipher) return;
      mine.pub = await cipher.publicKey();
      if (this.mode === "ONLINE_HOST") {
        this.profiles.A = mine;
        this._sendProfiles();
      } else {
        const data = await cipher.seal(mine);
        if (cipher === this.cipher) this.mqtt.publish(this._topic("host"), { type: "PROFILE", clientId: this.clientId, data });
      }
    }

    _sendProfiles() {
      const cipher = this.cipher;
      if (this.cb.onProfiles) this.cb.onProfiles();
      cipher.seal(this.profiles).then((data) => {
        if (cipher === this.cipher && this.mqtt) this.mqtt.publish(this._topic("room"), { type: "PROFILES", data });
      }).catch(() => {});
    }

    /** Manda o meu código de amigo a uma só pessoa. Nem os brokers nem o resto da mesa o conseguem ler. */
    async sendFriend(seat, body) {
      const cipher = this.cipher;
      const to = this.profiles[seat];
      if (!to || !to.pub || !this.chatReady() || !this.mqtt || !this.mqtt.connected) return false;
      try {
        const data = await cipher.seal(body, await cipher._shared(to.pub));
        if (cipher !== this.cipher) return false;
        if (this.mode === "ONLINE_HOST") this._relayFriend("A", seat, data);
        else this.mqtt.publish(this._topic("host"), { type: "FRIEND", clientId: this.clientId, to: seat, data });
        return true;
      } catch (_) {
        return false;
      }
    }

    _relayFriend(from, to, data) {
      if (from === to || typeof data !== "string" || data.length > 1000) return;
      if (to === "A") this._onFriend(from, data);
      else if (this.guestPeers[to]) this.mqtt.publish(this._topic("to/" + this.guestPeers[to].clientId), { type: "FRIEND", from, data });
    }

    async _onFriend(from, data) {
      const cipher = this.cipher;
      const p = this.profiles[from];
      if (!cipher || !p || !p.pub) return;
      try {
        const body = await cipher.open(data, await cipher._shared(p.pub));
        if (cipher === this.cipher && body && this.cb.onFriend) this.cb.onFriend(from, body);
      } catch (_) {}
    }

    // --- Conversa da sala (no lobby e durante a partida online, cifrada AES-GCM) ---

    chatReady() {
      return !!(this.cipher && this.cipher.key);
    }

    /** Devolve false se não der para enviar. */
    sendChat(text, meta) {
      const clean = String(text || "").trim().slice(0, CHAT_MAX);
      if (!clean || !this.chatReady() || !this.mqtt || !this.mqtt.connected) return false;
      const cleanMeta = meta && typeof meta === "object"
        ? {
            nameColor: typeof meta.nameColor === "string" && /^[a-z]{1,16}$/.test(meta.nameColor) ? meta.nameColor : "branco",
            dev: !!meta.dev,
          }
        : null;
      if (this.mode === "ONLINE_HOST") {
        this._postChat("A", clean, "", cleanMeta);
        return true;
      }
      if (this.mode !== "ONLINE_GUEST" || !this._joined) return false;
      const mqtt = this.mqtt;
      const topic = this._topic("host");
      const box = cleanMeta ? { text: clean, nameColor: cleanMeta.nameColor, dev: cleanMeta.dev } : clean;
      this.cipher.seal(box).then((data) => mqtt.publish(topic, { type: "CHAT", clientId: this.clientId, data })).catch(() => {});
      return true;
    }

    /** Anfitrião: mostra a mensagem e reenvia-a a toda a sala (jogadores + espectadores). */
    _postChat(seat, raw, senderName, meta) {
      let text = "";
      let style = meta && typeof meta === "object" ? meta : null;
      if (typeof raw === "string") {
        text = raw.trim().slice(0, CHAT_MAX);
      } else if (raw && typeof raw === "object" && typeof raw.text === "string") {
        text = raw.text.trim().slice(0, CHAT_MAX);
        style = {
          nameColor: typeof raw.nameColor === "string" && /^[a-z]{1,16}$/.test(raw.nameColor) ? raw.nameColor : "branco",
          dev: !!raw.dev,
        };
      }
      if (!text) return;
      const rateKey = seat === "SPEC" ? "SPEC:" + (senderName || "") : seat;
      const now = Date.now();
      const recent = (this._chatTimes[rateKey] || []).filter((t) => now - t < 6000);
      if (recent.length >= 5) return;
      this._chatTimes[rateKey] = recent.concat(now);
      if (this.cb.onChat) this.cb.onChat(seat, text, senderName || "", style);
      const mqtt = this.mqtt;
      const topic = this._topic("room");
      const payload = { seat, text };
      if (senderName) payload.name = senderName;
      if (style) {
        payload.nameColor = style.nameColor;
        payload.dev = !!style.dev;
      }
      this.cipher.seal(payload).then((data) => mqtt.publish(topic, { type: "CHAT", data })).catch(() => {});
    }

    async _sendChatKey(guestClientId, pub) {
      const cipher = this.cipher;
      if (!cipher || !cipher.key || typeof pub !== "string") return;
      try {
        const box = await cipher.wrapFor(pub);
        const isSeated = !!this._seatForClientId(guestClientId);
        const isSpec = this.spectators.some((sp) => sp.clientId === guestClientId);
        if (cipher !== this.cipher || (!isSeated && !isSpec)) return;
        this.mqtt.publish(this._topic("to/" + guestClientId), { type: "CHAT_KEY", pub: box.pub, data: box.data });
      } catch (_) {}
    }

    async _onChatPacket(msg) {
      const cipher = this.cipher;
      if (!cipher) return;
      try {
        if (msg.type === "CHAT_KEY") {
          await cipher.unwrap(msg);
          if (cipher === this.cipher && this.cb.onChatReady) this.cb.onChatReady();
          this.shareProfile();
          return;
        }
        const body = await cipher.open(msg.data);
        if (cipher !== this.cipher || !body) return;
        if (msg.type === "PROFILES") {
          this.profiles = {};
          for (const seat of E.JOGADORES_5) if (cleanProfile(body[seat])) this.profiles[seat] = cleanProfile(body[seat]);
          if (this.cb.onProfiles) this.cb.onProfiles();
          return;
        }
        if ((E.JOGADORES_5.includes(body.seat) || body.seat === "SPEC") && typeof body.text === "string" && this.cb.onChat) {
          const style = (typeof body.nameColor === "string" || body.dev)
            ? { nameColor: /^[a-z]{1,16}$/.test(body.nameColor || "") ? body.nameColor : "branco", dev: !!body.dev }
            : null;
          this.cb.onChat(body.seat, body.text.slice(0, CHAT_MAX), typeof body.name === "string" ? body.name.slice(0, 18) : "", style);
        }
      } catch (_) {}
    }

    _emitState() {
      if (this.mode !== "LOCAL" && this.mode !== "ONLINE_HOST") return;
      this._stateSeq += 1;
      this._recordSeriesIfMatchEnd();
      this._scoreSpectatorGuessesIfRoundEnd();
      this._updateTurnClock();
      if (this.mode === "LOCAL") this._savePractice();
      else this._announcePublic();
      const hostView = this._buildHostOrLocalView("A");
      if (this.cb.onState) this.cb.onState(hostView);

      if (this.mode === "ONLINE_HOST" && this.mqtt && this.mqtt.connected) {
        for (const seat of this._guestSeats()) {
          const g = this.guestPeers[seat];
          if (g && g.clientId) {
            this.mqtt.publish(this._topic("to/" + g.clientId), {
              type: "STATE",
              state: this._buildHostOrLocalView(seat),
            });
          }
        }
        for (let i = 0; i < this.spectators.length; i++) {
          const sp = this.spectators[i];
          if (sp && sp.clientId) {
            this.mqtt.publish(this._topic("to/" + sp.clientId), {
              type: "STATE",
              state: this._buildHostOrLocalView("SPEC", i + 1),
            });
          }
        }
      }
    }

    _sendStateToGuest(seat) {
      if (this.mode !== "ONLINE_HOST" || !this.mqtt || !this.mqtt.connected) return;
      const g = this.guestPeers[seat];
      if (!g || !g.clientId) return;
      this.mqtt.publish(this._topic("to/" + g.clientId), {
        type: "STATE",
        state: this._buildHostOrLocalView(seat),
      });
    }

    _canStartLobby() {
      if (!this.lobbySeats) return false;
      for (const seat of this._seats()) {
        const s = this.lobbySeats[seat];
        if (!s || (!s.isBot && !s.connected)) return false;
      }
      return true;
    }

    _emitStatus(msg, isError) {
      if (this.cb.onStatus) this.cb.onStatus(msg, !!isError);
    }

    _emitEmote(seat, text) {
      if (this.cb.onEmote) this.cb.onEmote(seat, text);
    }

    _emitConnecting(busy, label) {
      if (this.cb.onConnecting) this.cb.onConnecting(!!busy, label || "");
    }

    destroy(silent) {
      this._sessionToken += 1;
      this._clearTimers();
      let sentBye = false;
      if (!silent && this.mqtt && this.mqtt.connected && this.roomCode) {
        if (this.mode === "ONLINE_HOST") {
          this._hidePublic();
          sentBye = this.mqtt.publish(this._topic("room"), { type: "HOST_CLOSED" });
        } else if (this.mode === "ONLINE_GUEST") {
          sentBye = this.mqtt.publish(this._topic("host"), { type: "LEAVE", clientId: this.clientId });
        }
      }
      if (this.mqtt) {
        try { this.mqtt.close(sentBye ? 160 : 0); } catch (_) {}
        this.mqtt = null;
      }
      this.guestPeers = {};
      this.spectators = [];
      this.match = null;
      this.series = null;
      this._specScoredKey = "";
      this._specResetKey = "";
      this.mode = "IDLE";
      this.roomCode = null;
      this.mySeat = null;
      this._joined = false;
      this._guestName = null;
      this._lastGuestSeq = 0;
      this.cipher = null;
      this._chatPub = null;
      this._chatTimes = {};
      this._resetSocial();
      this._resetIdle();
      this._emitConnecting(false, "");
    }

    // --- 1. PRACTICE MODE LOCAL (Offline / Instantâneo) ---

    startPractice(opts) {
      this.destroy(true);
      this.mode = "LOCAL";
      this.mySeat = "A";
      const playerName = (opts.playerName || "Tu").trim() || "Tu";
      const botB = opts.botB || "HA-P2-DAG";
      const botC = opts.botC || "HA-B";
      const botD = opts.botD || botB;

      this.lobbyConfig = configFrom(opts);
      const pickB = defaultBotName(botB, "B", []);
      const pickC = defaultBotName(botC, "C", [pickB.baseName]);
      if (this.lobbyConfig.italiana5) {
        const pickD = defaultBotName(botD, "D", [pickB.baseName, pickC.baseName]);
        const pickE = defaultBotName(opts.botE || botC, "E", [pickB.baseName, pickC.baseName, pickD.baseName]);
        this.lobbySeats = {
          A: { name: playerName, isBot: false, botType: null, botBaseName: null, connected: true },
          B: { name: pickB.fullName, isBot: true, botType: botB, botBaseName: pickB.baseName, connected: true },
          C: { name: pickC.fullName, isBot: true, botType: botC, botBaseName: pickC.baseName, connected: true },
          D: { name: pickD.fullName, isBot: true, botType: botD, botBaseName: pickD.baseName, connected: true },
          E: { name: pickE.fullName, isBot: true, botType: opts.botE || botC, botBaseName: pickE.baseName, connected: true },
        };
        this.series = null;
        this.match = new E.SuecaItaliana5MatchController({
          showPoints: this.lobbyConfig.showPoints,
          meta: this.lobbyConfig.fast ? FAST.meta : E.META,
          seats: this._publicSeats(),
        });
      } else if (this.lobbyConfig.classic4) {
        const pickD = defaultBotName(botD, "D", [pickB.baseName, pickC.baseName]);
        this.lobbySeats = {
          A: { name: playerName, isBot: false, botType: null, botBaseName: null, connected: true },
          B: { name: pickB.fullName, isBot: true, botType: botB, botBaseName: pickB.baseName, connected: true },
          C: { name: pickC.fullName, isBot: true, botType: botC, botBaseName: pickC.baseName, connected: true },
          D: { name: pickD.fullName, isBot: true, botType: botD, botBaseName: pickD.baseName, connected: true },
        };
        this.series = null;
        this.match = new E.Sueca4MatchController({
          showPoints: this.lobbyConfig.showPoints,
          meta: this.lobbyConfig.fast ? 2 : 4,
          seats: this._publicSeats(),
        });
      } else {
        this.lobbySeats = {
          A: { name: playerName, isBot: false, botType: null, botBaseName: null, connected: true },
          B: { name: pickB.fullName, isBot: true, botType: botB, botBaseName: pickB.baseName, connected: true },
          C: { name: pickC.fullName, isBot: true, botType: botC, botBaseName: pickC.baseName, connected: true },
        };
        this.series = this._initSeries(this.lobbyConfig.seriesTotal);
        this.match = new E.MatchController({
          desempate: this.lobbyConfig.desempate,
          showPoints: this.lobbyConfig.showPoints,
          arcade: !!this.lobbyConfig.arcade,
          meta: this.lobbyConfig.fast ? FAST.meta : E.META,
          seats: this._publicSeats(),
        });
      }
      this.match.startMatch();
      this._emitState();
      this._driveBotsIfNeeded();
    }

    startBossMatch(opts) {
      this.destroy(true);
      this.mode = "LOCAL";
      this.mySeat = "A";
      const playerName = (opts.playerName || "Tu").trim() || "Tu";
      const floor = opts.floor;
      this.lobbyConfig = Object.assign(configFrom({
        desempate: "maior",
        showPoints: false,
        fast: !!floor.fast,
        arcade: !!floor.arcade,
        review: !!opts.review,
      }), {
        towerFloor: {
          num: floor.num,
          icon: floor.icon,
          name: floor.name,
          xp: floor.xp,
          title: floor.title || "",
          meta: floor.meta,
          handicap: floor.handicap || 0,
        },
      });
      this.lobbySeats = {
        A: { name: playerName, isBot: false, botType: null, botBaseName: null, connected: true },
        B: { name: floor.bossBName, isBot: true, botType: floor.botB, botBaseName: floor.bossBName, connected: true },
        C: { name: floor.bossCName, isBot: true, botType: floor.botC, botBaseName: floor.bossCName, connected: true },
      };
      this.series = null;
      this.match = new E.MatchController({
        desempate: "maior",
        showPoints: false,
        arcade: !!floor.arcade,
        fixedArcadeMod: floor.fixedArcadeMod || null,
        initialScores: floor.handicap ? { A: 0, B: floor.handicap, C: floor.handicap } : null,
        meta: floor.meta || 5,
        seats: this._publicSeats(),
      });
      this.match.startMatch();
      this._emitState();
      this._driveBotsIfNeeded();
    }

    _savePractice() {
      if (!this.match) return;
      if (this.match.phase === "MATCH_END" && (!this.series || this.series.finishedMatches >= this.series.total)) {
        clearPracticeSave();
        return;
      }
      try {
        localStorage.setItem(PRACTICE_SAVE_KEY, JSON.stringify({
          lobbySeats: this.lobbySeats,
          lobbyConfig: this.lobbyConfig,
          series: this.series,
          match: this.match,
        }));
      } catch (_) {}
    }

    /** Retoma a partida de treino guardada. Devolve false se não houver nenhuma válida. */
    resumePractice() {
      const saved = readPracticeSave();
      if (!saved) return false;
      let match;
      try {
        match = (saved.lobbyConfig && saved.lobbyConfig.italiana5) || (saved.match && saved.match.isItaliana5)
          ? E.SuecaItaliana5MatchController.restore(saved.match)
          : (saved.lobbyConfig && saved.lobbyConfig.classic4) || (saved.match && saved.match.isClassic4)
          ? E.Sueca4MatchController.restore(saved.match)
          : E.MatchController.restore(saved.match);
      } catch (_) {
        clearPracticeSave();
        return false;
      }
      this.destroy(true);
      this.mode = "LOCAL";
      this.mySeat = "A";
      this.lobbyConfig = saved.lobbyConfig;
      this.lobbySeats = saved.lobbySeats;
      this.series = saved.series || null;
      this.match = match;
      this._emitState();
      if (match.phase === "TRICK_END") this._scheduleTrickAdvance();
      else this._driveBotsIfNeeded();
      return true;
    }

    // --- 2. ONLINE HOST (MQTT/WSS com failover automático) ---

    async createOnlineRoom(opts) {
      this.destroy(true);
      const token = this._sessionToken;

      if (typeof global.WebSocket === "undefined") {
        this._emitStatus(T("Este browser não suporta WebSockets para jogo online."), true);
        return;
      }

      this.mode = "ONLINE_HOST";
      this.mySeat = "A";
      const playerName = (opts.playerName || "Anfitrião").trim().slice(0, 18) || "Anfitrião";

      this.lobbyConfig = configFrom(opts);
      this.lobbySeats = {
        A: { name: playerName, isBot: false, botType: null, connected: true, clientId: this.clientId },
        B: { name: "À espera...", isBot: false, botType: null, connected: false, clientId: null },
        C: { name: "À espera...", isBot: false, botType: null, connected: false, clientId: null },
      };
      if (this.lobbyConfig.classic4 || this.lobbyConfig.italiana5) {
        this.lobbySeats.D = { name: "À espera...", isBot: false, botType: null, connected: false, clientId: null };
      }
      if (this.lobbyConfig.italiana5) {
        this.lobbySeats.E = { name: "À espera...", isBot: false, botType: null, connected: false, clientId: null };
      }
      this.match = null;

      this._emitConnecting(true, T("A abrir sala online..."));
      this._emitStatus(T("A abrir sala online..."), false);

      // Tentar brokers por ordem até um ligar com sucesso
      let connectedClient = null;
      let chosenCode = null;
      for (let i = 0; i < BROKERS.length; i++) {
        if (this._sessionToken !== token) return;
        const broker = BROKERS[i];
        const candidateCode = generateRoomCode(i);
        const roomTopic = TOPIC_NS + "/" + candidateCode + "/room";
        const client = new MqttWsClient(broker, {
          autoReconnect: true,
          will: { topic: roomTopic, payload: JSON.stringify({ type: "HOST_CLOSED" }) },
          onMessage: (topic, payloadStr) => this._onHostMessage(topic, payloadStr),
          onDisconnect: () => {
            if (this._sessionToken === token) {
              this._emitStatus(T("Ligação instável — a religar automaticamente..."), true);
            }
          },
          onReconnect: () => {
            if (this._sessionToken === token) {
              this._emitStatus(T("Ligação restabelecida!"), false);
              this._emitState();
            }
          },
        });

        try {
          await client.connect(4500);
          if (this._sessionToken !== token) {
            client.close();
            return;
          }
          connectedClient = client;
          chosenCode = candidateCode;
          break;
        } catch (_) {
          client.close();
        }
      }

      if (this._sessionToken !== token) return;

      if (!connectedClient) {
        this.destroy(true);
        this._emitStatus(T("Sem ligação aos servidores online. Verifica a tua internet e tenta novamente."), true);
        return;
      }

      this.mqtt = connectedClient;
      this.roomCode = chosenCode;
      await this.mqtt.subscribe(this._topic("host"));
      if (this._sessionToken !== token) return;

      if (RoomCipher.available()) {
        const cipher = new RoomCipher();
        try { await cipher.create(); } catch (_) {}
        if (this._sessionToken !== token) return;
        this.cipher = cipher;
      }

      // Monitorizar timeouts de heartbeat dos convidados (25s sem sinal -> offline)
      this._every(5000, () => {
        if (this.mode !== "ONLINE_HOST") return;
        const now = Date.now();
        let changed = false;
        for (const seat of this._guestSeats()) {
          const g = this.guestPeers[seat];
          const s = this.lobbySeats[seat];
          if (g && s && !s.isBot && s.connected && now - g.lastSeen > 25000) {
            s.connected = false;
            changed = true;
            this._emitStatus(s.name + T(" ficou sem ligação."), true);
          }
        }
        const beforeSpecs = this.spectators.length;
        this.spectators = this.spectators.filter((sp) => now - sp.lastSeen <= 25000);
        if (this.spectators.length !== beforeSpecs) changed = true;
        if (changed) this._emitState();
      });

      if (this.lobbyConfig.isPublic) {
        await this.mqtt.subscribe(PUBLIC_TOPIC); // para responder a quem abre a lista
        if (this._sessionToken !== token) return;
        this._every(PUBLIC_EVERY, () => this._announcePublic());
      }
      this.shareProfile();

      this._emitConnecting(false, "");
      this._emitStatus(T("Sala ") + this.roomCode + T(" pronta! Partilha o link ou o código."), false);
      this._emitState();
    }

    _onHostMessage(topic, payloadStr) {
      if (this.mode !== "ONLINE_HOST") return;
      let msg;
      try {
        msg = JSON.parse(payloadStr);
      } catch (_) {
        return;
      }
      if (!msg || typeof msg !== "object") return;

      if (topic === PUBLIC_TOPIC) {
        if (msg.type === "ASK" && Date.now() - (this._asked || 0) > 1000) {
          this._asked = Date.now();
          this._announcePublic();
        }
        return;
      }
      if (msg.type === "JOIN") {
        this._assignGuestSeat(msg.name, msg.clientId, msg.device);
        this._sendChatKey(msg.clientId, msg.pub);
        return;
      }
      const seat = this._seatForClientId(msg.clientId);
      if (!seat) {
        // Verificar se é um espectador na fila (Rei da Mesa)
        const specIdx = this.spectators.findIndex((sp) => sp.clientId === msg.clientId);
        if (specIdx >= 0) {
          const sp = this.spectators[specIdx];
          sp.lastSeen = Date.now();
          if (msg.type === "PING") {
            this.mqtt.publish(this._topic("to/" + msg.clientId), { type: "PONG", ts: msg.ts || Date.now() });
          } else if (msg.type === "SYNC") {
            this.mqtt.publish(this._topic("to/" + msg.clientId), {
              type: "STATE",
              state: this._buildHostOrLocalView("SPEC", specIdx + 1),
            });
          } else if (msg.type === "EMOTE") {
            this._broadcastEmote("SPEC", sp.name + ": " + String(msg.text || "").slice(0, 30));
          } else if (msg.type === "CHAT" && this.cipher) {
            const cipher = this.cipher;
            cipher.open(msg.data).then((text) => { if (cipher === this.cipher) this._postChat("SPEC", text, sp.name); }).catch(() => {});
          } else if (msg.type === "SPEC_GUESS") {
            if ((msg.guess === "WIN" || msg.guess === "FAIL") && this._canSpectatorGuess()) {
              sp.guess = msg.guess;
              this._emitState();
            }
          } else if (msg.type === "LEAVE") {
            this.spectators.splice(specIdx, 1);
            this._emitStatus(sp.name + T(" saiu da fila de espectadores."), false);
            this._emitState();
          }
        }
        return;
      }
      if (this.guestPeers[seat]) {
        this.guestPeers[seat].lastSeen = Date.now();
        if (this.lobbySeats[seat] && !this.lobbySeats[seat].isBot && !this.lobbySeats[seat].connected) {
          this.lobbySeats[seat].connected = true;
          this._emitState();
        }
      }

      if (msg.type === "PING") {
        this.mqtt.publish(this._topic("to/" + msg.clientId), { type: "PONG", ts: msg.ts || Date.now() });
      } else if (msg.type === "SYNC") {
        this._sendStateToGuest(seat);
      } else if (msg.type === "ACTION") {
        this._handleAction(seat, msg.action);
      } else if (msg.type === "EMOTE") {
        this._broadcastEmote(seat, msg.text);
      } else if (msg.type === "CHAT" && this.cipher) {
        const cipher = this.cipher;
        cipher.open(msg.data).then((text) => { if (cipher === this.cipher) this._postChat(seat, text); }).catch(() => {});
      } else if (msg.type === "PROFILE" && this.cipher) {
        const cipher = this.cipher;
        cipher.open(msg.data).then((body) => {
          if (cipher !== this.cipher || this._seatForClientId(msg.clientId) !== seat || !cleanProfile(body)) return;
          this.profiles[seat] = cleanProfile(body);
          this._sendProfiles();
        }).catch(() => {});
      } else if (msg.type === "FRIEND" && this._seats().includes(msg.to)) {
        this._relayFriend(seat, msg.to, msg.data);
      } else if (msg.type === "LEAVE") {
        this._handleGuestLeave(seat, msg.clientId);
      }
    }

    _seatForClientId(guestClientId) {
      if (!guestClientId) return null;
      for (const seat of this._guestSeats()) {
        if (this.guestPeers[seat] && this.guestPeers[seat].clientId === guestClientId) {
          return seat;
        }
      }
      return null;
    }

    _handleGuestLeave(seat, guestClientId) {
      const g = this.guestPeers[seat];
      if (!g || g.clientId !== guestClientId) return;
      const oldName = g.name;
      delete this.guestPeers[seat];
      if (this.lobbySeats && this.lobbySeats[seat] && !this.lobbySeats[seat].isBot) {
        this.lobbySeats[seat].connected = false;
        if (this.rematchReady) this.rematchReady[seat] = false;
        if (!this.match) {
          this.lobbySeats[seat].name = "À espera...";
          this.lobbySeats[seat].clientId = null;
          delete this.profiles[seat];
        }
      }
      this._emitStatus(oldName + T(" saiu da mesa."), false);
      // Se estamos no lobby e há alguém na fila de espectadores, promove logo para a cadeira livre
      if (!this.match && this.spectators.length > 0 && !this.lobbySeats[seat].isBot) {
        const next = this.spectators.shift();
        this._seatFromSpectator(seat, next);
      }
      this._emitState();
    }

    _seatFromSpectator(seat, sp) {
      this.guestPeers[seat] = {
        clientId: sp.clientId,
        name: sp.name,
        lastSeen: Date.now(),
      };
      this.lobbySeats[seat] = {
        name: sp.name,
        isBot: false,
        botType: null,
        botBaseName: null,
        connected: true,
        clientId: sp.clientId,
        device: sp.device || "",
      };
      this._idle[seat] = { tricks: 0, bids: 0, back: false };
      delete this.profiles[seat];
      if (this.mqtt && this.mqtt.connected) {
        this.mqtt.publish(this._topic("to/" + sp.clientId), {
          type: "WELCOME",
          seat,
          roomCode: this.roomCode,
        });
      }
    }

    /** Rotação Rei da Mesa: substitui o convidado com menos pontos pelo 1.º da fila. */
    _rotateKingOfTable() {
      if (this.mode !== "ONLINE_HOST" || !this.match || this.spectators.length === 0) return;
      const guests = this._guestSeats();
      const sc = this.match.scores || { A: 0, B: 0, C: 0, D: 0 };
      let outSeat = guests.find((s) => this.lobbySeats[s] && this.lobbySeats[s].isBot) || null;
      if (!outSeat) {
        outSeat = guests.slice().sort((a, b) => (sc[a] || 0) - (sc[b] || 0))[0];
      }

      const outgoing = this.guestPeers[outSeat];
      const outgoingSeat = this.lobbySeats[outSeat];
      const incoming = this.spectators.shift();

      if (outgoing && outgoingSeat && !outgoingSeat.isBot && outgoingSeat.connected) {
        this.spectators.push({
          clientId: outgoing.clientId,
          name: outgoing.name,
          device: outgoingSeat.device || "",
          lastSeen: Date.now(),
          prophetPts: 0,
          guess: null,
          lastGuessResult: null,
        });
        if (this.mqtt && this.mqtt.connected) {
          this.mqtt.publish(this._topic("to/" + outgoing.clientId), {
            type: "WELCOME",
            seat: "SPEC",
            roomCode: this.roomCode,
          });
        }
      }
      this._seatFromSpectator(outSeat, incoming);
      this.match.config.seats = this._publicSeats();
      this._emitStatus(T("Rei da Mesa: ") + incoming.name + T(" entrou na mesa!"), false);
    }

    _assignGuestSeat(rawName, guestClientId, rawDevice) {
      if (!guestClientId || typeof guestClientId !== "string") return;
      const name = String(rawName || "Amigo").trim().slice(0, 18) || "Amigo";
      const device = typeof rawDevice === "string" ? rawDevice.slice(0, 64) : "";
      const refuse = (message) => this.mqtt.publish(this._topic("to/" + guestClientId), { type: "ERROR", fatal: true, message });
      if (this._banned.has(guestClientId) || (device && this._banned.has(device))) {
        refuse("O anfitrião tirou-te desta mesa.");
        return;
      }
      let assigned = null;
      let isReconnect = false;

      // 0. Quem saiu por estar ausente volta para o lugar que o bot guardou, uma vez por partida
      const out = this._out[guestClientId];
      const sameMatch = !!out && !!this.match && this.match.matchId === out.matchId;
      if (sameMatch && out.final) {
        refuse("Ficaste ausente vezes de mais. Já não podes voltar a esta partida.");
        return;
      }
      if (out && this.lobbySeats[out.seat].standIn === guestClientId) assigned = out.seat;

      // 1. Reconexão se o mesmo clientId já tinha cadeira
      if (!assigned) for (const seat of this._guestSeats()) {
        const s = this.lobbySeats[seat];
        if (s && !s.isBot && s.clientId && s.clientId === guestClientId) {
          assigned = seat;
          isReconnect = true;
          break;
        }
      }
      // 2. Cadeira livre humana (no lobby ou desconectada durante a partida)
      if (!assigned) {
        for (const seat of this._guestSeats()) {
          const s = this.lobbySeats[seat];
          if (s && !s.isBot && !s.connected) {
            assigned = seat;
            break;
          }
        }
      }

      // 0b. Se já está na fila de espectadores, atualizar e reenviar WELCOME
      const existingSpec = this.spectators.find((sp) => sp.clientId === guestClientId);
      if (existingSpec) {
        existingSpec.name = name;
        existingSpec.lastSeen = Date.now();
        this.mqtt.publish(this._topic("to/" + guestClientId), {
          type: "WELCOME",
          seat: "SPEC",
          roomCode: this.roomCode,
        });
        this._emitState();
        return;
      }

      if (!assigned) {
        // Mesa cheia (3 jogadores) -> entrar como Espectador na fila Rei da Mesa!
        if (this.spectators.length >= 8) {
          refuse("A mesa e a fila de espectadores já estão cheias.");
          return;
        }
        this.spectators.push({
          clientId: guestClientId,
          name,
          device,
          lastSeen: Date.now(),
          prophetPts: 0,
          guess: null,
          lastGuessResult: null,
        });
        this.mqtt.publish(this._topic("to/" + guestClientId), {
          type: "WELCOME",
          seat: "SPEC",
          roomCode: this.roomCode,
        });
        this._emitStatus(name + T(" entrou a assistir (fila Rei da Mesa)!"), false);
        this._emitState();
        return;
      }
      if (!isReconnect) {
        this._idle[assigned] = { tricks: 0, bids: 0, back: sameMatch };
        delete this.profiles[assigned];
      }

      this.guestPeers[assigned] = {
        clientId: guestClientId,
        name,
        lastSeen: Date.now(),
      };
      this.lobbySeats[assigned] = {
        name,
        isBot: false,
        botType: null,
        connected: true,
        clientId: guestClientId,
        device,
      };
      if (this.match) {
        this.match.config.seats = this._publicSeats();
      }

      this.mqtt.publish(this._topic("to/" + guestClientId), {
        type: "WELCOME",
        seat: assigned,
        roomCode: this.roomCode,
      });

      if (!isReconnect) {
        this._emitStatus(name + T(" sentou-se na mesa!"), false);
      } else {
        this._emitStatus(name + T(" voltou a ligar-se!"), false);
      }
      this._emitState();
    }

    configureLobbySeat(seat, isBot, botType) {
      if (this.mode !== "ONLINE_HOST" || !this._guestSeats().includes(seat)) return;
      if (isBot) {
        if (this.guestPeers[seat]) {
          const kickedId = this.guestPeers[seat].clientId;
          if (this.mqtt && this.mqtt.connected && kickedId) {
            this.mqtt.publish(this._topic("to/" + kickedId), {
              type: "KICKED",
              message: "A cadeira foi ocupada por um bot.",
            });
          }
          delete this.guestPeers[seat];
        }
        delete this.profiles[seat];
        const bt = botType || "HA-P2-DAG";
        const otherBases = this._seats()
          .filter((s) => s !== seat && this.lobbySeats[s] && this.lobbySeats[s].botBaseName)
          .map((s) => this.lobbySeats[s].botBaseName);
        const curBase = this.lobbySeats[seat] && this.lobbySeats[seat].isBot ? this.lobbySeats[seat].botBaseName : null;
        const picked = defaultBotName(bt, seat, otherBases, curBase);
        this.lobbySeats[seat] = {
          name: picked.fullName,
          isBot: true,
          botType: bt,
          botBaseName: picked.baseName,
          connected: true,
          clientId: null,
        };
      } else {
        this.lobbySeats[seat] = {
          name: "À espera...",
          isBot: false,
          botType: null,
          botBaseName: null,
          connected: false,
          clientId: null,
        };
      }
      if (this.match) {
        this.match.config.seats = this._publicSeats();
        this._emitState();
        this._driveBotsIfNeeded();
      } else {
        this._emitState();
      }
    }

    updateLobbyConfig(partial) {
      if (this.mode !== "ONLINE_HOST" || this.match) return;
      Object.assign(this.lobbyConfig, partial);
      this._emitState();
    }

    startOnlineMatch() {
      if (this.mode !== "ONLINE_HOST") return;
      if (!this._canStartLobby()) {
        this._emitStatus(T("Faltam jogadores! Convida amigos ou coloca um Bot nas cadeiras livres."), true);
        return;
      }
      if (this.lobbyConfig.italiana5) {
        this.series = null;
        this.match = new E.SuecaItaliana5MatchController({
          showPoints: this.lobbyConfig.showPoints,
          meta: this.lobbyConfig.fast ? FAST.meta : E.META,
          seats: this._publicSeats(),
        });
      } else if (this.lobbyConfig.classic4) {
        this.series = null;
        this.match = new E.Sueca4MatchController({
          showPoints: this.lobbyConfig.showPoints,
          meta: this.lobbyConfig.fast ? 2 : 4,
          seats: this._publicSeats(),
        });
      } else {
        this.series = this._initSeries(this.lobbyConfig.seriesTotal);
        this.match = new E.MatchController({
          desempate: this.lobbyConfig.desempate,
          showPoints: this.lobbyConfig.showPoints,
          arcade: !!this.lobbyConfig.arcade,
          meta: this.lobbyConfig.fast ? FAST.meta : E.META,
          seats: this._publicSeats(),
        });
      }
      this._resetIdle();
      this.match.startMatch();
      this._emitState();
      this._driveBotsIfNeeded();
    }

    // --- 3. ONLINE GUEST ---

    async joinOnlineRoom(rawCode, playerName) {
      this.destroy(true);
      const token = this._sessionToken;

      if (typeof global.WebSocket === "undefined") {
        this._emitStatus(T("Este browser não suporta WebSockets para jogo online."), true);
        return;
      }

      const cleanCode = parseRoomCode(rawCode);
      if (cleanCode.length < 4) {
        this._emitStatus(T("Código de sala inválido (deve ter 5 letras/números)."), true);
        return;
      }

      this.mode = "ONLINE_GUEST";
      this.roomCode = cleanCode;
      this._joined = false;
      this._lastGuestSeq = 0;
      const name = String(playerName || "Amigo").trim().slice(0, 18) || "Amigo";
      this._guestName = name;

      const broker = brokerForCode(cleanCode);
      this._emitConnecting(true, T("A ligar à sala ") + cleanCode + "...");
      this._emitStatus(T("A ligar à sala ") + cleanCode + "...", false);

      const client = new MqttWsClient(broker, {
        autoReconnect: true,
        onMessage: (topic, payloadStr) => this._onGuestMessage(topic, payloadStr),
        onDisconnect: () => {
          if (this._sessionToken === token && this._joined) {
            this._emitStatus(T("Ligação perdida — a tentar religar à sala ") + cleanCode + "...", true);
          }
        },
        onReconnect: () => {
          if (this._sessionToken === token && this.mode === "ONLINE_GUEST") {
            this._sendJoinPacket();
          }
        },
      });
      this.mqtt = client;

      try {
        await client.connect(6000);
      } catch (_) {
        if (this._sessionToken !== token) return;
        this.destroy(true);
        this._emitStatus(T("Não foi possível ligar ao servidor online. Verifica a internet e tenta novamente."), true);
        return;
      }

      if (this._sessionToken !== token) return;

      // Subscrever tópico privado + tópico de sala ANTES de enviar JOIN
      await Promise.all([
        client.subscribe(this._topic("to/" + this.clientId)),
        client.subscribe(this._topic("room")),
      ]);

      if (this._sessionToken !== token) return;

      if (RoomCipher.available()) {
        this.cipher = new RoomCipher();
        try {
          this._chatPub = await this.cipher.publicKey();
          this._device = await deviceTag(cleanCode);
        } catch (_) {}
        if (this._sessionToken !== token) return;
      }

      // Enviar JOIN com retries automáticos até receber WELCOME (máx ~9s)
      this._sendJoinPacket();
      this._joinRetryTimer = setInterval(() => {
        if (this._sessionToken !== token || this._joined) {
          clearInterval(this._joinRetryTimer);
          this._joinRetryTimer = null;
          return;
        }
        this._sendJoinPacket();
      }, 1500);

      this._joinTimeoutTimer = setTimeout(() => {
        if (this._sessionToken !== token || this._joined) return;
        this.destroy(true);
        this._emitStatus(T("Sala ") + cleanCode + T(" não encontrada ou o anfitrião já saiu. Confirma o código!"), true);
      }, 9000);

      // Heartbeat a cada 8s para manter o anfitrião atualizado
      this._every(8000, () => {
        if (this.mode === "ONLINE_GUEST" && this._joined && this.mqtt && this.mqtt.connected) {
          this.mqtt.publish(this._topic("host"), {
            type: "PING",
            clientId: this.clientId,
            ts: Date.now(),
          });
        }
      });
    }

    _sendJoinPacket() {
      if (!this.mqtt || !this.mqtt.connected || !this.roomCode) return;
      this.mqtt.publish(this._topic("host"), {
        type: "JOIN",
        name: this._guestName || "Amigo",
        clientId: this.clientId,
        pub: this._chatPub,
        device: this._device,
      });
    }

    _onGuestMessage(topic, payloadStr) {
      if (this.mode !== "ONLINE_GUEST") return;
      let msg;
      try {
        msg = JSON.parse(payloadStr);
      } catch (_) {
        return;
      }
      if (!msg || typeof msg !== "object") return;

      if (msg.type === "WELCOME") {
        const firstJoin = !this._joined;
        this._joined = true;
        const prevSeat = this.mySeat;
        this.mySeat = msg.seat;
        if (this._joinRetryTimer) {
          clearInterval(this._joinRetryTimer);
          this._joinRetryTimer = null;
        }
        if (this._joinTimeoutTimer) {
          clearTimeout(this._joinTimeoutTimer);
          this._joinTimeoutTimer = null;
        }
        this._emitConnecting(false, "");
        if (msg.seat === "SPEC") {
          this._emitStatus(T("A assistir à mesa (fila Rei da Mesa)!"), false);
        } else if (prevSeat === "SPEC") {
          this._emitStatus(T("Rei da Mesa! Entraste na cadeira ") + msg.seat + "!", false);
        } else if (firstJoin) {
          this._emitStatus(T("Ligado à mesa! Estás na cadeira ") + msg.seat + ".", false);
        } else {
          this._emitStatus(T("Religado à mesa (cadeira ") + msg.seat + ")!", false);
        }
      } else if (msg.type === "STATE" && msg.state) {
        if (typeof msg.state.seq === "number" && msg.state.seq < this._lastGuestSeq) {
          return; // Ignorar pacote atrasado fora de ordem
        }
        if (typeof msg.state.seq === "number") {
          this._lastGuestSeq = msg.state.seq;
        }
        if (this._joined || msg.state.viewerSeat) {
          if (!this._joined) {
            this._joined = true;
            this.mySeat = msg.state.viewerSeat;
            if (this._joinRetryTimer) { clearInterval(this._joinRetryTimer); this._joinRetryTimer = null; }
            if (this._joinTimeoutTimer) { clearTimeout(this._joinTimeoutTimer); this._joinTimeoutTimer = null; }
            this._emitConnecting(false, "");
          }
          // Garantir que convidado nunca é renderizado como anfitrião
          msg.state.mode = "ONLINE_GUEST";
          if (this.cb.onState) this.cb.onState(msg.state);
        }
      } else if (msg.type === "EMOTE") {
        this._emitEmote(msg.seat, msg.text);
      } else if (msg.type === "FRIEND" && E.JOGADORES_5.includes(msg.from) && typeof msg.data === "string") {
        this._onFriend(msg.from, msg.data);
      } else if (msg.type === "CHAT" || msg.type === "CHAT_KEY" || msg.type === "PROFILES") {
        this._onChatPacket(msg);
      } else if (msg.type === "HOST_CLOSED") {
        this.destroy(true);
        this._emitStatus(T("O anfitrião fechou a sala."), true);
        if (this.cb.onState) this.cb.onState(null);
      } else if (msg.type === "KICKED") {
        const room = this.roomCode;
        this.destroy(true);
        this._emitStatus(msg.message || T("Foste removido da mesa pelo anfitrião."), true);
        if (this.cb.onState) this.cb.onState(null);
        if (msg.canReturn && this.cb.onCanReturn) this.cb.onCanReturn(room);
      } else if (msg.type === "ERROR") {
        this._emitStatus(msg.message || T("Erro na sala."), true);
        if (msg.fatal) {
          this.destroy(true);
          if (this.cb.onState) this.cb.onState(null);
        }
      }
    }

    // --- AÇÕES DO JOGADOR ---

    sendAction(action) {
      if (this.mode === "ONLINE_GUEST") {
        if (this.mqtt && this.mqtt.connected && this._joined) {
          this.mqtt.publish(this._topic("host"), {
            type: "ACTION",
            clientId: this.clientId,
            action,
          });
        } else {
          this._emitStatus(T("Sem ligação à mesa. Aguarda a religação..."), true);
        }
        return;
      }
      if (this.mode === "LOCAL" || this.mode === "ONLINE_HOST") {
        this.comeBack();
        this._handleAction(this.mySeat, action);
      }
    }

    sendSpectatorGuess(guess) {
      if (this.mode === "ONLINE_GUEST" && this.mySeat === "SPEC") {
        if (this.mqtt && this.mqtt.connected && this._joined) {
          this.mqtt.publish(this._topic("host"), {
            type: "SPEC_GUESS",
            clientId: this.clientId,
            guess,
          });
        }
      }
    }

    rematch() {
      if (this.mode === "LOCAL" || this.mode === "ONLINE_HOST") {
        this._handleAction("A", { kind: "REMATCH" });
      }
    }

    setRematchReady(ready) {
      if (this.mode === "ONLINE_HOST" || this.mode === "ONLINE_GUEST") {
        this.sendAction({ kind: "REMATCH_READY", ready: !!ready });
      }
    }

    sendEmote(text) {
      if (this.mode === "ONLINE_GUEST") {
        if (this.mqtt && this.mqtt.connected && this._joined) {
          this.mqtt.publish(this._topic("host"), {
            type: "EMOTE",
            clientId: this.clientId,
            text,
          });
        }
        return;
      }
      if (this.mode === "LOCAL" || this.mode === "ONLINE_HOST") {
        this._broadcastEmote(this.mySeat, text);
      }
    }

    _broadcastEmote(seat, text) {
      const clean = String(text || "").slice(0, 40);
      this._emitEmote(seat, clean);
      if (this.mode === "ONLINE_HOST" && this.mqtt && this.mqtt.connected) {
        this.mqtt.publish(this._topic("room"), { type: "EMOTE", seat, text: clean });
      }
    }

    _scheduleTrickAdvance() {
      const lastNum = this.match.isItaliana5 ? 8 : 10;
      const delay = this.match.trickNumber === lastNum ? 1500 : 1200;
      this._after(delay, () => {
        if (!this.match) return;
        this.match.advanceAfterTrick();
        this._emitState();
        this._driveBotsIfNeeded();
      });
    }

    _handleAction(seat, action) {
      if (!this.match || !action) return;
      try {
        if (action.kind === "PASS_CARDS") {
          this.match.applyPass(seat, action.cards || []);
        } else if (action.kind === "BID") {
          this.match.applyBid(seat, action.bid);
        } else if (action.kind === "PASS") {
          this.match.applyBid(seat, null);
        } else if (action.kind === "PASS_ALL") {
          this.match.setAuctionSkip(seat, true);
        } else if (action.kind === "CANCEL_PASS_ALL") {
          this.match.setAuctionSkip(seat, false);
        } else if (action.kind === "TRUMP") {
          this.match.applyTrump(seat, action.suit, action.raiseTo);
        } else if (action.kind === "CALL_PARTNER") {
          this.match.applyCall(seat, action.suit, action.card);
        } else if (action.kind === "EXCHANGE") {
          this.match.applyExchange(seat, action.discards || []);
        } else if (action.kind === "PLAY_CARD") {
          const res = this.match.applyPlay(seat, action.card);
          if (!this._timeout) this._idle[seat].tricks = 0;
          this._emitState();
          if (res && res.trickComplete) {
            this._scheduleTrickAdvance();
            return;
          }
        } else if (action.kind === "NEXT_ROUND") {
          if (this.match.phase === "ROUND_END" && seat === "A") {
            this.match.nextRound();
          }
        } else if (action.kind === "REMATCH_READY") {
          if (this.match.phase === "MATCH_END" && this._seats().includes(seat)) {
            this.rematchReady = this.rematchReady || { A: false, B: false, C: false, D: false };
            this.rematchReady[seat] = !!action.ready;
          }
        } else if (action.kind === "REMATCH") {
          if (this.match.phase === "MATCH_END" && seat === "A") {
            this._recordSeriesIfMatchEnd();
            if (this.series) {
              if (this.series.finishedMatches >= this.series.total) {
                this.series = this._initSeries(this.series.total);
              } else {
                this.series.current += 1;
              }
            }
            if (this.mode === "ONLINE_HOST" && this.spectators.length > 0) {
              this._rotateKingOfTable();
            }
            this.rematchReady = { A: false, B: false, C: false, D: false };
            this._resetIdle();
            this.match.startMatch();
          }
        }
        if (!this._timeout && ["BID", "PASS", "PASS_ALL"].includes(action.kind)) this._idle[seat].bids = 0;
      } catch (err) {
        if (seat === this.mySeat) {
          this._emitStatus(err.message, true);
        } else if (this.guestPeers[seat] && this.mqtt && this.mqtt.connected) {
          this.mqtt.publish(this._topic("to/" + this.guestPeers[seat].clientId), {
            type: "ERROR",
            message: err.message,
          });
        }
        return;
      }
      try {
        this._emitState();
      } catch (uiErr) {
        if (typeof console !== "undefined" && console.error) console.error("Erro ao atualizar interface:", uiErr);
      }
      this._driveBotsIfNeeded();
    }

    _driveBotsIfNeeded() {
      if (!this.match) return;
      const phase = this.match.phase;
      // Com o anfitrião ausente ninguém carregava em "Próxima Ronda"
      if (phase === "ROUND_END" && this._botPlays("A")) {
        const round = this.match.roundNumber;
        this._after(12000, () => {
          if (this.match && this.match.phase === "ROUND_END" && this.match.roundNumber === round && this._botPlays("A")) this._handleAction("A", { kind: "NEXT_ROUND" });
        });
        return;
      }
      if (phase === "PASS") {
        for (const s of E.JOGADORES) {
          if (this._botPlays(s) && (!this.match.passSelections || !this.match.passSelections[s])) {
            this._after(280, () => {
              if (!this.match || this.match.phase !== "PASS" || !this._botPlays(s) || (this.match.passSelections && this.match.passSelections[s])) return;
              this._handleAction(s, { kind: "PASS_CARDS", cards: E.pickBotPassCards(this.match.hands[s]) });
            });
          }
        }
        return;
      }
      if (phase !== "AUCTION" && phase !== "TRUMP" && phase !== "CALL" && phase !== "EXCHANGE" && phase !== "PLAY") {
        return;
      }
      const turnSeat = this.match.currentTurn;
      if (!turnSeat) return;
      const seatCfg = this.match.config.seats[turnSeat];
      if (!seatCfg) return;

      // Se um jogador humano escolheu "Passar até ao fim do leilão", passa automaticamente na sua vez
      if (!this._botPlays(turnSeat)) {
        if (phase === "AUCTION" && this.match.auctionSkipped && this.match.auctionSkipped[turnSeat]) {
          this._after(320, () => {
            if (
              !this.match ||
              this.match.phase !== "AUCTION" ||
              this.match.currentTurn !== turnSeat ||
              !this.match.auctionSkipped[turnSeat]
            ) {
              return;
            }
            this._handleAction(turnSeat, { kind: "PASS" });
          });
        }
        return;
      }

      const botType = seatCfg.botType || IDLE_BOT;
      const delay = phase === "PLAY" ? 650 : phase === "AUCTION" ? 700 : 850;

      this._after(delay, () => {
        if (!this.match || this.match.phase !== phase || this.match.currentTurn !== turnSeat || !this._botPlays(turnSeat)) {
          return;
        }
        try {
          if (phase === "AUCTION") {
            if (this.match.isItaliana5) {
              const vista = this.match.getBotAuctionVista(turnSeat);
              const bid = B.decideBidItaliana(vista);
              this._handleAction(turnSeat, bid === null ? { kind: "PASS" } : { kind: "BID", bid });
            } else {
              const vista = this.match.getBotAuctionVista(turnSeat);
              const bid = B.decideBid(botType, vista, this.match.config.desempate);
              this._handleAction(turnSeat, bid === null ? { kind: "PASS" } : { kind: "BID", bid });
            }
          } else if (phase === "CALL") {
            const call = B.decideCallItaliana(this.match.hands[turnSeat]);
            this._handleAction(turnSeat, { kind: "CALL_PARTNER", suit: call.suit, card: call.card });
          } else if (phase === "TRUMP") {
            const suit = B.decideTrump(botType, this.match.hands[turnSeat]);
            const raiseTo = B.decideRaise(
              botType,
              this.match.getBotAuctionVista(turnSeat),
              this.match.config.desempate,
              this.match.aposta,
              this.match.getRaiseOptions()
            );
            this._handleAction(turnSeat, { kind: "TRUMP", suit, raiseTo });
          } else if (phase === "EXCHANGE") {
            const discards = B.decideExchange(botType, this.match.hands[turnSeat], this.match.trump);
            this._handleAction(turnSeat, { kind: "EXCHANGE", discards });
          } else if (phase === "PLAY") {
            const vista = this.match.getBotPlayVista(turnSeat);
            const card = this.match.isItaliana5
              ? B.decidePlayItaliana(vista)
              : this.match.isClassic4
              ? B.decidePlay2v2(vista)
              : B.decidePlay(botType, vista);
            this._handleAction(turnSeat, { kind: "PLAY_CARD", card });
          }
        } catch (botErr) {
          if (typeof console !== "undefined" && console.error) console.error("Erro na jogada do bot, a usar fallback:", botErr);
          if (phase === "AUCTION") this._handleAction(turnSeat, { kind: "PASS" });
          else if (phase === "CALL") this._handleAction(turnSeat, { kind: "CALL_PARTNER", suit: "C", card: "AC" });
          else if (phase === "TRUMP") this._handleAction(turnSeat, { kind: "TRUMP", suit: "C" });
          else if (phase === "EXCHANGE") this._handleAction(turnSeat, { kind: "EXCHANGE", discards: [] });
          else if (phase === "PLAY") {
            const leg = E.legais(this.match.hands[turnSeat], this.match.currentTrick);
            if (leg.length) this._handleAction(turnSeat, { kind: "PLAY_CARD", card: leg[0] });
          }
        }
      });
    }

    exportJSONL() {
      return this.match ? this.match.exportJSONL() : "";
    }

    getRoundLogs() {
      return this.match ? this.match.roundLogs.slice() : [];
    }
  }

  global.SuecaNet = {
    SessionManager,
    RoomCipher,
    MqttWsClient,
    BROKERS,
    parseRoomCode,
    brokerForCode,
    generateRoomCode,
    defaultBotName,
    readPracticeSave,
    watchPublic,
  };
})(window);
