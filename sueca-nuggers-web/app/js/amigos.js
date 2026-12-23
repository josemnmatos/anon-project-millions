/* Sueca Nuggers — Amigos e estado online, sem servidor.
 * Cada conta tem um código de amigo aleatório. Do código saem, por SHA-256, dois tópicos MQTT (presença e
 * caixa de entrada) e uma chave AES-GCM: quem não tem o código não sabe de quem é o tópico nem lê o conteúdo.
 * As mensagens não ficam guardadas nos brokers, por isso um pedido só chega quando os dois estão ligados;
 * enquanto não houver resposta, é reenviado sempre que o amigo aparece.
 * Usa dois brokers ao mesmo tempo, para continuar a funcionar se um falhar. */
(function (global) {
  "use strict";

  const I = global.SuecaI18n;
  const T = I.T;

  const N = global.SuecaNet;
  const TOPIC_NS = "sueca-nuggers-v2/amigos/";
  const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const CODE_LEN = 12;
  const MAX_FRIENDS = 50;
  const MAX_REQUESTS = 20;
  const HEARTBEAT_MS = 25000;
  const TIMEOUT_MS = 150000; // os browsers abrandam separadores escondidos até 1 sinal por minuto
  const RESEND_MS = 20000;

  const session = Math.random().toString(36).slice(2, 10);
  const derived = new Map(); // código -> Promise<{ presence, inbox, key }>
  let api = null; // { get, update, activity, onChange, notify }, dado por conta.js
  let run = 0; // muda a cada start/stop, para ignorar respostas antigas
  let me = null; // { code, keys }
  let links = []; // [{ client, off }]
  let topics = new Map(); // tópico de presença -> código do amigo
  let seen = {}; // código -> { sid: { at, activity } }
  let sentAdd = {}; // código -> hora do último pedido
  let timers = [];
  let lastActivity = "";
  let lastCloudBeat = 0;
  let lastCloudFetch = 0;

  // --- Códigos e cifra ---

  function newCode() {
    let out = "";
    while (out.length < CODE_LEN) {
      const b = crypto.getRandomValues(new Uint8Array(1))[0];
      if (b < ALPHABET.length * 8) out += ALPHABET[b % ALPHABET.length];
    }
    return out;
  }

  const cleanCode = (raw) => String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const validCode = (code) => typeof code === "string" && code.length === CODE_LEN && [...code].every((c) => ALPHABET.includes(c));
  const showCode = (code) => code.match(/.{4}/g).join("-");
  const cleanName = (name) => String(name || "").trim().slice(0, 18) || T("Amigo");

  const sha = (text) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const hex = (buf) => Array.from(new Uint8Array(buf).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");

  function derive(code) {
    if (!derived.has(code)) {
      derived.set(code, (async () => ({
        presence: TOPIC_NS + hex(await sha("presenca|" + code)),
        inbox: TOPIC_NS + hex(await sha("caixa|" + code)),
        key: await crypto.subtle.importKey("raw", await sha("chave|" + code), "AES-GCM", false, ["encrypt", "decrypt"]),
      }))());
    }
    return derived.get(code);
  }

  async function seal(key, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
    return btoa(String.fromCharCode(...iv, ...data));
  }

  async function open(key, text) {
    if (text.length > 2000) return null;
    try {
      const raw = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(0, 12) }, key, raw.slice(12));
      const msg = JSON.parse(new TextDecoder().decode(plain));
      return msg && typeof msg === "object" ? msg : null;
    } catch (_) {
      return null;
    }
  }

  // --- Envio ---

  async function sendTo(code, msg) {
    const to = await derive(code);
    const text = await seal(to.key, msg);
    for (const l of links) l.client.publish(to.inbox, text);
  }

  function sendAdd(code) {
    if (Date.now() - (sentAdd[code] || 0) < RESEND_MS) return;
    sentAdd[code] = Date.now();
    sendTo(code, { t: "ADD", code: me.code, name: api.get().name });
  }

  /** Aceite de um pedido feito à mesa: leva o meu código, que a outra pessoa ainda não tem, e a senha que ela criou. */
  function sendToken(friend) {
    if (!links.length || Date.now() - (sentAdd[friend.code] || 0) < RESEND_MS) return;
    sentAdd[friend.code] = Date.now();
    sendTo(friend.code, { t: "OK", code: me.code, name: api.get().name, tok: friend.tok });
  }

  async function announce() {
    const acc = api.get();
    if (!me || !acc) return;
    lastActivity = api.activity();
    for (const l of links.slice()) {
      l.client.publish(me.keys.presence, await seal(me.keys.key, { t: "ON", sid: l.sid, name: acc.name, activity: lastActivity }));
    }
  }

  // --- Receção ---

  function friendOf(code) {
    const acc = api.get();
    return acc && (acc.friends || []).find((f) => f.code === code);
  }

  function isOnline(code) {
    const now = Date.now();
    return Object.values(seen[code] || {}).some((s) => now - s.at < TIMEOUT_MS);
  }

  function activityOf(code) {
    const live = Object.values(seen[code] || {}).sort((a, b) => b.at - a.at)[0];
    return live ? live.activity : "";
  }

  function onPresence(code, msg) {
    const friend = friendOf(code);
    if (!friend || typeof msg.sid !== "string") return;
    const was = isOnline(code);
    if (msg.t === "OFF") {
      if (seen[code]) delete seen[code][msg.sid];
      api.update((acc) => {
        const f = acc.friends.find((x) => x.code === code);
        if (f) f.seen = Date.now();
      });
    } else if (msg.t === "ON") {
      seen[code] = seen[code] || {};
      seen[code][msg.sid] = { at: Date.now(), activity: String(msg.activity || "").slice(0, 40) };
      const name = cleanName(msg.name);
      const lastSeen = friend.seen || 0;
      if (friend.name !== name || Date.now() - lastSeen > 60000) {
        api.update((acc) => {
          const f = acc.friends.find((x) => x.code === code);
          if (f) { f.name = name; f.seen = Date.now(); }
        });
      }
      if (friend.tok) sendToken(friend); // ainda não confirmou que recebeu
      else if (!friend.ok) sendAdd(code);
      else if (!was && Date.now() - lastSeen > 300000) api.notify(name + T(" está online"));
    }
    api.onChange();
  }

  function onInbox(msg) {
    if (msg.t === "Q" && validCode(msg.code)) {
      const known = friendOf(msg.code);
      if (known && known.tok) api.update((a) => { delete a.friends.find((f) => f.code === msg.code).tok; });
      if (known) announce();
      else sendTo(msg.code, { t: "BYE", code: me.code }); // já não somos amigos
      return;
    }
    if (!validCode(msg.code) || msg.code === me.code) return;
    const friend = friendOf(msg.code);
    const name = cleanName(msg.name);

    if (msg.t === "ADD") {
      if (friend) {
        const fresh = !friend.ok;
        accept(msg.code, name);
        if (fresh) api.notify(T("Tu e ") + name + T(" já são amigos!"));
        return;
      }
      const acc = api.get();
      if ((acc.blocked || []).includes(msg.code)) return;
      if ((acc.requests || []).some((r) => r.code === msg.code) || (acc.requests || []).length >= MAX_REQUESTS) return;
      api.update((a) => { a.requests = (a.requests || []).concat({ code: msg.code, name }); });
      api.notify(name + T(" quer ser teu amigo. Vê em Amigos."));
    } else if (msg.t === "OK" && msg.tok) {
      // Só entra na lista quem responde com a senha de um pedido que eu fiz
      const acc = api.get();
      const asked = (acc.asked || []).includes(msg.tok);
      if (!asked && !friend) return;
      const fresh = !friend || !friend.ok;
      if (fresh && !asked) return;
      if (fresh) {
        if (!friend && (acc.friends || []).length >= MAX_FRIENDS) return;
        api.update((a) => {
          a.asked = (a.asked || []).filter((t) => t !== msg.tok);
          a.friends = (a.friends || []).filter((f) => f.code !== msg.code).concat({ code: msg.code, name, ok: true });
        });
        api.notify(name + T(" aceitou o teu pedido!"));
        watch(msg.code).then(announce);
      }
      sendTo(msg.code, { t: "Q", code: me.code });
    } else if (msg.t === "OK" && friend && !friend.ok) {
      api.update((a) => { Object.assign(a.friends.find((f) => f.code === msg.code), { ok: true, name }); });
      api.notify(name + T(" aceitou o teu pedido!"));
    } else if (msg.t === "INV" && friend && friend.ok) {
      if (/^[A-Z0-9]{5}$/.test(msg.room)) api.onInvite(friend.name || name, msg.room);
      return;
    } else if (msg.t === "BYE" && friend && friend.ok && !friend.tok) {
      api.update((a) => { a.friends = a.friends.filter((f) => f.code !== msg.code); });
    }
    api.onChange();
  }

  async function onMessage(token, topic, text) {
    if (token !== run || !me) return;
    if (topic === me.keys.inbox) {
      const msg = await open(me.keys.key, text);
      if (msg && token === run) onInbox(msg);
      return;
    }
    const code = topics.get(topic);
    if (!code) return;
    const msg = await open((await derive(code)).key, text);
    if (msg && token === run) onPresence(code, msg);
  }

  // --- Ligação ---

  async function watch(code) {
    const keys = await derive(code);
    topics.set(keys.presence, code);
    for (const l of links) l.client.subscribe(keys.presence);
  }

  async function connect(broker, token) {
    const sid = session + "-" + broker.id;
    const off = await seal(me.keys.key, { t: "OFF", sid });
    if (token !== run) return;
    const client = new N.MqttWsClient(broker, {
      autoReconnect: true,
      will: { topic: me.keys.presence, payload: off },
      onMessage: (topic, text) => onMessage(token, topic, text),
      onReconnect: announce,
    });
    try {
      await client.connect(6000);
    } catch (_) {
      client.close();
      if (token === run) timers.push(setTimeout(() => { if (token === run) connect(broker, token); }, 30000));
      return;
    }
    if (token !== run) { client.close(); return; }
    links.push({ client, off, sid });
    await client.subscribe(me.keys.inbox);
    for (const topic of topics.keys()) await client.subscribe(topic);
    if (token !== run) return;
    announce();
    for (const f of api.get().friends || []) {
      if (f.tok) sendToken(f);
      else if (f.ok) sendTo(f.code, { t: "Q", code: me.code });
      else sendAdd(f.code);
    }
    api.onChange();
  }

  function stop() {
    run += 1;
    for (const t of timers) { clearTimeout(t); clearInterval(t); }
    for (const l of links) {
      const sent = me && l.client.publish(me.keys.presence, l.off);
      l.client.close(sent ? 120 : 0);
    }
    timers = [];
    links = [];
    topics = new Map();
    seen = {};
    sentAdd = {};
    me = null;
  }

  async function beatCloud(force, keepalive) {
    const Cloud = global.SuecaCloud;
    if (!Cloud || !me || !me.code) return;
    const now = Date.now();
    if (!force && now - lastCloudBeat < 45000) return;
    lastCloudBeat = now;
    await Cloud.heartbeatPresence(me.code, keepalive);
  }

  async function refreshLastSeen(force) {
    const Cloud = global.SuecaCloud;
    const acc = api && api.get ? api.get() : null;
    if (!Cloud || !acc) return;
    const now = Date.now();
    if (!force && now - lastCloudFetch < 30000) return;
    lastCloudFetch = now;
    const codes = (acc.friends || []).filter((f) => f.ok && f.code).map((f) => f.code);
    if (!codes.length) return;
    const map = await Cloud.fetchFriendsLastSeen(codes);
    let changed = false;
    for (const f of acc.friends || []) {
      const ms = map[f.code];
      if (ms && ms > (f.seen || 0) + 15000) {
        changed = true;
        break;
      }
    }
    if (changed) {
      api.update((a) => {
        for (const f of a.friends || []) {
          const ms = map[f.code];
          if (ms && ms > (f.seen || 0)) f.seen = ms;
        }
      });
      api.onChange();
    }
  }

  /** Liga a conta atual. Só há ligação depois de a pessoa abrir a página Amigos pela primeira vez (é aí que nasce o código). */
  async function start() {
    stop();
    const acc = api.get();
    if (!acc || !acc.friendCode || !global.WebSocket || !global.crypto || !crypto.subtle) return;
    const token = run;
    const keys = await derive(acc.friendCode);
    if (token !== run) return;
    me = { code: acc.friendCode, keys };
    for (const f of acc.friends || []) topics.set((await derive(f.code)).presence, f.code);
    if (token !== run) return;
    for (const broker of N.BROKERS.slice(0, 2)) connect(broker, token);
    beatCloud(true, false);
    refreshLastSeen(true);
    timers.push(setInterval(() => { announce(); beatCloud(false, false); }, HEARTBEAT_MS));
    timers.push(setInterval(() => { refreshLastSeen(false); }, 60000));
    timers.push(setInterval(() => {
      if (api.activity() !== lastActivity) announce();
      api.onChange(); // apaga quem deixou de dar sinal
    }, 5000));
  }

  // --- Ações da pessoa ---

  function add(raw) {
    const code = cleanCode(raw);
    const acc = api.get();
    if (!validCode(code)) throw new Error(T("Esse código não está certo. Tem 12 letras e números."));
    if (code === acc.friendCode) throw new Error(T("Esse é o teu próprio código."));
    if (friendOf(code)) throw new Error(T("Já está na tua lista."));
    if ((acc.friends || []).length >= MAX_FRIENDS) throw new Error(T("Chegaste ao limite de ") + MAX_FRIENDS + T(" amigos."));
    if ((acc.requests || []).some((r) => r.code === code)) {
      accept(code);
      return;
    }
    api.update((a) => {
      a.blocked = (a.blocked || []).filter((c) => c !== code);
      a.friends = (a.friends || []).concat({ code, name: "", ok: false });
    });
    watch(code);
    sendAdd(code);
  }

  function accept(code, newName) {
    api.update((a) => {
      const req = (a.requests || []).find((r) => r.code === code);
      const name = newName || (req && req.name) || T("Amigo");
      a.requests = (a.requests || []).filter((r) => r.code !== code);
      a.friends = a.friends || [];
      const f = a.friends.find((x) => x.code === code);
      const tok = req && req.tok ? { tok: req.tok } : {};
      if (f) Object.assign(f, { ok: true, name }, tok);
      else if (a.friends.length < MAX_FRIENDS) a.friends.push(Object.assign({ code, name, ok: true }, tok));
    });
    const friend = friendOf(code);
    if (!friend) return;
    if (friend.tok) {
      delete sentAdd[code];
      watch(code).then(() => { sendToken(friend); announce(); });
      api.onChange();
      return;
    }
    watch(code).then(() => sendTo(code, { t: "OK", code: me.code, name: api.get().name })).then(announce);
    sendTo(code, { t: "Q", code: me.code });
    api.onChange();
  }

  function refuse(code) {
    api.update((a) => {
      a.requests = (a.requests || []).filter((r) => r.code !== code);
      a.blocked = (a.blocked || []).concat(code).slice(-200);
    });
  }

  function remove(code) {
    api.update((a) => { a.friends = a.friends.filter((f) => f.code !== code); });
    delete seen[code];
    if (me) sendTo(code, { t: "BYE", code: me.code });
  }

  // --- Pedidos feitos à mesa (o envio está em net.js) ---

  const validToken = (tok) => typeof tok === "string" && /^[0-9a-f]{16}$/.test(tok);

  /** Cria um pedido para mandar a alguém de quem não tenho o código. */
  function ask() {
    const tok = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
    api.update((a) => { a.asked = (a.asked || []).concat(tok).slice(-MAX_FRIENDS); });
    return { code: api.get().friendCode, name: api.get().name, tok };
  }

  /** Recebe um pedido feito à mesa. Devolve o código de quem pede, ou "" se não for para mostrar. */
  function receive(msg) {
    const acc = api.get();
    if (!acc || !validCode(msg.code) || !validToken(msg.tok) || msg.code === acc.friendCode || (acc.blocked || []).includes(msg.code)) return "";
    const name = cleanName(msg.name);
    const friend = friendOf(msg.code);
    if (friend) {
      // Já o tinha na lista: fica aceite, e a senha diz-lhe quem eu sou
      api.update((a) => { a.requests = (a.requests || []).filter((r) => r.code !== msg.code).concat({ code: msg.code, name, tok: msg.tok }); });
      if (me) accept(msg.code, name);
      return "";
    }
    const known = (acc.requests || []).some((r) => r.code === msg.code);
    if (!known && (acc.requests || []).length >= MAX_REQUESTS) return "";
    api.update((a) => { a.requests = (a.requests || []).filter((r) => r.code !== msg.code).concat({ code: msg.code, name, tok: msg.tok }); });
    api.onChange();
    return msg.code;
  }

  /** Marca que só reconhece quem já tem este código, diferente em cada sala. */
  const tagFor = async (code, room) => hex(await sha("mesa|" + room + "|" + code));

  function invite(code, room) {
    if (me) sendTo(code, { t: "INV", code: me.code, name: api.get().name, room });
  }

  function init(callbacks) {
    api = callbacks;
    global.addEventListener("pagehide", () => {
      if (!me) return;
      beatCloud(true, true);
      for (const l of links) l.client.publish(me.keys.presence, l.off);
    });
    global.addEventListener("pageshow", (e) => { if (e.persisted) start(); });
    start();
  }

  global.SuecaAmigos = {
    init, start, stop, add, accept, refuse, remove, invite, newCode, showCode, validCode, validToken, isOnline, activityOf, ask, receive, tagFor, refreshLastSeen,
    connected: () => links.some((l) => l.client.connected),
  };
})(window);
