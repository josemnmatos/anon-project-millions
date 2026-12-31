/* Sueca Nuggers — Contas locais: nome + palavra-passe, percentagem de vitórias e histórico.
 * Tudo fica no localStorage deste browser (o site não tem servidor), por isso a mesma pessoa pode ter uma conta
 * em cada browser ou endereço. "Guardar uma cópia" e "Carregar uma cópia" levam a conta de um lado para o outro
 * e juntam as duas. Publicar versões novas não mexe nestes dados: não mudar o nome das chaves abaixo. A palavra-passe nunca é guardada:
 * fica só um hash PBKDF2 com sal. Isto separa jogadores no mesmo aparelho; não é segurança a sério. */
(function (global) {
  "use strict";

  const I = global.SuecaI18n;
  const T = I.T;

  const U = global.SuecaUI;
  const E = global.SuecaEngine;
  const C = global.SuecaConquistas;
  const F = global.SuecaAmigos;
  const Cloud = global.SuecaCloud;
  const $ = (id) => document.getElementById(id);

  const ACCOUNTS_KEY = "sueca_nuggers_accounts_v1";
  const BACKUP_KEY = "sueca_nuggers_accounts_bak"; // segunda cópia, para o caso de a primeira se estragar
  const SESSION_KEY = "sueca_nuggers_account";
  const ITERATIONS = 150000;
  const MAX_MATCHES = 2000;
  const ROUND_KEY = "sueca_nuggers_round_v1"; // vazas da ronda a decorrer (sobrevive a recarregar a página)
  const TIERS = { 1: "Bronze", 2: T("Prata"), 3: T("Ouro"), 4: T("Platina") };

  let creating = false; // formulário: criar conta ou entrar
  let localForm = false; // fallback para entrar numa conta local antiga
  let linkingLocal = false; // migrar conta local atual para a nuvem
  let formInfo = ""; // aviso positivo (ex.: confirmar email)
  let syncStatus = ""; // "", "syncing", "ok", "offline"
  let syncTimer = null;
  let syncInFlight = false;
  let filter = "tudo"; // tudo | online | treino
  let eloChartMode = "online"; // online | practice
  let h2hFilter = "humans"; // humans | all
  let tab = "stats"; // stats | h2h | conquistas | amigos
  let invited = {}; // código do amigo -> hora do último convite
  let bannerTimer = null;
  let pending = []; // avisos à espera de a última carta virar: [{ text } ou { conquista }]
  let lastElo = null; // último cálculo de ELO para mostrar no ecrã de fim de partida
  let handTrack = { matchId: "", rounds: {} }; // força da própria mão em cada ronda (0–100)

  const ELO_START = 1000;
  const ELO_FLOOR = 100;
  const BOT_ELO = {
    "HA-C": 850,
    "HA-A": 950,
    "HA-B": 1050,
    "HA-DAG": 1220,
    "HA-P2-DAG": 1420,
  };
  const BOT_LABEL_ELO = {
    conservador: 850, conservative: 850,
    agressivo: 950, aggressive: 950,
    equilibrado: 1050, balanced: 1050,
    "difícil": 1220, dificil: 1220, hard: 1220,
    mestre: 1420, master: 1420,
  };
  const ELO_TIERS = [
    { min: 2000, id: "lenda",    name: "Lenda",         icon: "🔥", color: "#ff5a67" },
    { min: 1800, id: "mestre",   name: "Mestre Nugget", icon: "👑", color: "#d67bff" },
    { min: 1600, id: "diamante", name: "Diamante",      icon: "🔷", color: "#6bb6ff" },
    { min: 1400, id: "platina",  name: "Platina",       icon: "💎", color: "#5ff5f5" },
    { min: 1200, id: "ouro",     name: "Ouro",          icon: "🥇", color: "#ffd24c" },
    { min: 1050, id: "prata",    name: "Prata",         icon: "🥈", color: "#c9d6ea" },
    { min: 900,  id: "bronze",   name: "Bronze",        icon: "🥉", color: "#d98b4c" },
    { min: 0,    id: "madeira",  name: "Madeira",       icon: "🪨", color: "#9e8c78" },
  ];

  function tierForElo(elo) {
    const v = Number.isFinite(elo) ? elo : ELO_START;
    return ELO_TIERS.find((t) => v >= t.min) || ELO_TIERS[ELO_TIERS.length - 1];
  }

  function inferBotElo(name, botType) {
    if (botType && BOT_ELO[botType]) return BOT_ELO[botType];
    const m = String(name || "").match(/\(([^)]+)\)\s*$/);
    if (m) {
      const k = m[1].trim().toLowerCase();
      if (BOT_LABEL_ELO[k]) return BOT_LABEL_ELO[k];
    }
    return ELO_START;
  }

  /** Cálculo de ELO estilo Chess.com para Sueca a 3 jogadores + ajuste de performance/força das mãos. */
  function computeEloDelta(opts) {
    const myElo = Number.isFinite(opts.myElo) ? opts.myElo : ELO_START;
    const rivals = Array.isArray(opts.rivals) ? opts.rivals.slice(0, 2) : [];
    const myScore = Number(opts.myScore) || 0;
    const won = !!opts.won;
    const fast = !!opts.fast;
    const nPrev = Number(opts.matchesInBucket) || 0;
    const K = nPrev < 8 ? 36 : nPrev < 25 ? 28 : 22;

    let expSum = 0;
    let actSum = 0;
    for (const r of rivals) {
      const rElo = Number.isFinite(r.elo) ? r.elo : ELO_START;
      const e = 1 / (1 + Math.pow(10, (rElo - myElo) / 400));
      expSum += e;
      let s;
      if (won && !r.won) s = 1.0;
      else if (won && r.won) s = 0.5;
      else if (!won && r.won) s = 0.0;
      else s = myScore > (r.score || 0) ? 0.65 : myScore < (r.score || 0) ? 0.35 : 0.5;
      actSum += s;
    }

    const weight = fast ? 0.6 : 1.0;
    const baseDelta = Math.round((K / 2) * (actSum - expSum) * weight);

    let perfAdj = 0;
    let perfLabel = "";
    if (Number.isFinite(opts.avgPerformance)) {
      const raw = Math.round(((opts.avgPerformance - 65) / 35) * 7 * weight);
      perfAdj = Math.max(-6, Math.min(8, raw));
      perfLabel = T("Performance") + " (" + Math.round(opts.avgPerformance) + "/100)";
    } else if (Number.isFinite(opts.avgHandStrength)) {
      const h = opts.avgHandStrength;
      if (h < 48) {
        perfAdj = Math.max(0, Math.min(7, Math.round((50 - h) * 0.35 * weight)));
        perfLabel = T("Mãos fracas") + " (" + Math.round(h) + ")";
      } else if (h > 54) {
        perfAdj = Math.max(-5, Math.min(0, Math.round((50 - h) * 0.25 * weight)));
        perfLabel = T("Mãos fortes") + " (" + Math.round(h) + ")";
      } else {
        perfLabel = T("Mãos equilibradas");
      }
    }

    let totalDelta = baseDelta + perfAdj;
    const cleanWin = won && rivals.every((r) => !r.won);
    if (cleanWin) totalDelta = Math.max(1, totalDelta);
    const after = Math.max(ELO_FLOOR, Math.min(4000, Math.round(myElo + totalDelta)));
    return {
      before: myElo,
      after,
      delta: after - myElo,
      baseDelta,
      perfAdj,
      perfLabel,
      tier: tierForElo(after),
    };
  }

  /** Reconstrói a série histórica de ELO (estilo Chess.com) para o gráfico e calcula o recorde máximo. */
  function buildEloSeries(acc, kind) {
    const isOnlineBucket = kind === "online";
    const pts = [ELO_START];
    let cur = ELO_START;
    let count = 0;
    for (const m of (acc && acc.matches) || []) {
      const hasHuman = !!(m.online && Array.isArray(m.rivals) && m.rivals.some((r) => !BOT_TAG_RE.test(r.name || "")));
      const matchIsOnline = m.eloKind ? m.eloKind === "online" : hasHuman;
      if (matchIsOnline !== isOnlineBucket) continue;
      if (Number.isFinite(m.eloAfter)) {
        cur = m.eloAfter;
      } else {
        const maxRival = Math.max(0, ...(m.rivals || []).map((r) => r.score || 0));
        const rivals = (m.rivals || []).map((r) => ({
          elo: BOT_TAG_RE.test(r.name || "") ? inferBotElo(r.name) : ELO_START,
          score: r.score || 0,
          won: !m.won && (r.score || 0) === maxRival && maxRival > (m.score || 0),
        }));
        cur = computeEloDelta({ myElo: cur, rivals, myScore: m.score, won: m.won, fast: m.fast, matchesInBucket: count }).after;
      }
      pts.push(cur);
      count += 1;
    }
    const storedCur = isOnlineBucket ? acc && acc.eloOnline : acc && acc.eloPractice;
    if (Number.isFinite(storedCur) && pts[pts.length - 1] !== storedCur) {
      pts[pts.length - 1] = storedCur;
    }
    const peak = Math.max(...pts, Number.isFinite(isOnlineBucket ? acc && acc.eloPeakOnline : acc && acc.eloPeakPractice) ? (isOnlineBucket ? acc.eloPeakOnline : acc.eloPeakPractice) : ELO_START);
    return { pts, peak, current: pts[pts.length - 1] };
  }

  /** Calcula ELO inicial e picos a partir do histórico antigo para contas criadas antes da v33/v35. */
  function ensureElos(acc) {
    if (!acc) return acc;
    if (!Number.isFinite(acc.eloOnline) || !Number.isFinite(acc.eloPractice)) {
      const sOn = buildEloSeries(acc, "online");
      const sPr = buildEloSeries(acc, "practice");
      if (!Number.isFinite(acc.eloOnline)) acc.eloOnline = sOn.current;
      if (!Number.isFinite(acc.eloPractice)) acc.eloPractice = sPr.current;
      acc.eloPeakOnline = Math.max(acc.eloOnline, sOn.peak);
      acc.eloPeakPractice = Math.max(acc.eloPractice, sPr.peak);
    } else {
      if (!Number.isFinite(acc.eloPeakOnline)) acc.eloPeakOnline = Math.max(acc.eloOnline, buildEloSeries(acc, "online").peak);
      if (!Number.isFinite(acc.eloPeakPractice)) acc.eloPeakPractice = Math.max(acc.eloPractice, buildEloSeries(acc, "practice").peak);
    }
    return acc;
  }

  // --- Armazenamento ---

  function readAll() {
    for (const key of [ACCOUNTS_KEY, BACKUP_KEY]) {
      try {
        const data = JSON.parse(localStorage.getItem(key));
        if (data && typeof data === "object") return data;
      } catch (_) {}
    }
    return {};
  }

  function writeAll(data) {
    const text = JSON.stringify(data);
    try {
      localStorage.setItem(ACCOUNTS_KEY, text);
    } catch (_) {
      return false;
    }
    try {
      localStorage.setItem(BACKUP_KEY, text);
    } catch (_) {
      localStorage.removeItem(BACKUP_KEY); // sem espaço para duas: fica só a principal
    }
    return true;
  }

  /** Pede ao browser para não apagar os dados quando precisar de espaço. */
  function keepData() {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }

  function keyOf(name) {
    return "u:" + name.trim().toLowerCase();
  }

  /** Para comparar nomes: "Jicardo", "jicardó" e "Ji.cardo" contam como o mesmo. */
  const sameName = (name) => name.normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase() || name;
  const findName = (all, name) => Object.keys(all).find((k) => sameName(all[k].name) === sameName(name));

  // Criadores oficiais da Sueca Nuggers (apenas contas verificadas na nuvem)
  const DEV_USERS = new Set(["vasco1332", "jicardo", "zemi"]);
  function isDevAccount(acc) {
    return !!(acc && acc.cloudId && DEV_USERS.has(sameName(acc.name || "")));
  }
  const isDev = () => isDevAccount(current());

  function setNameColor(colorId) {
    const L = global.SuecaLook;
    if (!L || !L.validNameColor(colorId)) return;
    update((a) => { a.nameColor = colorId; a.nameColorAt = Date.now(); });
    renderButton();
    if (U.refreshHomeNamePreview) U.refreshHomeNamePreview();
    if (U.shareProfile) U.shareProfile();
  }

  function currentTitle() {
    const acc = current();
    if (!acc || !acc.title) return "";
    return C && C.cleanTitle ? C.cleanTitle(acc.title, isDevAccount(acc)) : String(acc.title || "");
  }

  function setTitle(titleLabel) {
    const acc = current();
    if (!acc) return;
    const clean = titleLabel ? (C && C.cleanTitle ? C.cleanTitle(titleLabel, isDevAccount(acc)) : "") : "";
    update((a) => { a.title = clean; a.titleAt = Date.now(); });
    if (U.refreshActiveView) U.refreshActiveView();
    if (U.shareProfile) U.shareProfile();
  }

  function currentFrame() {
    const acc = current();
    const f = (acc && acc.frame) || "";
    if (!f || !["gelo", "chamas", "diamante", "ouro"].includes(f)) return "";
    if (global.SuecaPasse && global.SuecaPasse.isUnlocked && !global.SuecaPasse.isUnlocked("frame", f, acc)) return "";
    return f;
  }

  function setFrame(frameId) {
    const acc = current();
    if (!acc) return;
    const clean = ["gelo", "chamas", "diamante", "ouro"].includes(frameId) ? frameId : "";
    if (clean && global.SuecaPasse && global.SuecaPasse.isUnlocked && !global.SuecaPasse.isUnlocked("frame", clean, acc)) return;
    update((a) => { a.frame = clean; a.frameAt = Date.now(); });
    if (U.refreshActiveView) U.refreshActiveView();
    if (U.shareProfile) U.shareProfile();
  }

  function claimPassTiers(tierNums) {
    const nums = (Array.isArray(tierNums) ? tierNums : []).filter((n) => Number.isInteger(n) && n >= 1 && n <= 30);
    if (!nums.length) return false;
    return update((a) => {
      const merged = new Set((Array.isArray(a.passClaimed) ? a.passClaimed : []).concat(nums));
      a.passClaimed = [...merged].sort((x, y) => x - y);
    });
  }

  function updateQuests(changeFn) {
    if (typeof changeFn !== "function") return false;
    return update((a) => { changeFn(a); });
  }

  function currentKey() {
    try { return localStorage.getItem(SESSION_KEY) || ""; } catch (_) { return ""; }
  }

  function current() {
    return readAll()[currentKey()] || null;
  }

  function update(change) {
    const all = readAll();
    const acc = all[currentKey()];
    if (!acc) return false;
    change(acc);
    const ok = writeAll(all);
    if (ok && acc.cloudId) scheduleCloudSync();
    return ok;
  }

  function scheduleCloudSync() {
    if (!Cloud || !Cloud.isLoggedIn()) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => { syncCloud({ silent: true }); }, 900);
  }

  function cloudKey(userId) {
    return "cloud:" + userId;
  }

  function buildAccFromRemote(session, remoteRow, fallbackLocal) {
    const p = (remoteRow && remoteRow.payload && typeof remoteRow.payload === "object") ? remoteRow.payload : {};
    const remoteAcc = {
      name: (remoteRow && remoteRow.display_name) || session.user.display_name || (fallbackLocal && fallbackLocal.name) || "Jogador",
      email: session.user.email || "",
      cloudId: session.user.id,
      created: Number(p.created) || Date.now(),
      matches: Array.isArray(p.matches) ? p.matches : [],
      unlocked: p.unlocked && typeof p.unlocked === "object" ? p.unlocked : {},
      friendCode: p.friendCode || "",
      friends: Array.isArray(p.friends) ? p.friends : [],
      requests: Array.isArray(p.requests) ? p.requests : [],
      blocked: Array.isArray(p.blocked) ? p.blocked : [],
      asked: Array.isArray(p.asked) ? p.asked : [],
      nameColor: typeof p.nameColor === "string" && global.SuecaLook && global.SuecaLook.validNameColor(p.nameColor) ? p.nameColor : "",
      nameColorAt: Number(p.nameColorAt) || 0,
      title: typeof p.title === "string" ? p.title.trim().slice(0, 28) : "",
      titleAt: Number(p.titleAt) || 0,
      frame: typeof p.frame === "string" && ["", "gelo", "chamas", "diamante", "ouro"].includes(p.frame) ? p.frame : "",
      frameAt: Number(p.frameAt) || 0,
      passClaimed: Array.isArray(p.passClaimed) ? p.passClaimed.filter((n) => Number.isInteger(n) && n >= 1 && n <= 30) : [],
      towerCleared: Array.isArray(p.towerCleared) ? p.towerCleared.filter((n) => Number.isInteger(n) && n >= 1 && n <= 5) : [],
      quests: p.quests && typeof p.quests === "object" ? p.quests : {},
      questClaims: p.questClaims && typeof p.questClaims === "object" ? p.questClaims : {},
      questXpBase: Number.isFinite(p.questXpBase) && p.questXpBase > 0 ? Math.round(p.questXpBase) : 0,
      eloOnline: Number.isFinite(p.eloOnline) ? p.eloOnline : undefined,
      eloPractice: Number.isFinite(p.eloPractice) ? p.eloPractice : undefined,
      eloPeakOnline: Number.isFinite(p.eloPeakOnline) ? p.eloPeakOnline : undefined,
      eloPeakPractice: Number.isFinite(p.eloPeakPractice) ? p.eloPeakPractice : undefined,
    };
    if (!fallbackLocal) return ensureElos(remoteAcc);
    const merged = mergeAccounts(remoteAcc, fallbackLocal);
    merged.cloudId = session.user.id;
    merged.email = session.user.email || "";
    merged.name = (remoteRow && remoteRow.display_name) || fallbackLocal.name || session.user.display_name;
    const locAt = Number(fallbackLocal.nameColorAt) || 0;
    const remAt = Number(remoteAcc.nameColorAt) || 0;
    if (locAt > remAt && fallbackLocal.nameColor) {
      merged.nameColor = fallbackLocal.nameColor;
      merged.nameColorAt = locAt;
    } else if (remoteAcc.nameColor) {
      merged.nameColor = remoteAcc.nameColor;
      merged.nameColorAt = remAt;
    } else {
      merged.nameColor = fallbackLocal.nameColor || (global.SuecaLook ? global.SuecaLook.prefs.nameColor : "branco");
      merged.nameColorAt = locAt;
    }
    const locTAt = Number(fallbackLocal.titleAt) || 0;
    const remTAt = Number(remoteAcc.titleAt) || 0;
    if (locTAt > remTAt) {
      merged.title = fallbackLocal.title || "";
      merged.titleAt = locTAt;
    } else if (remTAt > 0 || remoteAcc.title) {
      merged.title = remoteAcc.title || "";
      merged.titleAt = remTAt;
    } else {
      merged.title = fallbackLocal.title || "";
      merged.titleAt = locTAt;
    }
    const locFAt = Number(fallbackLocal.frameAt) || 0;
    const remFAt = Number(remoteAcc.frameAt) || 0;
    if (locFAt > remFAt) {
      merged.frame = fallbackLocal.frame || "";
      merged.frameAt = locFAt;
    } else if (remFAt > 0 || remoteAcc.frame) {
      merged.frame = remoteAcc.frame || "";
      merged.frameAt = remFAt;
    } else {
      merged.frame = fallbackLocal.frame || "";
      merged.frameAt = locFAt;
    }
    merged.passClaimed = [...new Set(
      (Array.isArray(remoteAcc.passClaimed) ? remoteAcc.passClaimed : [])
        .concat(Array.isArray(fallbackLocal.passClaimed) ? fallbackLocal.passClaimed : [])
    )].sort((x, y) => x - y);
    merged.towerCleared = [...new Set(
      (Array.isArray(remoteAcc.towerCleared) ? remoteAcc.towerCleared : [])
        .concat(Array.isArray(fallbackLocal.towerCleared) ? fallbackLocal.towerCleared : [])
    )].filter((n) => Number.isInteger(n) && n >= 1 && n <= 5).sort((x, y) => x - y);
    merged.questClaims = Object.assign({}, remoteAcc.questClaims || {}, fallbackLocal.questClaims || {});
    merged.questXpBase = Math.max(Number(remoteAcc.questXpBase) || 0, Number(fallbackLocal.questXpBase) || 0);
    const mq = (aQ, bQ) => {
      const out = { dayKey: "", day: {}, weekKey: "", week: {} };
      const dk = [aQ && aQ.dayKey, bQ && bQ.dayKey].filter(Boolean).sort().pop() || "";
      out.dayKey = dk;
      for (const src of [aQ, bQ]) {
        if (src && src.dayKey === dk && src.day) {
          for (const [k, v] of Object.entries(src.day)) out.day[k] = Math.max(out.day[k] || 0, Number(v) || 0);
        }
      }
      const wk = [aQ && aQ.weekKey, bQ && bQ.weekKey].filter(Boolean).sort().pop() || "";
      out.weekKey = wk;
      for (const src of [aQ, bQ]) {
        if (src && src.weekKey === wk && src.week) {
          for (const [k, v] of Object.entries(src.week)) out.week[k] = Math.max(out.week[k] || 0, Number(v) || 0);
        }
      }
      return out;
    };
    merged.quests = mq(remoteAcc.quests, fallbackLocal.quests);
    // Se uma das cópias tem mais partidas recentes, usa o ELO dela (ou inicializa se ainda não tiver)
    const locLen = (fallbackLocal.matches || []).length;
    const remLen = (remoteAcc.matches || []).length;
    if (Number.isFinite(fallbackLocal.eloOnline) && Number.isFinite(remoteAcc.eloOnline)) {
      merged.eloOnline = locLen >= remLen ? fallbackLocal.eloOnline : remoteAcc.eloOnline;
    } else {
      merged.eloOnline = Number.isFinite(fallbackLocal.eloOnline) ? fallbackLocal.eloOnline : remoteAcc.eloOnline;
    }
    if (Number.isFinite(fallbackLocal.eloPractice) && Number.isFinite(remoteAcc.eloPractice)) {
      merged.eloPractice = locLen >= remLen ? fallbackLocal.eloPractice : remoteAcc.eloPractice;
    } else {
      merged.eloPractice = Number.isFinite(fallbackLocal.eloPractice) ? fallbackLocal.eloPractice : remoteAcc.eloPractice;
    }
    merged.eloPeakOnline = Math.max(
      Number.isFinite(merged.eloOnline) ? merged.eloOnline : ELO_START,
      Number.isFinite(fallbackLocal.eloPeakOnline) ? fallbackLocal.eloPeakOnline : ELO_START,
      Number.isFinite(remoteAcc.eloPeakOnline) ? remoteAcc.eloPeakOnline : ELO_START
    );
    merged.eloPeakPractice = Math.max(
      Number.isFinite(merged.eloPractice) ? merged.eloPractice : ELO_START,
      Number.isFinite(fallbackLocal.eloPeakPractice) ? fallbackLocal.eloPeakPractice : ELO_START,
      Number.isFinite(remoteAcc.eloPeakPractice) ? remoteAcc.eloPeakPractice : ELO_START
    );
    delete merged.salt;
    delete merged.hash;
    delete merged.iterations;
    return ensureElos(merged);
  }

  async function syncCloud(opts) {
    const o = opts || {};
    if (!Cloud || !Cloud.isLoggedIn() || syncInFlight) return false;
    const session = Cloud.session();
    if (!session) return false;
    syncInFlight = true;
    syncStatus = "syncing";
    if (!$("modal-conta").classList.contains("hidden") && current() && !linkingLocal) render();
    try {
      const key = cloudKey(session.user.id);
      const all = readAll();
      const localAcc = all[key] || (currentKey() === key ? current() : null);
      const remoteRow = await Cloud.pullAccount();
      const merged = buildAccFromRemote(session, remoteRow, localAcc);
      all[key] = merged;
      writeAll(all);
      if (merged.nameColor && global.SuecaLook && global.SuecaLook.validNameColor(merged.nameColor) && global.SuecaLook.prefs.nameColor !== merged.nameColor) {
        global.SuecaLook.setPref("nameColor", merged.nameColor);
      }
      await Cloud.pushAccount(merged.name, merged);
      syncStatus = "ok";
      if (o.manual) U.showToast(T("☁️ Conta sincronizada com a nuvem!"));
      renderButton();
      if (U.refreshHomeNamePreview) U.refreshHomeNamePreview();
      if (U.shareProfile) U.shareProfile();
      if (!$("modal-conta").classList.contains("hidden") && !linkingLocal) render();
      return true;
    } catch (_) {
      syncStatus = "offline";
      if (o.manual) U.showToast(T("Sem ligação à nuvem agora — os dados ficam guardados localmente e sincronizam depois."), true);
      if (!$("modal-conta").classList.contains("hidden") && !linkingLocal) render();
      return false;
    } finally {
      syncInFlight = false;
    }
  }

  async function submitCloud(name, password) {
    if (!Cloud) throw new Error(T("Sincronização na nuvem indisponível."));
    const prevLocal = linkingLocal ? current() : null;
    let session = null;
    if (creating) {
      const res = await Cloud.signUp(name, password);
      session = res.session;
    } else {
      session = await Cloud.signIn(name, password);
    }

    const key = cloudKey(session.user.id);
    const all = readAll();
    const existingCloudLocal = all[key] || null;
    let seedLocal = prevLocal || existingCloudLocal;
    if (prevLocal && existingCloudLocal) {
      seedLocal = mergeAccounts(existingCloudLocal, prevLocal);
    }

    let remoteRow = null;
    try { remoteRow = await Cloud.pullAccount(); } catch (_) {}
    const merged = buildAccFromRemote(session, remoteRow, seedLocal);
    if (creating && name && name.trim().length >= 3) merged.name = name.trim().slice(0, 18);

    all[key] = merged;
    if (!writeAll(all)) throw new Error(T("O browser não deixou guardar a conta."));
    if (merged.nameColor && global.SuecaLook && global.SuecaLook.validNameColor(merged.nameColor)) {
      global.SuecaLook.setPref("nameColor", merged.nameColor);
    }
    keepData();
    try { await Cloud.pushAccount(merged.name, merged); } catch (_) {}
    linkingLocal = false;
    localForm = false;
    formInfo = "";
    syncStatus = "ok";
    setCurrent(key);
    const input = $("input-player-name");
    input.value = merged.name;
    try { localStorage.setItem("sueca_nuggers_name", input.value); } catch (_) {}
    U.showToast(prevLocal ? T("☁️ Conta ligada à nuvem! Tudo sincronizado.") : T("☁️ Sessão iniciada na nuvem!"));
  }

  function setCurrent(key) {
    try {
      if (key) localStorage.setItem(SESSION_KEY, key);
      else localStorage.removeItem(SESSION_KEY);
    } catch (_) {}
    pending = [];
    invited = {};
    closeInvite();
    renderButton();
    if (U.refreshHomeNamePreview) U.refreshHomeNamePreview();
    if (U.shareProfile) U.shareProfile();
    F.start();
    unlock(careerIds());
    announce();
  }

  // --- Palavra-passe ---

  const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const fromHex = (hex) => new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));

  async function hashPassword(password, saltHex, iterations) {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: fromHex(saltHex), iterations }, key, 256
    );
    return toHex(new Uint8Array(bits));
  }

  async function submit(name, password) {
    if (!global.crypto || !crypto.subtle) throw new Error(T("Este browser só permite contas em sites https."));
    const clean = name.trim();
    const key = keyOf(clean);
    const all = readAll();
    if (creating) {
      if (!/^[\p{L}\p{N}_. -]{3,18}$/u.test(clean)) throw new Error(T("O nome precisa de 3 a 18 letras ou números."));
      if (password.length < 4) throw new Error(T("A palavra-passe precisa de pelo menos 4 caracteres."));
      const taken = all[key] ? key : findName(all, clean);
      if (taken) throw new Error(T("Já existe aqui uma conta com esse nome:") + " " + all[taken].name);
      const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
      const hash = await hashPassword(password, salt, ITERATIONS);
      all[key] = { name: clean, salt, hash, iterations: ITERATIONS, created: Date.now(), matches: [] };
      if (!writeAll(all)) throw new Error(T("O browser não deixou guardar a conta."));
      keepData();
    } else {
      const acc = all[key];
      if (!acc || (await hashPassword(password, acc.salt, acc.iterations)) !== acc.hash) {
        throw new Error(T("Nome ou palavra-passe errados (as contas são deste browser)."));
      }
    }
    setCurrent(key);
    const input = $("input-player-name");
    input.value = readAll()[key].name;
    try { localStorage.setItem("sueca_nuggers_name", input.value); } catch (_) {}
  }

  // --- Cópias: levar a conta para outro browser e juntar duas ---

  function saveCopy() {
    const acc = current();
    const blob = new Blob([JSON.stringify({ app: "sueca-nuggers", v: 1, account: acc })], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "sueca-nuggers-" + acc.name.replace(/[^\p{L}\p{N}_-]/gu, "_") + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    U.showToast(T("Cópia guardada nas transferências. Não a envies a ninguém: dá acesso à tua conta."));
  }

  /** O ficheiro pode vir de qualquer lado: só passa o que tem a forma certa. */
  function cleanCopy(text) {
    const num = (x) => (Number.isFinite(x) ? x : 0);
    const str = (x, max) => String(x === undefined || x === null ? "" : x).slice(0, max);
    const arr = (x) => (Array.isArray(x) ? x.filter((y) => y && typeof y === "object") : []);
    const person = (p) => Object.assign({ code: p.code, name: str(p.name, 18) }, F.validToken(p.tok) ? { tok: p.tok } : {});
    try {
      const data = JSON.parse(text);
      const a = data.app === "sueca-nuggers" && data.account;
      const isCloudCopy = !!(a && a.cloudId);
      if (!a || !/^[\p{L}\p{N}_. -]{3,18}$/u.test(a.name)) return null;
      if (!isCloudCopy && (!/^[0-9a-f]{32}$/.test(a.salt) || !/^[0-9a-f]{64}$/.test(a.hash) ||
          !(Number.isInteger(a.iterations) && a.iterations >= 1000 && a.iterations <= 2000000))) return null;
      const out = {
        name: a.name, created: num(a.created),
        matches: arr(a.matches).filter((m) => typeof m.id === "string").slice(-MAX_MATCHES).map((m) => ({
          id: m.id, at: num(m.at), online: !!m.online, fast: !!m.fast, won: !!m.won, score: num(m.score),
          rivals: arr(m.rivals).slice(0, 2).map((r) => ({ name: str(r.name, 60), score: num(r.score) })),
          rounds: num(m.rounds), bids: num(m.bids), made: num(m.made), bullseyes: num(m.bullseyes), lucky: num(m.lucky),
        })),
        unlocked: {},
        friends: arr(a.friends).filter((f) => F.validCode(f.code)).map((f) => Object.assign(person(f), { ok: !!f.ok, seen: num(f.seen) })),
        requests: arr(a.requests).filter((r) => F.validCode(r.code)).map(person),
        blocked: (Array.isArray(a.blocked) ? a.blocked : []).filter(F.validCode),
        asked: (Array.isArray(a.asked) ? a.asked : []).filter(F.validToken).slice(-50),
      };
      if (!isCloudCopy) { out.salt = a.salt; out.hash = a.hash; out.iterations = a.iterations; }
      for (const c of C.LIST) if (a.unlocked && Number.isFinite(a.unlocked[c.id])) out.unlocked[c.id] = a.unlocked[c.id];
      if (F.validCode(a.friendCode)) out.friendCode = a.friendCode;
      return out;
    } catch (_) {
      return null;
    }
  }

  /** Junta `b` a `a`. O nome e a palavra-passe são os de `a`; nada se perde de nenhuma das duas. */
  function mergeAccounts(a, b) {
    const matches = new Map();
    for (const m of a.matches.concat(b.matches)) if (!matches.has(m.id)) matches.set(m.id, m);
    const unlocked = Object.assign({}, b.unlocked);
    for (const [id, at] of Object.entries(a.unlocked || {})) unlocked[id] = Math.min(at, unlocked[id] || Infinity);

    // Fica o código que mais amigos já aceitaram; aos amigos do outro código é preciso voltar a pedir
    const accepted = (acc) => (acc.friends || []).filter((f) => f.ok).length;
    const [main, other] = b.friendCode && (!a.friendCode || accepted(b) > accepted(a)) ? [b, a] : [a, b];
    const mine = [a.friendCode, b.friendCode];
    const sameCode = !other.friendCode || main.friendCode === other.friendCode;
    const friends = new Map();
    for (const f of main.friends || []) if (!mine.includes(f.code)) friends.set(f.code, Object.assign({}, f));
    for (const f of other.friends || []) {
      if (mine.includes(f.code)) continue;
      const cur = friends.get(f.code);
      if (cur) cur.seen = Math.max(cur.seen || 0, f.seen || 0);
      else friends.set(f.code, Object.assign({}, f, { ok: f.ok && sameCode }));
    }
    const requests = new Map();
    for (const r of (a.requests || []).concat(b.requests || [])) if (!friends.has(r.code) && !mine.includes(r.code)) requests.set(r.code, r);

    return Object.assign({}, a, {
      created: Math.min(a.created || Infinity, b.created || Infinity) || Date.now(),
      matches: [...matches.values()].sort((x, y) => x.at - y.at).slice(-MAX_MATCHES),
      unlocked,
      passClaimed: [...new Set((a.passClaimed || []).concat(b.passClaimed || []))].sort((x, y) => x - y),
      towerCleared: [...new Set((a.towerCleared || []).concat(b.towerCleared || []))].filter((n) => Number.isInteger(n) && n >= 1 && n <= 5).sort((x, y) => x - y),
      questClaims: Object.assign({}, b.questClaims || {}, a.questClaims || {}),
      questXpBase: Math.max(Number(a.questXpBase) || 0, Number(b.questXpBase) || 0),
      quests: a.quests || b.quests || {},
      friendCode: main.friendCode,
      friends: [...friends.values()],
      requests: [...requests.values()],
      blocked: [...new Set((a.blocked || []).concat(b.blocked || []))].filter((c) => !friends.has(c)).slice(-200),
      asked: [...new Set((a.asked || []).concat(b.asked || []))].slice(-50),
    });
  }

  /** Devolve o aviso a mostrar no formulário ("" se correu bem ou a pessoa desistiu). */
  function loadCopy(text) {
    const copy = cleanCopy(text);
    if (!copy) return T("Este ficheiro não é uma cópia de uma conta.");
    const all = readAll();
    const mine = all[currentKey()];
    if (!mine) {
      if (findName(all, copy.name)) return T("Já existe aqui uma conta com esse nome. Entra nela primeiro e volta a carregar a cópia, para as juntar.");
      all[keyOf(copy.name)] = copy;
      if (!writeAll(all)) return T("O browser não deixou guardar a conta.");
      keepData();
      creating = false;
      U.showToast(T("Conta carregada! Entra com a palavra-passe dela."));
      return "";
    }
    if (sameName(copy.name) !== sameName(mine.name) &&
        !confirm(T("Esta cópia é da conta") + " " + copy.name + ". " + T("Queres juntá-la à conta") + " " + mine.name + "?")) return "";
    const joined = mergeAccounts(mine, copy);
    all[currentKey()] = joined;
    if (!writeAll(all)) return T("O browser não deixou guardar a conta.");
    setCurrent(currentKey());
    U.showToast(T("Contas juntas:") + " " + joined.matches.length + " " + T("partidas,") + " " + Object.keys(joined.unlocked).length + " " + T("conquistas,") + " " + joined.friends.length + " " + T("amigos."));
    return "";
  }

  // --- Conquistas ---

  const careerIds = () => (current() ? C.fromCareer(current().matches).concat(["brawl", "nugger"].filter((id) => global.SuecaLook.prefs[id])) : []);

  /** Guarda as conquistas novas e põe-nas na fila de avisos. */
  function unlock(ids) {
    const acc = current();
    if (!acc) return;
    const fresh = ids.filter((id) => !(acc.unlocked || {})[id]);
    if (!fresh.length) return;
    update((a) => {
      a.unlocked = a.unlocked || {};
      for (const id of fresh) a.unlocked[id] = Date.now();
    });
    for (const id of fresh) pending.push({ conquista: C.LIST.find((a) => a.id === id) });
  }

  /** Chamado ao descobrir o baralho Brawl ou o nugget dourado. Sem conta aberta, a conquista fica para quando a pessoa entrar. */
  function foundSecret() {
    unlock(careerIds());
    announce();
  }

  function roundTricks(state) {
    const key = [currentKey(), state.matchId, state.roundNumber, state.viewerSeat].join("|");
    let data = null;
    try { data = JSON.parse(localStorage.getItem(ROUND_KEY)); } catch (_) {}
    return data && data.key === key ? data : { key, tricks: {} };
  }

  let lastQuestRoundKey = "";
  let lastQuestTrickKey = "";

  function emitQuestEvents(ev) {
    if (!global.SuecaPasse || !global.SuecaPasse.recordQuestEvents) return;
    const done = global.SuecaPasse.recordQuestEvents(ev);
    for (const q of done) {
      pending.push({ text: "📋 " + T("Missão concluída: ") + T(q.title) + " (+" + q.xp + " XP)!" });
    }
  }

  /** Chamado a cada estado da mesa. */
  function track(state) {
    if (!current() || !state.viewerSeat || state.isSpectator) return;
    const me = state.viewerSeat;

    // Progresso de missões em vazas (funciona tanto em 3J como em 4J!)
    if (state.phase === "TRICK_END" && state.lastTrick) {
      const tKey = [state.matchId, state.roundNumber, state.lastTrick.trickNumber].join("|");
      if (lastQuestTrickKey !== tKey) {
        lastQuestTrickKey = tKey;
        const lt = state.lastTrick;
        if (lt.winner === me) {
          const cards = lt.cards || [];
          const leadSuit = cards[0] ? cards[0].card[1] : null;
          const winPlay = cards.find((p) => p.seat === me);
          const isCut = !!(state.trump && leadSuit && leadSuit !== state.trump && winPlay && winPlay.card[1] === state.trump);
          const cutHigh = isCut && cards.some((p) => p.seat !== me && (p.card[0] === "A" || p.card[0] === "7"));
          emitQuestEvents({ trick_win: 1, cut_high: cutHigh ? 1 : 0 });
          if (pending.length) announce();
        }
      }
    }

    if (state.isClassic4 || state.isItaliana5) {
      if ((state.phase === "ROUND_END" || state.phase === "MATCH_END") && state.resolution) {
        const rKey = [state.matchId, state.roundNumber].join("|");
        if (lastQuestRoundKey !== rKey) {
          lastQuestRoundKey = rKey;
          const qEv = { round: 1 };
          if (state.isItaliana5) {
            const res = state.resolution;
            if (res.apostador === me && res.ganhou) {
              qEv.bid_made = 1;
              if (res.aposta >= 60) qEv.bid_60 = 1;
            } else if (res.apostador !== me && res.partner !== me && !res.ganhou) {
              qEv.def_win = 1;
            }
          }
          emitQuestEvents(qEv);
        }
        if (state.phase === "MATCH_END") {
          recordMatch(state, null);
        }
      }
      return;
    }
    // Regista silenciosamente a força da própria mão inicial em cada ronda (apenas as tuas 10 cartas!)
    if (!state.isSpectator && state.matchId && state.roundNumber && Array.isArray(state.myHand) && state.myHand.length === 10 && global.SuecaReview && global.SuecaReview.classifyHand) {
      if (handTrack.matchId !== state.matchId) {
        handTrack = { matchId: state.matchId, rounds: {} };
      }
      if (handTrack.rounds[state.roundNumber] === undefined) {
        try {
          const hp = global.SuecaReview.classifyHand(state.myHand);
          if (hp && Number.isFinite(hp.score)) handTrack.rounds[state.roundNumber] = hp.score;
        } catch (_) {}
      }
    }
    if (state.phase === "TRICK_END" && state.lastTrick) {
      const data = roundTricks(state);
      if (data.tricks[state.lastTrick.trickNumber]) return;
      data.tricks[state.lastTrick.trickNumber] = state.lastTrick;
      try { localStorage.setItem(ROUND_KEY, JSON.stringify(data)); } catch (_) {}
      unlock(C.fromTrick(state));
      announce();
    } else if ((state.phase === "ROUND_END" || state.phase === "MATCH_END") && state.resolution) {
      const rKey = [state.matchId, state.roundNumber].join("|");
      if (lastQuestRoundKey !== rKey) {
        lastQuestRoundKey = rKey;
        const res = state.resolution;
        const qEv = { round: 1 };
        if (res.apostador === me && res.ganhou) {
          qEv.bid_made = 1;
          if (res.aposta >= 60) qEv.bid_60 = 1;
        } else if (res.apostador !== me && !res.ganhou) {
          qEv.def_win = 1;
        }
        emitQuestEvents(qEv);
      }
      unlock(C.fromRound(state, Object.values(roundTricks(state).tricks), U.profiles ? U.profiles() : {}));
      if (state.phase === "MATCH_END") {
        let practiceReview = null;
        if (state.mode === "LOCAL" && state.reviewEnabled && global.SuecaReview && U.roundLogs) {
          try {
            const mr = global.SuecaReview.analyzeMatch(U.roundLogs(), "A");
            if (mr && mr.totalCounts && mr.avgPerformance !== null) {
              practiceReview = { avgPerformance: mr.avgPerformance, blunders: mr.totalCounts.blunder };
            }
          } catch (_) {}
        }
        recordMatch(state, practiceReview);
        unlock(C.fromMatch(state, { practiceReview }).concat(careerIds()));
      }
    }
  }

  // --- Registo de partidas ---

  /** Chamado a cada estado de fim de partida; a mesma partida só conta uma vez. */
  function recordMatch(state, practiceReview) {
    const all = readAll();
    const acc = all[currentKey()];
    const me = state.viewerSeat;
    if (!acc || !me || !state.seats[me]) return;
    ensureElos(acc);
    const id = state.matchId || JSON.stringify([state.roomCode, state.roundHistory]);
    if (acc.matches.some((m) => m.id === id)) return;

    // Sueca Italiana 5J (2v3): guarda partida + dá pontos no Nugger Pass sem mexer no ELO 3J
    if (state.isItaliana5) {
      const myPts = Math.max(0, Number(state.scores && state.scores[me]) || 0);
      const passPts = Math.min(12, myPts);
      const others5 = (E.JOGADORES_5 || ["A", "B", "C", "D", "E"]).filter((s) => s !== me);
      acc.matches.push({
        id,
        at: Date.now(),
        online: state.mode !== "LOCAL",
        fast: !!state.fast,
        italiana5: true,
        won: (state.winners || []).includes(me),
        score: passPts,
        rivals: others5.slice(0, 2).map((s) => ({ name: state.seats[s] ? state.seats[s].name : s, score: state.scores[s] || 0 })),
        rounds: state.roundNumber,
        bids: 0,
        made: 0,
        bullseyes: 0,
        lucky: 0,
      });
      if (acc.matches.length > MAX_MATCHES) acc.matches.shift();
      const savedOk = writeAll(all);
      if (savedOk && acc.cloudId) scheduleCloudSync();
      emitQuestEvents({
        match: 1,
        win: (state.winners || []).includes(me) ? 1 : 0,
        online: state.mode !== "LOCAL" ? 1 : 0,
        fast: state.fast ? 1 : 0,
        match_pts: passPts,
      });
      if (global.SuecaPasse && global.SuecaPasse.renderButton) global.SuecaPasse.renderButton();
      pending.push({
        text: savedOk
          ? T("Sueca Italiana guardada! +") + passPts + T(" pts no Nugger Pass")
          : T("Sem espaço para guardar a partida."),
      });
      return;
    }

    // Sueca Clássica 4J (2v2): guarda partida + dá pontos no Nugger Pass sem mexer no ELO 3J
    if (state.isClassic4) {
      const myTeam = E.teamOf4 ? E.teamOf4(me) : (me === "A" || me === "C" ? "AC" : "BD");
      const oppTeam = myTeam === "AC" ? "BD" : "AC";
      const myGames = (state.teamScores && state.teamScores[myTeam]) || 0;
      const oppGames = (state.teamScores && state.teamScores[oppTeam]) || 0;
      const passPts = Math.min(10, myGames * 2);
      const rivalSeats = (E.JOGADORES_4 || ["A", "B", "C", "D"]).filter((s) => (E.teamOf4 ? E.teamOf4(s) : "BD") === oppTeam);
      acc.matches.push({
        id,
        at: Date.now(),
        online: state.mode !== "LOCAL",
        fast: !!state.fast,
        classic4: true,
        won: (state.winners || []).includes(me),
        score: passPts,
        rivals: rivalSeats.map((s) => ({ name: state.seats[s] ? state.seats[s].name : s, score: oppGames * 2 })),
        rounds: state.roundNumber,
        bids: 0,
        made: 0,
        bullseyes: 0,
        lucky: 0,
      });
      if (acc.matches.length > MAX_MATCHES) acc.matches.shift();
      const savedOk = writeAll(all);
      if (savedOk && acc.cloudId) scheduleCloudSync();
      emitQuestEvents({
        match: 1,
        classic4: 1,
        win: (state.winners || []).includes(me) ? 1 : 0,
        online: state.mode !== "LOCAL" ? 1 : 0,
        fast: state.fast ? 1 : 0,
        match_pts: passPts,
      });
      if (global.SuecaPasse && global.SuecaPasse.renderButton) global.SuecaPasse.renderButton();
      pending.push({
        text: savedOk
          ? T("Sueca Clássica guardada! +") + passPts + T(" pts no Nugger Pass")
          : T("Sem espaço para guardar a partida."),
      });
      return;
    }

    const others = E.JOGADORES.filter((s) => s !== me);
    const hasHumanOpp = state.mode !== "LOCAL" && others.some((s) => state.seats[s] && !state.seats[s].isBot);
    const isRankedOnline = state.mode !== "LOCAL" && hasHumanOpp;
    const profiles = U.profiles ? U.profiles() : {};

    const eloRivals = others.map((s) => {
      const cfg = state.seats[s];
      let elo = ELO_START;
      if (cfg.isBot) {
        elo = inferBotElo(cfg.name, cfg.botType);
      } else if (profiles[s] && Number.isFinite(profiles[s].eloOnline)) {
        elo = profiles[s].eloOnline;
      }
      return { elo, score: state.scores[s], won: state.winners.includes(s) };
    });

    const handVals = handTrack.matchId === state.matchId ? Object.values(handTrack.rounds) : [];
    const avgHandStrength = handVals.length
      ? handVals.reduce((a, b) => a + b, 0) / handVals.length
      : null;

    const prevBucketCount = (acc.matches || []).filter((m) => {
      const mHuman = !!(m.online && Array.isArray(m.rivals) && m.rivals.some((r) => !BOT_TAG_RE.test(r.name || "")));
      return isRankedOnline ? mHuman : !mHuman;
    }).length;

    const eloRes = computeEloDelta({
      myElo: isRankedOnline ? acc.eloOnline : acc.eloPractice,
      rivals: eloRivals,
      myScore: state.scores[me],
      won: state.winners.includes(me),
      fast: !!state.fast,
      matchesInBucket: prevBucketCount,
      avgPerformance: !isRankedOnline && practiceReview ? practiceReview.avgPerformance : null,
      avgHandStrength,
    });

    if (isRankedOnline) {
      acc.eloOnline = eloRes.after;
      acc.eloPeakOnline = Math.max(acc.eloPeakOnline || ELO_START, eloRes.after);
    } else {
      acc.eloPractice = eloRes.after;
      acc.eloPeakPractice = Math.max(acc.eloPeakPractice || ELO_START, eloRes.after);
    }

    lastElo = Object.assign({ matchId: id, kind: isRankedOnline ? "online" : "practice" }, eloRes);

    const rh = state.roundHistory || [];
    const mine = rh.filter((r) => r.apostador === me);
    const defs = rh.filter((r) => r.apostador !== me);
    const trumpStats = {};
    let maxBidMade = 0;
    for (const r of mine) {
      if (r.trunfo && ["C", "E", "O", "P"].includes(r.trunfo)) {
        if (!trumpStats[r.trunfo]) trumpStats[r.trunfo] = [0, 0];
        trumpStats[r.trunfo][1] += 1;
        if (r.ganhou) trumpStats[r.trunfo][0] += 1;
      }
      if (r.ganhou && Number(r.aposta) > maxBidMade) maxBidMade = Number(r.aposta);
    }
    const matchRec = {
      id,
      at: Date.now(),
      online: state.mode !== "LOCAL",
      fast: !!state.fast,
      won: state.winners.includes(me),
      score: state.scores[me],
      eloKind: isRankedOnline ? "online" : "practice",
      eloDelta: eloRes.delta,
      eloAfter: eloRes.after,
      rivals: others.map((s) => ({ name: state.seats[s].name, score: state.scores[s] })),
      rounds: state.roundNumber,
      bids: mine.length,
      made: mine.filter((r) => r.ganhou).length,
      bidSum: mine.reduce((s, r) => s + (Number(r.aposta) || 0), 0),
      bullseyes: mine.filter((r) => r.tipo === "Bullseye").length,
      lucky: mine.filter((r) => r.tipo === "Lucky" && r.ganhou).length,
      luckyTotal: mine.filter((r) => r.tipo === "Lucky").length,
      unluckyTotal: mine.filter((r) => r.tipo === "Unlucky").length,
      unluckyFail: mine.filter((r) => r.tipo === "Unlucky" && !r.ganhou).length,
      defRounds: defs.length,
      defWins: defs.filter((r) => !r.ganhou).length,
    };
    if (Object.keys(trumpStats).length) matchRec.trumpStats = trumpStats;
    if (maxBidMade > 0) matchRec.maxBidMade = maxBidMade;
    acc.matches.push(matchRec);
    if (acc.matches.length > MAX_MATCHES) acc.matches.shift();
    const savedOk = writeAll(all);
    if (savedOk && acc.cloudId) scheduleCloudSync();
    emitQuestEvents({
      match: 1,
      win: state.winners.includes(me) ? 1 : 0,
      online: state.mode !== "LOCAL" ? 1 : 0,
      fast: state.fast ? 1 : 0,
      match_pts: Math.max(0, Number(state.scores[me]) || 0),
    });
    if (global.SuecaPasse && global.SuecaPasse.renderButton) global.SuecaPasse.renderButton();
    const sign = eloRes.delta >= 0 ? "+" : "";
    pending.push({
      text: savedOk
        ? T("Partida guardada! ") + (isRankedOnline ? "ELO Online: " : T("ELO Treino: ")) + eloRes.after + " (" + sign + eloRes.delta + ")"
        : T("Sem espaço para guardar a partida."),
    });
  }

  /** Só depois de a última carta virar, para não estragar a surpresa. */
  function announce() {
    for (const p of pending) if (!p.conquista) U.showToast(p.text);
    const won = pending.filter((p) => p.conquista).map((p) => p.conquista);
    if (won.length) {
      U.shareProfile();
      global.SuecaAudio.sfx.bid(6);
      // Várias de uma vez vão num só aviso, para não taparem o resultado
      U.showToast(won.length === 1
        ? T("Conquista: ") + T(won[0].name) + " (" + T(won[0].desc) + ")"
        : won.length + T(" conquistas: ") + won.map((a) => T(a.name)).join(", "), false, "conquista");
    }
    pending = [];
  }

  function summary(matches) {
    const sum = (k) => matches.reduce((n, m) => n + (m[k] || 0), 0);
    let best = 0;
    let run = 0;
    for (const m of matches) {
      run = m.won ? run + 1 : 0;
      best = Math.max(best, run);
    }
    const wins = matches.filter((m) => m.won).length;
    const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
    return {
      total: matches.length, wins, losses: matches.length - wins, rate: pct(wins, matches.length), run, best,
      bids: sum("bids"), bidRate: pct(sum("made"), sum("bids")), bullseyes: sum("bullseyes"), lucky: sum("lucky"),
    };
  }

  // --- Raio-X do Jogador & Índice de Borrado (Local e Público no Ranking) ---

  function luckTierFor(score) {
    if (score === null) return { icon: "❓", label: "Sem dados", color: "#9eb8ab" };
    if (score >= 75) return { icon: "🍀", label: "Borrado Supremo", color: "#52e58c" };
    if (score >= 60) return { icon: "✨", label: "Abençoado", color: "#7ef2ad" };
    if (score >= 42) return { icon: "⚖️", label: "Equilibrado", color: "#f8dc8c" };
    if (score >= 26) return { icon: "🌧️", label: "Nuvem Negra", color: "#ff9b54" };
    return { icon: "💀", label: "Amaldiçoado", color: "#ff6b6b" };
  }

  function computeXRayFromRaw(raw, fallbackRow) {
    const r = raw && typeof raw === "object" ? raw : {};
    const fb = fallbackRow && typeof fallbackRow === "object" ? fallbackRow : {};
    const num = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);
    const played = num(r.played || fb.matches_played);
    const wins = num(r.wins || fb.wins);
    const rounds = num(r.rounds);
    const bids = num(r.bids);
    const made = num(r.made);
    const bullseyes = num(r.bullseyes);
    const lucky = num(r.lucky);
    const bidSum = num(r.bidSum);
    const bidSumCount = num(r.bidSumCount) || (bidSum > 0 ? bids : 0);
    const luckyTotal = num(r.luckyTotal);
    const unluckyTotal = num(r.unluckyTotal);
    const unluckyFail = num(r.unluckyFail);
    const defRounds = num(r.defRounds);
    const defWins = num(r.defWins);

    const winRate = played > 0 ? Math.round((100 * wins) / played) : null;
    const bidRate = bids > 0 ? Math.round((100 * made) / bids) : null;
    const avgBid = bidSum > 0 && bidSumCount > 0 ? Math.round((bidSum / bidSumCount) * 10) / 10 : null;
    const defRate = defRounds > 0 ? Math.round((100 * defWins) / defRounds) : null;
    const bidShare = rounds > 0 ? Math.round((100 * bids) / rounds) : null;

    // Índice de Borrado (0–100): combina Lucky rescues, Unlucky betrayals e Bullseyes
    let luckScore = null;
    const detailedEvents = luckyTotal + unluckyTotal;
    if (detailedEvents >= 2) {
      const lRate = luckyTotal > 0 ? lucky / luckyTotal : 0.35;
      const uFailRate = unluckyTotal > 0 ? unluckyFail / unluckyTotal : 0.35;
      const bullBonus = bids > 0 ? Math.min(18, (bullseyes / bids) * 65) : 0;
      const rawScore = 50 + (lRate - 0.35) * 44 + (0.35 - uFailRate) * 44 + bullBonus;
      const conf = Math.min(1, detailedEvents / 8);
      luckScore = Math.max(5, Math.min(98, Math.round(50 + (rawScore - 50) * conf)));
    } else if (bids >= 2) {
      const lPerBid = lucky / bids;
      const bPerBid = bullseyes / bids;
      const rawScore = 50 + (lPerBid - 0.05) * 240 + Math.min(20, bPerBid * 180);
      const conf = Math.min(1, bids / 12);
      luckScore = Math.max(12, Math.min(96, Math.round(50 + (rawScore - 50) * conf)));
    }

    // ADN / Estilo de Jogo
    let style;
    if (played < 2 || bids < 2) {
      style = { icon: "🌱", label: "Em Aquecimento", desc: "Joga mais algumas partidas para revelar o teu estilo!" };
    } else if (bids >= 5 && bullseyes / bids >= 0.14) {
      style = { icon: "🎯", label: "Sniper", desc: "Cirúrgico nas contas — crava Bullseyes como ninguém." };
    } else if ((avgBid !== null && avgBid >= 61) || (bidShare !== null && bidShare >= 48)) {
      style = { icon: "🔥", label: "Kamikaze", desc: "Não tem medo do leilão — entra a matar e arrisca alto!" };
    } else if (defRate !== null && defRate >= 58 && (bidShare === null || bidShare <= 36)) {
      style = { icon: "🛡️", label: "Muralha", desc: "Espera pelo erro alheio e derruba apostas na defesa." };
    } else if (bidRate !== null && bidRate >= 72 && bids >= 5) {
      style = { icon: "🧊", label: "Calculista", desc: "Só entra no leilão quando tem a mão bem controlada." };
    } else if (played >= 5 && winRate !== null && winRate >= 55) {
      style = { icon: "👑", label: "Dominador", desc: "Controla a mesa e ganha consistentemente." };
    } else if (bidRate !== null && bidRate <= 45 && bids >= 6) {
      style = { icon: "🎲", label: "Caótico", desc: "Pura adrenalina — leilões arrojados até à última carta." };
    } else {
      style = { icon: "🃏", label: "Versátil", desc: "Equilibrado entre ataque no leilão e defesa sólida." };
    }

    return {
      played, wins, rounds, bids, made, bullseyes, lucky,
      luckyTotal, unluckyTotal, unluckyFail, defRounds, defWins,
      winRate, bidRate, avgBid, defRate, bidShare,
      luckScore,
      luckTier: luckTierFor(luckScore),
      style,
    };
  }

  function computeXRay(matches) {
    const list = (Array.isArray(matches) ? matches : []).filter((m) => m && !m.classic4 && !m.italiana5);
    const raw = {
      played: list.length,
      wins: 0,
      rounds: 0,
      bids: 0,
      made: 0,
      bullseyes: 0,
      lucky: 0,
      bidSum: 0,
      bidSumCount: 0,
      luckyTotal: 0,
      unluckyTotal: 0,
      unluckyFail: 0,
      defRounds: 0,
      defWins: 0,
    };
    for (const m of list) {
      if (m.won) raw.wins += 1;
      raw.rounds += Number(m.rounds) || 0;
      const b = Number(m.bids) || 0;
      raw.bids += b;
      raw.made += Number(m.made) || 0;
      raw.bullseyes += Number(m.bullseyes) || 0;
      raw.lucky += Number(m.lucky) || 0;
      if (Number(m.bidSum) > 0 && b > 0) {
        raw.bidSum += Number(m.bidSum);
        raw.bidSumCount += b;
      }
      raw.luckyTotal += Number(m.luckyTotal) || 0;
      raw.unluckyTotal += Number(m.unluckyTotal) || 0;
      raw.unluckyFail += Number(m.unluckyFail) || 0;
      raw.defRounds += Number(m.defRounds) || 0;
      raw.defWins += Number(m.defWins) || 0;
    }
    return computeXRayFromRaw(raw);
  }

  function renderXRayHtml(xr) {
    if (!xr) return "";
    const luckVal = xr.luckScore !== null ? xr.luckScore + "/100" : "—";
    const luckPct = xr.luckScore !== null ? xr.luckScore : 50;
    const luckDetail = xr.unluckyTotal > 0 || xr.luckyTotal > 0
      ? T("Salvo:") + " " + xr.lucky + (xr.luckyTotal ? "/" + xr.luckyTotal : "") + " · " + T("Tramado:") + " " + xr.unluckyFail + (xr.unluckyTotal ? "/" + xr.unluckyTotal : "")
      : T("Salvo pela Lucky:") + " " + xr.lucky + " · Bullseyes: " + xr.bullseyes;
    return (
      '<div class="xray-card">' +
        '<div class="xray-head">' +
          '<div><strong>📊 ' + T("Raio-X do Jogador") + '</strong><small>' + U.escapeHtml(T(xr.style.desc)) + "</small></div>" +
          '<span class="xray-style-badge">' + xr.style.icon + " " + U.escapeHtml(T(xr.style.label)) + "</span>" +
        "</div>" +
        '<div class="xray-luck-box" style="--luck-c:' + xr.luckTier.color + '">' +
          '<div class="xray-luck-top">' +
            '<span>' + xr.luckTier.icon + " " + T("Índice de Borrado") + ': <strong style="color:' + xr.luckTier.color + '">' + U.escapeHtml(T(xr.luckTier.label)) + "</strong></span>" +
            '<b>' + luckVal + "</b>" +
          "</div>" +
          '<div class="win-bar xray-luck-bar"><i style="width:' + luckPct + '%;background:' + xr.luckTier.color + '"></i></div>' +
          '<small class="xray-luck-sub">' + luckDetail + "</small>" +
        "</div>" +
        '<div class="xray-grid">' +
          '<div class="xray-cell"><strong>' + (xr.avgBid !== null ? xr.avgBid : "—") + "</strong><span>" + T("Aposta Média") + "</span></div>" +
          '<div class="xray-cell"><strong>' + (xr.bidRate !== null ? xr.bidRate + "%" : "—") + "</strong><span>" + T("Sucesso Leilão") + "</span></div>" +
          '<div class="xray-cell"><strong>' + (xr.defRate !== null ? xr.defRate + "%" : "—") + "</strong><span>" + T("Muralha Defesa") + "</span></div>" +
          '<div class="xray-cell"><strong>' + (xr.bidShare !== null ? xr.bidShare + "%" : "—") + "</strong><span>" + T("Agressividade") + "</span></div>" +
        "</div>" +
      "</div>"
    );
  }

  // --- Naipe da Sorte & Recordes Pessoais ---

  const SUIT_META = [
    { suit: "C", sym: "♥", name: "Copas", red: true },
    { suit: "E", sym: "♠", name: "Espadas", red: false },
    { suit: "O", sym: "♦", name: "Ouros", red: true },
    { suit: "P", sym: "♣", name: "Paus", red: false },
  ];

  function computeRecordsFromRaw(raw, matches) {
    const r = raw && typeof raw === "object" ? raw : {};
    const ts = r.trumpStats && typeof r.trumpStats === "object" ? r.trumpStats : {};
    const suits = SUIT_META.map((m) => {
      const pair = Array.isArray(ts[m.suit]) ? ts[m.suit] : [0, 0];
      const made = Math.max(0, Number(pair[0]) || 0);
      const total = Math.max(made, Number(pair[1]) || 0);
      const rate = total > 0 ? Math.round((100 * made) / total) : null;
      return Object.assign({}, m, { made, total, rate });
    });

    const withData = suits.filter((s) => s.total > 0);
    let bestSuit = null;
    let worstSuit = null;
    if (withData.length >= 1) {
      const sortedBest = withData.slice().sort((a, b) => b.rate - a.rate || b.total - a.total);
      if (withData.length >= 2 || sortedBest[0].rate >= 50) bestSuit = sortedBest[0];
      if (withData.length >= 2) {
        const sortedWorst = withData.slice().sort((a, b) => a.rate - b.rate || b.total - a.total);
        if (sortedWorst[0].suit !== bestSuit.suit && sortedWorst[0].rate < bestSuit.rate) {
          worstSuit = sortedWorst[0];
        }
      }
    }

    const maxBidMade = Math.max(0, Number(r.maxBidMade) || 0);
    const bestStreak = Math.max(0, Number(r.bestStreak) || 0);

    let nemesis = null;
    let victim = null;
    const showH2h = Array.isArray(matches);
    if (showH2h && matches.length) {
      const h2h = computeHeadToHead(matches).filter((x) => x.played >= 2);
      const humans = h2h.filter((x) => !x.isBot);
      const pool = humans.length >= 2 ? humans : h2h;
      const lossPool = pool.filter((x) => x.losses > 0).sort((a, b) => a.rate - b.rate || b.losses - a.losses || b.played - a.played);
      const winPool = pool.filter((x) => x.wins > 0).sort((a, b) => b.rate - a.rate || b.wins - a.wins || b.played - a.played);
      if (lossPool.length) nemesis = lossPool[0];
      if (winPool.length) {
        victim = winPool.find((x) => !nemesis || x.name !== nemesis.name) || (pool.length === 1 ? winPool[0] : null);
      }
    }

    return {
      suits,
      bestSuit,
      worstSuit,
      hasSuitData: withData.length > 0,
      maxBidMade,
      bestStreak,
      nemesis,
      victim,
      showH2h,
    };
  }

  function computeRecords(matches) {
    const all = Array.isArray(matches) ? matches : [];
    const ts = { C: [0, 0], E: [0, 0], O: [0, 0], P: [0, 0] };
    let maxBidMade = 0;
    let bestStreak = 0;
    let run = 0;
    for (const m of all) {
      if (!m) continue;
      run = m.won ? run + 1 : 0;
      if (run > bestStreak) bestStreak = run;
      if (m.classic4 || m.italiana5) continue;
      if (Number(m.maxBidMade) > maxBidMade) maxBidMade = Number(m.maxBidMade);
      if (m.trumpStats && typeof m.trumpStats === "object") {
        for (const s of ["C", "E", "O", "P"]) {
          const p = m.trumpStats[s];
          if (Array.isArray(p)) {
            ts[s][0] += Math.max(0, Number(p[0]) || 0);
            ts[s][1] += Math.max(0, Number(p[1]) || 0);
          }
        }
      }
    }
    return computeRecordsFromRaw({ trumpStats: ts, maxBidMade, bestStreak }, all);
  }

  function renderRecordsHtml(rec) {
    if (!rec) return "";
    const esc = U && U.escapeHtml ? U.escapeHtml : (s) => String(s);
    const headHint = rec.bestSuit
      ? T("Naipe da Sorte:") + " " + rec.bestSuit.sym + " " + T(rec.bestSuit.name) + " (" + rec.bestSuit.rate + "%)"
      : T("Aposta em 3J para descobrir o teu naipe da sorte!");

    const suitsHtml = rec.suits.map((s) => {
      const isBest = rec.bestSuit && rec.bestSuit.suit === s.suit;
      const isWorst = rec.worstSuit && rec.worstSuit.suit === s.suit;
      const cls = isBest ? " best" : isWorst ? " worst" : "";
      const symStyle = s.red ? ' style="color:#ff7a7a"' : "";
      const tag = isBest ? "🍀 " : isWorst ? "💀 " : "";
      return (
        '<div class="suit-luck-cell' + cls + '">' +
          '<div class="sl-sym"' + symStyle + ">" + s.sym + "</div>" +
          "<strong>" + (s.rate !== null ? tag + s.rate + "%" : "—") + "</strong>" +
          "<span>" + (s.total > 0 ? s.made + "/" + s.total : T(s.name)) + "</span>" +
        "</div>"
      );
    }).join("");

    const pills = [
      '<div class="record-pill"><small>🏆 ' + T("Maior Aposta Cumprida") + "</small><strong>" + (rec.maxBidMade > 0 ? rec.maxBidMade + " pts" : "—") + "</strong></div>",
      '<div class="record-pill"><small>🔥 ' + T("Melhor Série") + "</small><strong>" + (rec.bestStreak > 0 ? rec.bestStreak + " " + (rec.bestStreak === 1 ? T("vitória") : T("vitórias")) : "—") + "</strong></div>",
    ];
    if (rec.showH2h || rec.nemesis || rec.victim) {
      pills.push(
        '<div class="record-pill nemesis"><small>💀 ' + T("Teu Carrasco") + "</small><strong>" +
          (rec.nemesis ? esc(I.bot(rec.nemesis.name)) + " (" + rec.nemesis.rate + "%)" : "—") +
        "</strong></div>"
      );
      pills.push(
        '<div class="record-pill victim"><small>🎯 ' + T("Melhor Vítima") + "</small><strong>" +
          (rec.victim ? esc(I.bot(rec.victim.name)) + " (" + rec.victim.rate + "%)" : "—") +
        "</strong></div>"
      );
    }

    return (
      '<div class="records-card">' +
        '<div class="records-head">' +
          '<strong>🍀 ' + T("Naipe da Sorte & Recordes") + "</strong>" +
          "<small>" + esc(headHint) + "</small>" +
        "</div>" +
        '<div class="suit-luck-grid">' + suitsHtml + "</div>" +
        '<div class="records-grid">' + pills.join("") + "</div>" +
      "</div>"
    );
  }

  // --- Janela ---

  function renderButton() {
    const acc = current();
    if (global.SuecaPasse && global.SuecaPasse.renderButton) global.SuecaPasse.renderButton();
    if (global.SuecaTorre && global.SuecaTorre.renderButton) global.SuecaTorre.renderButton();
    const btn = $("btn-home-conta");
    if (acc && U.renderStyledName) {
      btn.innerHTML = U.renderStyledName(acc.name, {
        nameColor: (global.SuecaLook && global.SuecaLook.prefs.nameColor) || "branco",
        dev: isDevAccount(acc),
        compact: true,
      });
    } else {
      btn.textContent = acc ? acc.name : T("Conta");
    }
    const friends = $("btn-home-amigos");
    friends.classList.toggle("hidden", !acc);
    if (!acc) return;
    const requests = (acc.requests || []).length;
    const online = (acc.friends || []).filter((f) => f.ok && F.isOnline(f.code)).length;
    friends.textContent = T("Amigos") + (requests ? " (" + requests + (requests === 1 ? T(" pedido)") : T(" pedidos)")) : online ? " (" + online + " online)" : "");
  }

  function hasLegacyLocalAccounts() {
    const all = readAll();
    return Object.keys(all).some((k) => k.startsWith("u:") && all[k] && all[k].hash);
  }

  function renderForm(error, prefillName) {
    const curLocal = linkingLocal ? current() : null;
    if (localForm && !linkingLocal) {
      $("conta-title").textContent = T("Conta local (antiga)");
      $("conta-body").innerHTML =
        '<form id="conta-form" class="conta-form" data-kind="local">' +
          T('<label class="field-label" for="conta-user">Nome de utilizador</label>') +
          '<input id="conta-user" type="text" maxlength="18" autocomplete="username" autocapitalize="none" required />' +
          T('<label class="field-label" for="conta-pass">Palavra-passe</label>') +
          '<input id="conta-pass" type="password" maxlength="60" autocomplete="current-password" required />' +
          '<p class="conta-error" role="alert">' + U.escapeHtml(error || "") + "</p>" +
          T('<button type="submit" class="btn-primary btn-lg">Entrar na conta local</button>') +
          T('<button type="button" class="btn-ghost" id="btn-conta-cloud-mode">← Voltar para Conta na Nuvem</button>') +
        "</form>";
      return;
    }

    const defaultName = prefillName || (curLocal ? curLocal.name : ($("input-player-name") ? $("input-player-name").value.trim() : ""));
    $("conta-title").textContent = linkingLocal
      ? T("Ligar conta à nuvem")
      : creating
      ? T("Criar conta na nuvem")
      : T("Entrar na conta");

    $("conta-body").innerHTML =
      (linkingLocal
        ? '<p class="cloud-info-box">☁️ ' + T("As tuas partidas, conquistas e amigos locais vão ser guardados na nuvem para usares no PC e no telemóvel!") + "</p>"
        : "") +
      (formInfo ? '<p class="cloud-info-box ok">' + U.escapeHtml(formInfo) + "</p>" : "") +
      '<form id="conta-form" class="conta-form" data-kind="cloud">' +
        T('<label class="field-label" for="conta-user">Nome de utilizador</label>') +
        '<input id="conta-user" type="text" maxlength="18" autocomplete="username" autocapitalize="none" value="' + U.escapeHtml(defaultName) + '" required />' +
        T('<label class="field-label" for="conta-pass">Palavra-passe') + (creating ? T(" (mín. 6 caracteres)") : "") + "</label>" +
        '<input id="conta-pass" type="password" maxlength="72" autocomplete="' + (creating ? "new-password" : "current-password") + '" required />' +
        '<p class="conta-error" role="alert">' + U.escapeHtml(error || "") + "</p>" +
        '<button type="submit" class="btn-primary btn-lg">' + (creating ? T("Criar conta na nuvem") : T("Entrar na conta")) + "</button>" +
        '<button type="button" class="btn-ghost" id="btn-conta-switch">' + (creating ? T("Já tenho conta") : T("Criar uma conta nova")) + "</button>" +
        (linkingLocal
          ? T('<button type="button" class="btn-ghost" id="btn-cancel-link">Cancelar</button>')
          : T('<button type="button" class="btn-ghost" id="btn-copy-load">Carregar uma cópia da conta</button>') +
            (hasLegacyLocalAccounts() ? T('<button type="button" class="btn-ghost" id="btn-conta-local-mode">Entrar numa conta local antiga</button>') : "")) +
      "</form>" +
      T('<p class="conta-note">☁️ A tua conta na nuvem funciona no PC, telemóvel e qualquer browser: vitórias, conquistas, amigos e Frente a Frente ficam sempre sincronizados.</p>');
  }

  function statBox(value, label) {
    return '<div class="stat-box"><strong>' + value + "</strong><span>" + label + "</span></div>";
  }

  function eloChartHtml(acc) {
    const ser = buildEloSeries(acc, eloChartMode);
    const pts = ser.pts.slice(-30);
    const tier = tierForElo(ser.current);
    const W = 320, H = 104, padL = 34, padR = 10, padT = 12, padB = 16;
    const minV = Math.min(950, ...pts) - 20;
    const maxV = Math.max(1050, ...pts) + 20;
    const span = Math.max(60, maxV - minV);
    const xOf = (i) => padL + ((W - padL - padR) * i) / Math.max(1, pts.length - 1);
    const yOf = (v) => padT + (H - padT - padB) * (1 - (v - minV) / span);
    const y1000 = yOf(1000);
    const coords = pts.map((v, i) => xOf(i).toFixed(1) + "," + yOf(v).toFixed(1)).join(" ");
    const areaCoords = xOf(0).toFixed(1) + "," + (H - padB) + " " + coords + " " + xOf(pts.length - 1).toFixed(1) + "," + (H - padB);
    const dots = pts.length <= 24
      ? pts.map((v, i) => '<circle cx="' + xOf(i).toFixed(1) + '" cy="' + yOf(v).toFixed(1) + '" r="2.5" fill="' + tier.color + '"/>').join("")
      : "";

    return (
      '<div class="elo-chart-box">' +
        '<div class="elo-chart-head">' +
          '<div class="elo-chart-tabs">' +
            '<button type="button" class="chip-btn' + (eloChartMode === "online" ? " active" : "") + '" data-elo-chart="online">⚡ ' + T("Online") + "</button>" +
            '<button type="button" class="chip-btn' + (eloChartMode === "practice" ? " active" : "") + '" data-elo-chart="practice">🤖 ' + T("Treino") + "</button>" +
          "</div>" +
          '<span class="elo-peak-tag">🏔️ ' + T("Recorde:") + " <b>" + ser.peak + "</b></span>" +
        "</div>" +
        (pts.length <= 1
          ? '<p class="conta-note" style="margin:6px 0 0">' + T("Joga a tua primeira partida neste modo para começar a desenhar o gráfico de ELO!") + "</p>"
          : '<svg class="win-graph-svg" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + T("Evolução de ELO") + '">' +
              '<line x1="' + padL + '" y1="' + y1000.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y1000.toFixed(1) + '" stroke="rgba(255,255,255,0.2)" stroke-dasharray="3 3"/>' +
              '<text x="2" y="' + (padT + 4) + '" fill="#9ab" font-size="9">' + Math.round(maxV) + "</text>" +
              '<text x="2" y="' + (y1000 + 3).toFixed(1) + '" fill="#9ab" font-size="9">1000</text>' +
              '<text x="2" y="' + (H - padB + 2) + '" fill="#9ab" font-size="9">' + Math.round(minV) + "</text>" +
              '<polygon fill="' + tier.color + '" fill-opacity="0.14" points="' + areaCoords + '"/>' +
              '<polyline fill="none" stroke="' + tier.color + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" points="' + coords + '"/>' +
              dots +
            "</svg>") +
      "</div>"
    );
  }

  function statsHtml(acc) {
    ensureElos(acc);
    const eloOn = acc.eloOnline;
    const eloPr = acc.eloPractice;
    const tOn = tierForElo(eloOn);
    const tPr = tierForElo(eloPr);
    const matches = acc.matches.filter((m) => filter === "tudo" || m.online === (filter === "online"));
    const s = summary(matches);
    const date = new Intl.DateTimeFormat(I.locale, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

    const eloStrip =
      '<div class="elo-dual-grid">' +
        '<div class="elo-card" style="--tier-c:' + tOn.color + '">' +
          '<span class="elo-card-label">⚡ ' + T("ELO Online / Ranked") + "</span>" +
          '<div class="elo-card-main"><strong>' + eloOn + '</strong><span class="elo-tier-pill">' + tOn.icon + " " + T(tOn.name) + "</span></div>" +
          '<small class="elo-card-peak">🏔️ ' + T("Recorde:") + " " + (acc.eloPeakOnline || eloOn) + "</small>" +
        "</div>" +
        '<div class="elo-card" style="--tier-c:' + tPr.color + '">' +
          '<span class="elo-card-label">🤖 ' + T("ELO Modo Treino") + "</span>" +
          '<div class="elo-card-main"><strong>' + eloPr + '</strong><span class="elo-tier-pill">' + tPr.icon + " " + T(tPr.name) + "</span></div>" +
          '<small class="elo-card-peak">🏔️ ' + T("Recorde:") + " " + (acc.eloPeakPractice || eloPr) + "</small>" +
        "</div>" +
      "</div>" +
      eloChartHtml(acc);

    const rows = matches.slice(-50).reverse().map((m) => {
      const eloTag = Number.isFinite(m.eloDelta)
        ? ' · <span class="hist-elo ' + (m.eloDelta >= 0 ? "up" : "down") + '">' + (m.eloDelta >= 0 ? "+" : "") + m.eloDelta + " ELO</span>"
        : "";
      return '<li class="' + (m.won ? "won" : "lost") + '">' +
        '<b>' + (m.won ? (I.en ? "W" : "V") : I.en ? "L" : "D") + "</b>" +
        '<span class="hist-main"><strong>' + m.score + T(" pts</strong> contra ") +
          m.rivals.map((r) => U.escapeHtml(I.bot(r.name)) + " " + r.score).join(T(" e ")) +
        "<small>" + date.format(new Date(m.at)) + " · " + (m.online ? "Online" : T("Treino")) + (m.fast ? T(" · Rápido") : "") + " · " + m.rounds + (m.rounds === 1 ? T(" ronda") : T(" rondas")) + eloTag + "</small></span>" +
      "</li>";
    }).join("");

    return (
      eloStrip +
      renderXRayHtml(computeXRay(matches)) +
      renderRecordsHtml(computeRecords(matches)) +
      '<div class="opt-row conta-filter">' +
        [["tudo", T("Tudo")], ["online", "Online"], ["treino", T("Treino")]].map(([id, label]) =>
          '<button type="button" class="opt-btn' + (filter === id ? " active" : "") + '" aria-pressed="' + (filter === id) + '" data-filter="' + id + '"><span>' + label + "</span></button>"
        ).join("") +
      "</div>" +
      '<div class="win-rate"><strong>' + (s.total ? s.rate + "%" : "—") + T("</strong><span>vitórias<br>") + s.wins + (I.en ? "W · " : "V · ") + s.losses + (I.en ? "L" : "D") + "</span>" +
        (s.total ? '<div class="win-bar">' : '<div class="win-bar empty">') + '<i style="width:' + s.rate + '%"></i></div></div>' +
      '<div class="stat-grid">' +
        statBox(s.total, T("partidas")) +
        statBox(s.run, T("vitórias seguidas")) +
        statBox(s.best, T("melhor série")) +
        statBox(s.bids ? s.bidRate + "%" : "—", T("apostas cumpridas")) +
        statBox(s.bullseyes, "Bullseyes") +
        statBox(s.lucky, T("salvo pela Lucky")) +
      "</div>" +
      T("<h4>Histórico</h4>") +
      (rows ? '<ul class="hist-list">' + rows + "</ul>" : T('<p class="conta-note">Ainda sem partidas aqui. Só contam as que chegam ao fim.</p>'))
    );
  }

  /** Sempre pela mesma ordem (raridade e depois nome), ganhas ou não, para se poder comparar com a de um amigo.
   * `mine`: as minhas, quando a lista é de outra pessoa; as secretas só mostram como se fazem a quem já as tem. */
  function conquistasList(got, foot, progress, mine) {
    const count = C.LIST.filter((a) => got[a.id]).length;
    const list = C.LIST.slice().sort((a, b) => a.tier - b.tier || T(a.name).localeCompare(T(b.name), I.locale));
    return (
      '<div class="win-rate"><strong>' + count + "/" + C.LIST.length + T("</strong><span>conquistas</span>") +
        '<div class="win-bar empty"><i style="width:' + Math.round((100 * count) / C.LIST.length) + '%"></i></div></div>' +
      '<ul class="conq-list">' + list.map((a) => {
        const has = !!got[a.id];
        const value = progress ? progress(a) : 0;
        const note = foot(a, has, value);
        return '<li class="tier-' + a.tier + (has ? " got" : "") + '">' + global.SuecaLook.nuggetSvg() +
          "<div><strong>" + T(a.name) + " <small>" + TIERS[a.tier] + "</small></strong><span>" + (a.secret && !(mine || got)[a.id] ? T("Conquista secreta: descobre como se faz") : T(a.desc)) + "</span>" +
          (progress && !has && a.goal > 1 ? '<div class="win-bar empty"><i style="width:' + (100 * value) / a.goal + '%"></i></div>' : "") +
          (note ? "<em>" + note + "</em>" : "") + "</div></li>";
      }).join("") + "</ul>"
    );
  }

  function conquistasHtml(acc) {
    const got = acc.unlocked || {};
    const date = new Intl.DateTimeFormat(I.locale, { day: "2-digit", month: "2-digit", year: "numeric" });
    return conquistasList(got, (a, has, value) => (has ? T("Conseguida a ") + date.format(new Date(got[a.id])) : a.goal > 1 ? value + T(" de ") + a.goal : ""), C.progress(acc.matches));
  }

  /** O que os outros jogadores da mesa podem ver de mim. */
  async function getProfile(room) {
    const acc = current();
    const nameColor = (global.SuecaLook && global.SuecaLook.prefs.nameColor) || "branco";
    const trickFx = (global.SuecaLook && global.SuecaLook.prefs.trickFx) || "nenhum";
    if (!acc) return { acc: false, nameColor, trickFx, dev: false, title: "", frame: "", eloOnline: ELO_START, eloPractice: ELO_START };
    ensureElos(acc);
    const s = summary(acc.matches);
    return {
      acc: true, got: Object.keys(acc.unlocked || {}), wins: s.wins, played: s.total,
      tag: acc.friendCode ? await F.tagFor(acc.friendCode, room) : "",
      nameColor,
      trickFx,
      dev: isDevAccount(acc),
      title: currentTitle(),
      frame: currentFrame(),
      eloOnline: acc.eloOnline,
      eloPractice: acc.eloPractice,
    };
  }

  /** Garante que a conta tem código de amigo e está ligada. */
  async function ensureCode() {
    if (current().friendCode) return;
    update((a) => { a.friendCode = F.newCode(); });
    await F.start();
    U.shareProfile();
  }

  function amigosHtml(acc) {
    return (
      T('<p class="conta-note">Envia o teu código a um amigo, ou escreve aqui o dele. Quem tiver o código pode ver quando estás online.</p>') +
      '<div class="amigo-code"><strong>' + F.showCode(acc.friendCode) + T('</strong><button type="button" class="btn-secondary" id="btn-code-copy">Copiar</button></div>') +
      T('<form id="amigo-form" class="amigo-form"><label class="field-label" for="amigo-input">Código do teu amigo</label>') +
        '<div><input id="amigo-input" type="text" maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX" />' +
        T('<button type="submit" class="btn-primary">Adicionar</button></div><p class="conta-error" role="alert"></p></form>') +
      '<div id="amigos-list">' + amigosListHtml(acc) + "</div>"
    );
  }

  function agoText(at) {
    const min = Math.round((Date.now() - at) / 60000);
    if (min < 2) return T("agora mesmo");
    if (min < 60) return T("há ") + min + T(" min");
    if (min < 1440) return T("há ") + Math.round(min / 60) + T(" h");
    const days = Math.round(min / 1440);
    return T("há ") + days + (days === 1 ? T(" dia") : T(" dias"));
  }

  function amigosListHtml(acc) {
    const requests = acc.requests || [];
    const friends = (acc.friends || []).map((f) => ({ f, on: f.ok && F.isOnline(f.code) }))
      .sort((a, b) => b.on - a.on || b.f.ok - a.f.ok || a.f.name.localeCompare(b.f.name));
    const row = (code, on, name, info, buttons) =>
      '<li><i class="amigo-dot' + (on ? " on" : "") + '"></i><span class="hist-main"><strong>' + U.escapeHtml(name) + "</strong><small>" + U.escapeHtml(info) + "</small></span>" +
        buttons.map(([act, label, cls]) => '<button type="button" class="' + cls + ' btn-sm" data-amigo="' + act + '" data-code="' + code + '">' + label + "</button>").join("") + "</li>";
    return (
      (F.connected() ? "" : T('<p class="conta-note">A ligar ao servidor…</p>')) +
      (requests.length
        ? T("<h4>Pedidos</h4><ul class=\"hist-list\">") + requests.map((r) => row(r.code, false, r.name, T("Quer ser teu amigo"), [["accept", T("Aceitar"), "btn-primary"], ["refuse", T("Recusar"), "btn-ghost"]])).join("") + "</ul>"
        : "") +
      T("<h4>Amigos</h4>") +
      (friends.length
        ? '<ul class="hist-list">' + friends.map(({ f, on }) => row(f.code, on, f.name || F.showCode(f.code),
            !f.ok ? T("À espera que aceite") : on ? T(F.activityOf(f.code)) || "Online" : f.seen ? T("Visto ") + agoText(f.seen) : "Offline",
            [["remove", f.ok ? T("Remover") : T("Cancelar"), "btn-ghost"]])).join("") + "</ul>"
        : T('<p class="conta-note">Ainda não tens amigos na lista.</p>'))
    );
  }

  /** Chamado sempre que muda alguma coisa nos amigos; não mexe no campo onde a pessoa está a escrever. */
  function refreshAmigos() {
    renderButton();
    renderLobbyFriends();
    const list = $("amigos-list");
    const acc = current();
    if (!list || !acc || $("modal-conta").classList.contains("hidden")) return;
    const html = amigosListHtml(acc);
    if (list.dataset.html !== html) {
      list.dataset.html = html;
      list.innerHTML = html;
    }
  }

  /** Amigos online na sala, para o anfitrião convidar. */
  function renderLobbyFriends() {
    const box = $("lobby-friends");
    const acc = current();
    const online = acc && U.openRoom() ? (acc.friends || []).filter((f) => f.ok && F.isOnline(f.code)) : [];
    box.classList.toggle("hidden", !online.length);
    const html = T('<span class="field-label">Amigos online</span><ul class="hist-list">') + online.map((f) => {
      const activity = F.activityOf(f.code);
      const busy = /online/.test(activity); // já está noutra sala ou partida online
      const sent = Date.now() - (invited[f.code] || 0) < 15000;
      return '<li><i class="amigo-dot on"></i><span class="hist-main"><strong>' + U.escapeHtml(f.name) + "</strong><small>" + U.escapeHtml(T(activity)) + "</small></span>" +
        '<button type="button" class="btn-primary btn-sm" data-invite="' + f.code + '"' + (busy || sent ? " disabled" : "") + ">" + (busy ? T("Ocupado") : sent ? T("Convidado") : T("Convidar")) + "</button></li>";
    }).join("") + "</ul>";
    if (box.dataset.html !== html) {
      box.dataset.html = html;
      box.innerHTML = html;
    }
  }

  function closeInvite() {
    clearTimeout(bannerTimer);
    $("invite-banner").classList.add("hidden");
  }

  function showInvite(name, room) {
    if (/online/.test(U.activity())) return; // não interrompe quem já está numa sala
    const banner = $("invite-banner");
    banner.dataset.room = room;
    banner.innerHTML = "<strong>" + U.escapeHtml(name) + T(" convidou-te para jogar</strong>") +
      T('<div><button type="button" class="btn-primary" data-answer="yes">Entrar</button><button type="button" class="btn-ghost" data-answer="no">Agora não</button></div>');
    if (banner.classList.contains("hidden")) global.SuecaAudio.sfx.myTurn();
    banner.classList.remove("hidden");
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(closeInvite, 60000);
  }

  /** Estatísticas Frente a Frente (Head-to-Head) contra cada adversário do histórico. */
  const BOT_TAG_RE = /\s*\((Mestre|Difícil|Equilibrado|Conservador|Agressivo|Master|Hard|Balanced|Conservative|Aggressive)\)\s*$/i;
  function computeHeadToHead(matches) {
    const map = new Map();
    for (const m of matches || []) {
      const seenInMatch = new Set();
      for (const r of m.rivals || []) {
        const rawName = String(r.name || "").trim();
        if (!rawName) continue;
        const isBot = BOT_TAG_RE.test(rawName);
        const key = (isBot ? "bot:" : "hum:") + sameName(rawName);
        if (seenInMatch.has(key)) continue;
        seenInMatch.add(key);
        let rec = map.get(key);
        if (!rec) {
          rec = { name: rawName, isBot, played: 0, wins: 0, losses: 0, last5: [] };
          map.set(key, rec);
        }
        rec.name = rawName;
        rec.played += 1;
        if (m.won) rec.wins += 1;
        else rec.losses += 1;
        rec.last5.push(!!m.won);
        if (rec.last5.length > 5) rec.last5.shift();
      }
    }
    const list = [...map.values()].map((rec) =>
      Object.assign(rec, { rate: rec.played ? Math.round((100 * rec.wins) / rec.played) : 0 })
    );
    list.sort((a, b) => Number(a.isBot) - Number(b.isBot) || b.played - a.played || b.rate - a.rate || a.name.localeCompare(b.name));
    return list;
  }

  function h2hHtml(acc) {
    const all = computeHeadToHead(acc.matches);
    const hasHumans = all.some((x) => !x.isBot);
    const activeFilter = !hasHumans && all.length > 0 ? "all" : h2hFilter;
    const shown = activeFilter === "humans" ? all.filter((x) => !x.isBot) : all;

    const rows = shown.map((r) => {
      const form = r.last5.map((w) =>
        '<i class="h2h-pill ' + (w ? "win" : "lose") + '">' + (w ? (I.en ? "W" : "V") : (I.en ? "L" : "D")) + "</i>"
      ).join("");
      return (
        '<li class="h2h-item">' +
          '<div class="h2h-top">' +
            '<strong class="h2h-name">' + U.escapeHtml(I.bot(r.name)) + (r.isBot ? ' <small class="h2h-bot-tag">Bot</small>' : "") + "</strong>" +
            '<span class="h2h-rec"><b>' + r.wins + (I.en ? "W" : "V") + "</b> – " + r.losses + (I.en ? "L" : "D") + " (" + r.rate + "%)</span>" +
          "</div>" +
          '<div class="win-bar"><i style="width:' + r.rate + '%"></i></div>' +
          '<div class="h2h-foot">' +
            "<span>" + r.played + " " + (r.played === 1 ? T("partida") : T("partidas")) + "</span>" +
            '<span class="h2h-form">' + T("Últimos:") + " " + form + "</span>" +
          "</div>" +
        "</li>"
      );
    }).join("");

    return (
      '<div class="opt-row conta-filter">' +
        [["humans", T("Amigos / Humanos")], ["all", T("Todos (incl. Bots)")]].map(([id, label]) =>
          '<button type="button" class="opt-btn' + (activeFilter === id ? " active" : "") + '" aria-pressed="' + (activeFilter === id) + '" data-h2h="' + id + '"><span>' + label + "</span></button>"
        ).join("") +
      "</div>" +
      (rows
        ? '<ul class="h2h-list">' + rows + "</ul>"
        : T('<p class="conta-note">Ainda não tens partidas registadas contra adversários aqui. Joga uma partida até ao fim para veres o teu frente a frente!</p>'))
    );
  }

  function renderProfile(acc) {
    if (tab === "amigos" && !acc.friendCode) {
      update((a) => { a.friendCode = F.newCode(); });
      F.start();
      acc = current();
    }
    if (U.renderStyledName) {
      $("conta-title").innerHTML = U.renderStyledName(acc.name, {
        nameColor: (global.SuecaLook && global.SuecaLook.prefs.nameColor) || "branco",
        dev: isDevAccount(acc),
      });
    } else {
      $("conta-title").textContent = acc.name;
    }
    const pages = { stats: statsHtml, h2h: h2hHtml, conquistas: conquistasHtml, amigos: amigosHtml };
    const cloudBanner = acc.cloudId
      ? '<div class="cloud-status-bar">' +
          '<span>☁️ <strong>' +
            (syncStatus === "syncing" ? T("A sincronizar...") : syncStatus === "offline" ? T("Offline (guardado aqui)") : T("Conta na nuvem (PC + Telemóvel)")) +
          "</strong></span>" +
          '<button type="button" class="btn-ghost btn-sm" id="btn-cloud-sync">' + T("Sincronizar") + "</button>" +
        "</div>"
      : '<div class="cloud-migrate-bar">' +
          '<div><strong>☁️ ' + T("Conta só neste dispositivo") + "</strong><small>" + T("Liga à nuvem para usares a mesma conta no PC e no telemóvel sem perderes nada.") + "</small></div>" +
          '<button type="button" class="btn-primary btn-sm" id="btn-cloud-link">' + T("Ligar à Nuvem") + "</button>" +
        "</div>";
    $("conta-body").innerHTML =
      cloudBanner +
      '<div class="opt-row conta-filter conta-tabs">' +
        [["stats", T("Vitórias")], ["h2h", T("Frente a Frente")], ["conquistas", T("Conquistas")], ["amigos", T("Amigos")]].map(([id, label]) =>
          '<button type="button" class="opt-btn' + (tab === id ? " active" : "") + '" aria-pressed="' + (tab === id) + '" data-tab="' + id + '"><span>' + label + "</span></button>"
        ).join("") +
      "</div>" +
      pages[tab](acc) +
      T('<div class="conta-copy"><p class="conta-note">Tens esta conta noutro browser ou aparelho? Guarda lá uma cópia e carrega-a aqui: as partidas, as conquistas e os amigos ficam juntos.</p>') +
        T('<button type="button" class="btn-secondary" id="btn-copy-save">Guardar uma cópia</button><button type="button" class="btn-secondary" id="btn-copy-load">Carregar uma cópia</button></div>') +
      T('<div class="conta-actions"><button type="button" class="btn-secondary" id="btn-conta-logout">Sair da conta</button>') +
      T('<button type="button" class="btn-ghost" id="btn-conta-delete">Apagar conta</button></div>');
  }

  function render(error, prefillEmail) {
    const acc = current();
    if (acc && !linkingLocal) renderProfile(acc);
    else renderForm(error, prefillEmail);
  }

  function close() {
    linkingLocal = false;
    $("modal-conta").classList.add("hidden");
  }

  document.addEventListener("DOMContentLoaded", () => {
    F.init({
      get: current,
      update,
      activity: U.activity,
      onChange: refreshAmigos,
      onInvite: showInvite,
      notify: (text) => { if (!U.atTable()) U.showToast(text); },
    });
    renderButton();
    if (current()) {
      keepData();
      if (current().cloudId && Cloud && Cloud.isLoggedIn()) syncCloud({ silent: true });
    }
    unlock(careerIds()); // partidas de versões anteriores também contam
    announce();
    const openOn = (page) => {
      tab = page;
      linkingLocal = false;
      localForm = false;
      formInfo = "";
      creating = false;
      render();
      $("modal-conta").classList.remove("hidden");
      if (current() && current().cloudId) syncCloud({ silent: true });
      if (page === "amigos" && F.refreshLastSeen) F.refreshLastSeen(true);
    };
    $("btn-home-conta").addEventListener("click", () => openOn("stats"));
    $("btn-home-amigos").addEventListener("click", () => openOn("amigos"));
    $("lobby-friends").addEventListener("click", (e) => {
      const button = e.target.closest("[data-invite]");
      if (!button || !U.openRoom()) return;
      invited[button.dataset.invite] = Date.now();
      F.invite(button.dataset.invite, U.openRoom());
      renderLobbyFriends();
    });
    $("invite-banner").addEventListener("click", (e) => {
      const button = e.target.closest("[data-answer]");
      if (!button) return;
      closeInvite();
      if (button.dataset.answer === "yes") {
        close();
        U.joinRoom($("invite-banner").dataset.room);
      }
    });
    // Entrar, sair ou mudar de conta noutro separador
    global.addEventListener("storage", (e) => {
      if (e.key !== SESSION_KEY) return;
      F.start();
      renderButton();
    });
    $("btn-close-conta").addEventListener("click", close);
    $("modal-conta").addEventListener("click", (e) => {
      if (e.target === $("modal-conta")) close();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") close();
    });

    $("conta-file").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      const problem = loadCopy(file.size < 5e6 ? await file.text() : "");
      if (current()) {
        if (problem) U.showToast(problem, true);
        render();
      } else render(problem);
    });

    const body = $("conta-body");
    body.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (e.target.id === "amigo-form") {
        const input = $("amigo-input");
        const error = e.target.querySelector(".conta-error");
        error.textContent = "";
        try {
          F.add(input.value);
          input.value = "";
          refreshAmigos();
        } catch (err) {
          error.textContent = err.message;
        }
        return;
      }
      const kind = e.target.dataset.kind || "cloud";
      const button = e.target.querySelector("[type=submit]");
      button.disabled = true;
      if (kind === "local") {
        const name = $("conta-user").value;
        try {
          await submit(name, $("conta-pass").value);
          localForm = false;
          render();
        } catch (err) {
          render(err.message);
          if ($("conta-user")) $("conta-user").value = name;
        }
        return;
      }
      const name = $("conta-user") ? $("conta-user").value : "";
      const pass = $("conta-pass") ? $("conta-pass").value : "";
      try {
        await submitCloud(name, pass);
        render();
      } catch (err) {
        render(err.message, name);
      }
    });
    body.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-filter]");
      const eloTab = e.target.closest("[data-elo-chart]");
      const h2hBtn = e.target.closest("[data-h2h]");
      const page = e.target.closest("[data-tab]");
      const friend = e.target.closest("[data-amigo]");
      if (eloTab) {
        eloChartMode = eloTab.dataset.eloChart;
        render();
      } else if (page) {
        tab = page.dataset.tab;
        render();
        body.scrollTop = 0;
        if (tab === "amigos" && F.refreshLastSeen) F.refreshLastSeen(true);
      } else if (h2hBtn) {
        h2hFilter = h2hBtn.dataset.h2h;
        render();
      } else if (friend) {
        const { amigo, code } = friend.dataset;
        if (amigo === "remove" && !confirm(T("Tirar esta pessoa da tua lista de amigos?"))) return;
        F[amigo](code);
        refreshAmigos();
      } else if (e.target.id === "btn-cloud-sync") {
        syncCloud({ manual: true });
      } else if (e.target.id === "btn-cloud-link") {
        linkingLocal = true;
        creating = true;
        formInfo = "";
        render();
      } else if (e.target.id === "btn-cancel-link") {
        linkingLocal = false;
        render();
      } else if (e.target.id === "btn-conta-local-mode") {
        localForm = true;
        formInfo = "";
        render();
      } else if (e.target.id === "btn-conta-cloud-mode") {
        localForm = false;
        formInfo = "";
        render();
      } else if (e.target.id === "btn-code-copy") {
        U.copyText(F.showCode(current().friendCode), T("Código copiado!"));
      } else if (chip) {
        filter = chip.dataset.filter;
        render();
      } else if (e.target.id === "btn-copy-save") {
        saveCopy();
      } else if (e.target.id === "btn-copy-load") {
        $("conta-file").click();
      } else if (e.target.id === "btn-conta-switch") {
        creating = !creating;
        formInfo = "";
        render();
      } else if (e.target.id === "btn-conta-logout") {
        creating = false;
        linkingLocal = false;
        if (Cloud && Cloud.isLoggedIn()) Cloud.signOut();
        setCurrent("");
        render();
      } else if (e.target.id === "btn-conta-delete") {
        if (!confirm(T("Apagar esta conta deste dispositivo? (Se for conta na nuvem, podes voltar a entrar com o teu email.)"))) return;
        const all = readAll();
        delete all[currentKey()];
        writeAll(all);
        if (Cloud && Cloud.isLoggedIn()) Cloud.signOut();
        setCurrent("");
        render();
      }
    });
  });

  global.SuecaConta = {
    mergeAccounts, cleanCopy, computeHeadToHead, track, announce, foundSecret, renderLobbyFriends,
    current, conquistasList, ensureCode, getProfile, refreshAmigos, isDev, isDevAccount, setNameColor, DEV_USERS,
    currentTitle, setTitle, currentFrame, setFrame, claimPassTiers, updateQuests, computeXRay, computeXRayFromRaw, renderXRayHtml, computeRecords, computeRecordsFromRaw, renderRecordsHtml, luckTierFor, computeEloDelta, tierForElo, ELO_START, ELO_TIERS,
    lastEloChange: (matchId) => (lastElo && (!matchId || lastElo.matchId === matchId) ? lastElo : null),
  };
})(window);
