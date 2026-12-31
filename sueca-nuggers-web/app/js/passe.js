/* Sueca Nuggers — Nugger Pass (All-Time Pass de 30 Patamares, 10 → 1000 XP).
 * Progresso calculado a partir dos Pontos Totais All-Time (1 pt Treino = 1 XP · 1 pt Online = 1,5 XP).
 * Tudo sincroniza na Conta na Nuvem e as recompensas equipadas (cores animadas, molduras, títulos e falas)
 * são visíveis por todos os jogadores online e no Ranking! */
(function (global) {
  "use strict";

  const I = global.SuecaI18n;
  const T = I ? I.T : (s) => s;
  const $ = (id) => document.getElementById(id);

  const FRAMES = {
    gelo:     { id: "gelo",     name: "Moldura Gelo",          icon: "❄️" },
    chamas:   { id: "chamas",   name: "Moldura Chamas",        icon: "🔥" },
    diamante: { id: "diamante", name: "Moldura Diamante",      icon: "💎" },
    ouro:     { id: "ouro",     name: "Moldura Dourada Épica", icon: "👑" },
  };

  // 40 Patamares All-Time (10 XP → 1500 XP) — com Holográficos, Efeitos de Vaza e Packs de Som!
  const TIERS = [
    { tier: 1,  xp: 10,   rewards: [{ type: "fala",         id: "ABSOLUTELY COOKED 🍳", label: "Fala: «ABSOLUTELY COOKED 🍳»", icon: "💬" }] },
    { tier: 2,  xp: 20,   rewards: [{ type: "paper",        id: "esmeralda",            label: "Papel de Carta: Esmeralda",     icon: "🃏" }] },
    { tier: 3,  xp: 30,   rewards: [
      { type: "title",     id: "Recruta Nugger", label: "Título: «Recruta Nugger»",       icon: "🏅" },
      { type: "holoStyle", id: "foil",           label: "Holográfico: Foil Prata",        icon: "✨" },
    ] },
    { tier: 4,  xp: 45,   rewards: [{ type: "tableColor",   id: "sakura",               label: "Mesa: Sakura",                  icon: "🎨" }] },
    { tier: 5,  xp: 60,   rewards: [
      { type: "nameColor", id: "gelo", label: "Cor Animada: Gelo Ártico", icon: "❄️" },
      { type: "cutSound",  id: "bonk", label: "Som de Corte: Bonk 🏏",    icon: "🔊" },
    ] },
    { tier: 6,  xp: 75,   rewards: [{ type: "backPattern",  id: "relampago",            label: "Verso: Relâmpago",              icon: "⚡" }] },
    { tier: 7,  xp: 95,   rewards: [{ type: "fala",         id: "CHAMEM O VAR! 📺",     label: "Fala: «CHAMEM O VAR! 📺»",      icon: "💬" }] },
    { tier: 8,  xp: 115,  rewards: [
      { type: "backColor", id: "turquesa", label: "Cor de Verso: Turquesa",   icon: "🎨" },
      { type: "trickFx",   id: "raio",     label: "Efeito de Vaza: Relâmpago", icon: "⚡" },
    ] },
    { tier: 9,  xp: 135,  rewards: [{ type: "tablePattern", id: "brasas",               label: "Mesa Animada: Brasas",          icon: "🔥" }] },
    { tier: 10, xp: 160,  rewards: [
      { type: "nameColor", id: "fogo",   label: "Cor Animada: Fogo / Lava",  icon: "🔥" },
      { type: "holoStyle", id: "prisma", label: "Holográfico: Prisma Holo",  icon: "🌈" },
      { type: "track",     id: "boss",   label: "Música: Boss Fight 8-bits", icon: "🎵" },
    ] },
    { tier: 11, xp: 190,  rewards: [{ type: "paper",        id: "ouroantigo",           label: "Papel de Carta: Ouro Antigo",   icon: "🃏" }] },
    { tier: 12, xp: 220,  rewards: [
      { type: "fala",     id: "NÃO CHORES, LENDÁRIO 👑", label: "Fala: «NÃO CHORES, LENDÁRIO 👑»", icon: "💬" },
      { type: "cutSound", id: "vineboom",                label: "Som de Corte: Vine Boom 💥",      icon: "🔊" },
    ] },
    { tier: 13, xp: 250,  rewards: [{ type: "title",        id: "Mão Quente",           label: "Título: «Mão Quente»",          icon: "🏅" }] },
    { tier: 14, xp: 280,  rewards: [
      { type: "tableColor", id: "cyber", label: "Mesa: Cyberpunk",             icon: "🎨" },
      { type: "trickFx",    id: "gelo",  label: "Efeito de Vaza: Congelamento", icon: "❄️" },
    ] },
    { tier: 15, xp: 315,  rewards: [
      { type: "backPattern", id: "diamante", label: "Verso: Diamante", icon: "💎" },
      { type: "frame",       id: "gelo",     label: "Moldura: Gelo ❄️", icon: "✨" },
    ] },
    { tier: 16, xp: 350,  rewards: [{ type: "nameColor",    id: "toxico",               label: "Cor Animada: Tóxico / Matrix",  icon: "🧪" }] },
    { tier: 17, xp: 385,  rewards: [{ type: "fala",         id: "DEUS DO LEILÃO! 🔨",   label: "Fala: «DEUS DO LEILÃO! 🔨»",    icon: "💬" }] },
    { tier: 18, xp: 420,  rewards: [
      { type: "tablePattern", id: "matrix", label: "Mesa Animada: Chuva Matrix", icon: "💻" },
      { type: "holoStyle",    id: "cyber",  label: "Holográfico: Neon Cyber",    icon: "⚡" },
    ] },
    { tier: 19, xp: 460,  rewards: [{ type: "paper",        id: "neon",                 label: "Papel de Carta: Cyber Neon",    icon: "🃏" }] },
    { tier: 20, xp: 500,  rewards: [
      { type: "nameColor", id: "galaxia", label: "Cor Animada: Galáxia",      icon: "🌌" },
      { type: "cutSound",  id: "cinema",  label: "Som de Corte: Cinema 🎬",   icon: "🔊" },
      { type: "track",     id: "casino",  label: "Música: Casino Jazz 8-bits", icon: "🎵" },
    ] },
    { tier: 21, xp: 550,  rewards: [{ type: "fala",         id: "NEM DEU SUOR 🧊",      label: "Fala: «NEM DEU SUOR 🧊»",       icon: "💬" }] },
    { tier: 22, xp: 600,  rewards: [
      { type: "tableColor", id: "ouroreal", label: "Mesa: Ouro Real",         icon: "🎨" },
      { type: "trickFx",    id: "fogo",     label: "Efeito de Vaza: Chamas",  icon: "🔥" },
    ] },
    { tier: 23, xp: 650,  rewards: [
      { type: "backPattern", id: "chamas",          label: "Verso: Chamas",            icon: "🔥" },
      { type: "title",       id: "Tubarão da Mesa", label: "Título: «Tubarão da Mesa»", icon: "🏅" },
    ] },
    { tier: 24, xp: 700,  rewards: [{ type: "nameColor",    id: "plasma",               label: "Cor Animada: Plasma Elétrico",  icon: "⚡" }] },
    { tier: 25, xp: 750,  rewards: [
      { type: "frame",     id: "chamas",                 label: "Moldura: Chamas 🔥",            icon: "✨" },
      { type: "holoStyle", id: "galaxia",                label: "Holográfico: Galáxia 🌌",       icon: "✨" },
      { type: "fala",      id: "ESTOU A COZINHAR! 👨‍🍳", label: "Fala: «ESTOU A COZINHAR! 👨‍🍳»", icon: "💬" },
    ] },
    { tier: 26, xp: 800,  rewards: [{ type: "tablePattern", id: "nebulosa",             label: "Mesa Animada: Nebulosa",        icon: "🌌" }] },
    { tier: 27, xp: 850,  rewards: [{ type: "backPattern",  id: "coroa",                label: "Verso: Coroa Real",             icon: "👑" }] },
    { tier: 28, xp: 900,  rewards: [
      { type: "nameColor", id: "arcoiris",  label: "Cor Animada: Arco-Íris (Prisma)", icon: "🌈" },
      { type: "track",     id: "finalboss", label: "Música: Final Boss 8-bits",       icon: "🎵" },
    ] },
    { tier: 29, xp: 950,  rewards: [
      { type: "frame", id: "diamante",             label: "Moldura: Diamante 💎",           icon: "✨" },
      { type: "title", id: "Milionário de Pontos", label: "Título: «Milionário de Pontos»", icon: "🏅" },
    ] },
    { tier: 30, xp: 1000, rewards: [
      { type: "frame",     id: "ouro",                 label: "Moldura Dourada Épica 👑",       icon: "✨" },
      { type: "holoStyle", id: "ouro",                 label: "Holográfico: Ouro Líquido 👑",   icon: "✨" },
      { type: "nameColor", id: "ourodivino",           label: "Cor Animada: Ouro Divino",       icon: "👑" },
      { type: "trickFx",   id: "nuggets",              label: "Efeito de Vaza: Chuva de Nuggets", icon: "🍗" },
      { type: "title",     id: "Lenda do Nugger Pass", label: "Título: «Lenda do Nugger Pass»", icon: "🏆" },
    ] },
  ];

  // Mapa rápido "type:id" -> número do patamar que desbloqueia esta recompensa
  const REWARD_TIER = new Map();
  for (const t of TIERS) {
    for (const r of t.rewards) REWARD_TIER.set(r.type + ":" + r.id, t.tier);
  }

  const MAX_XP = TIERS[TIERS.length - 1].xp;

  // --- Missões Diárias (3/dia) e Missão Semanal (1/semana) ---
  const DAILY_SLOTS = [
    [
      { id: "d_play2",    icon: "🃏", title: "Aquecimento na Mesa",  desc: "Completa 2 partidas (qualquer modo)",        target: 2,  xp: 15, ev: "match" },
      { id: "d_win1",     icon: "🏆", title: "Vitória do Dia",       desc: "Ganha 1 partida",                            target: 1,  xp: 20, ev: "win" },
      { id: "d_classic1", icon: "🤝", title: "Espírito de Equipa",   desc: "Completa 1 partida de Sueca Clássica (2v2)", target: 1,  xp: 20, ev: "classic4" },
      { id: "d_online1",  icon: "🌐", title: "Noite com Amigos",     desc: "Completa 1 partida Online",                  target: 1,  xp: 25, ev: "online" },
    ],
    [
      { id: "d_bid2",     icon: "🔨", title: "Dono do Leilão",       desc: "Cumpre 2 apostas tuas",                      target: 2,  xp: 20, ev: "bid_made" },
      { id: "d_bid60",    icon: "🔥", title: "Aposta de Coragem",    desc: "Cumpre uma aposta de 60+ pontos",            target: 1,  xp: 25, ev: "bid_60" },
      { id: "d_def2",     icon: "🛡️", title: "Muralha do Dia",       desc: "Trava 2 apostas na defesa",                  target: 2,  xp: 20, ev: "def_win" },
      { id: "d_tricks12", icon: "⚡", title: "Caçador de Vazas",     desc: "Ganha 12 vazas",                             target: 12, xp: 15, ev: "trick_win" },
    ],
    [
      { id: "d_cut1",     icon: "✂️", title: "Corte Cirúrgico",      desc: "Corta um Ás ou 7 com trunfo",                target: 1,  xp: 20, ev: "cut_high" },
      { id: "d_pts10",    icon: "⭐", title: "Pontuação Sólida",     desc: "Soma 10 pontos de partida",                  target: 10, xp: 20, ev: "match_pts" },
      { id: "d_fast1",    icon: "🚀", title: "Ritmo Turbo",          desc: "Completa 1 partida em Modo Rápido",          target: 1,  xp: 15, ev: "fast" },
      { id: "d_rounds5",  icon: "🔄", title: "Maratona Rápida",      desc: "Completa 5 rondas",                          target: 5,  xp: 15, ev: "round" },
    ],
  ];

  const WEEKLY_POOL = [
    { id: "w_win5",  icon: "👑", title: "Rei da Semana",        desc: "Ganha 5 partidas esta semana",                  target: 5,  xp: 60, ev: "win" },
    { id: "w_pts40", icon: "💎", title: "Fábrica de Pontos",    desc: "Soma 40 pontos de partida esta semana",         target: 40, xp: 60, ev: "match_pts" },
    { id: "w_bid8",  icon: "🎯", title: "Mestre do Leilão",     desc: "Cumpre 8 apostas esta semana",                  target: 8,  xp: 55, ev: "bid_made" },
    { id: "w_cut5",  icon: "⚡", title: "Terror das Manilhas",  desc: "Corta 5 Ases ou 7s com trunfo esta semana",     target: 5,  xp: 55, ev: "cut_high" },
  ];

  let activeTab = "tiers"; // "tiers" | "quests"

  function hashKey(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function dayKeyOf(date) {
    const d = date || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function weekKeyOf(date) {
    const d = date ? new Date(date.getTime()) : new Date();
    d.setHours(0, 0, 0, 0);
    // Quinta-feira da semana ISO determina o ano e número da semana
    const dayNum = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - dayNum + 3);
    const firstThu = new Date(d.getFullYear(), 0, 4);
    const firstDayNum = (firstThu.getDay() + 6) % 7;
    firstThu.setDate(firstThu.getDate() - firstDayNum + 3);
    const week = 1 + Math.round((d - firstThu) / (7 * 86400000));
    return d.getFullYear() + "-W" + String(week).padStart(2, "0");
  }

  function activeQuestsFor(date) {
    const dk = dayKeyOf(date);
    const wk = weekKeyOf(date);
    const daily = DAILY_SLOTS.map((slot, idx) => {
      const pick = slot[hashKey(dk + ":slot" + idx) % slot.length];
      return Object.assign({ scope: "day", periodKey: dk }, pick);
    });
    const weekly = Object.assign(
      { scope: "week", periodKey: wk },
      WEEKLY_POOL[hashKey(wk + ":week") % WEEKLY_POOL.length]
    );
    return { dayKey: dk, weekKey: wk, daily, weekly, all: daily.concat([weekly]) };
  }

  function questXpOf(acc) {
    if (!acc) return 0;
    let sum = Number(acc.questXpBase) || 0;
    if (acc.questClaims && typeof acc.questClaims === "object") {
      for (const v of Object.values(acc.questClaims)) {
        const n = Number(v);
        if (Number.isFinite(n) && n > 0 && n <= 200) sum += n;
      }
    }
    return sum;
  }

  function questStatusList(acc, date) {
    const active = activeQuestsFor(date);
    const qState = (acc && acc.quests && typeof acc.quests === "object") ? acc.quests : {};
    const claims = (acc && acc.questClaims && typeof acc.questClaims === "object") ? acc.questClaims : {};
    const mapOne = (q) => {
      const bucket = q.scope === "day"
        ? (qState.dayKey === active.dayKey && qState.day ? qState.day : {})
        : (qState.weekKey === active.weekKey && qState.week ? qState.week : {});
      const progress = Math.min(q.target, Math.max(0, Number(bucket[q.id]) || 0));
      const claimKey = q.periodKey + ":" + q.id;
      const claimed = !!claims[claimKey];
      const ready = !!acc && !claimed && progress >= q.target;
      return Object.assign({}, q, { progress, claimKey, claimed, ready });
    };
    return {
      dayKey: active.dayKey,
      weekKey: active.weekKey,
      daily: active.daily.map(mapOne),
      weekly: mapOne(active.weekly),
    };
  }

  function unclaimedQuestCount(acc, date) {
    const a = acc || currentAcc();
    if (!a) return 0;
    const st = questStatusList(a, date);
    return st.daily.filter((q) => q.ready).length + (st.weekly.ready ? 1 : 0);
  }

  /** Regista progresso nas missões ativas; devolve a lista das que acabaram de ser concluídas! */
  function recordQuestEvents(events, date) {
    const K = global.SuecaConta;
    const a = currentAcc();
    if (!K || !a || !K.updateQuests || !events) return [];
    const active = activeQuestsFor(date);
    const newlyDone = [];
    K.updateQuests((acc) => {
      acc.quests = acc.quests && typeof acc.quests === "object" ? acc.quests : {};
      if (acc.quests.dayKey !== active.dayKey) {
        acc.quests.dayKey = active.dayKey;
        acc.quests.day = {};
      }
      if (acc.quests.weekKey !== active.weekKey) {
        acc.quests.weekKey = active.weekKey;
        acc.quests.week = {};
      }
      acc.quests.day = acc.quests.day || {};
      acc.quests.week = acc.quests.week || {};
      const claims = acc.questClaims || {};
      for (const q of active.all) {
        const delta = Number(events[q.ev]) || 0;
        if (delta <= 0) continue;
        const bucket = q.scope === "day" ? acc.quests.day : acc.quests.week;
        const prev = Math.min(q.target, Math.max(0, Number(bucket[q.id]) || 0));
        const next = Math.min(q.target, prev + delta);
        if (next !== prev) {
          bucket[q.id] = next;
          if (prev < q.target && next >= q.target && !claims[q.periodKey + ":" + q.id]) {
            newlyDone.push(q);
          }
        }
      }
    });
    if (newlyDone.length) renderButton();
    return newlyDone;
  }

  function claimQuests(claimKeys, date) {
    const K = global.SuecaConta;
    const a = currentAcc();
    if (!K || !a || !K.updateQuests) return { count: 0, xp: 0 };
    const st = questStatusList(a, date);
    const readyList = st.daily.concat([st.weekly]).filter((q) => q.ready && (!claimKeys || claimKeys.includes(q.claimKey)));
    if (!readyList.length) return { count: 0, xp: 0 };
    let gainedXp = 0;
    K.updateQuests((acc) => {
      acc.questClaims = acc.questClaims && typeof acc.questClaims === "object" ? acc.questClaims : {};
      for (const q of readyList) {
        if (!acc.questClaims[q.claimKey]) {
          acc.questClaims[q.claimKey] = q.xp;
          gainedXp += q.xp;
        }
      }
      // Manter no máximo 160 registos antigos em questClaims (converte excesso para questXpBase)
      const entries = Object.entries(acc.questClaims);
      if (entries.length > 160) {
        entries.sort((x, y) => x[0].localeCompare(y[0]));
        const excess = entries.slice(0, entries.length - 120);
        acc.questXpBase = (Number(acc.questXpBase) || 0) + excess.reduce((s, [, v]) => s + (Number(v) || 0), 0);
        acc.questClaims = Object.fromEntries(entries.slice(entries.length - 120));
      }
    });
    if (gainedXp > 0 && global.SuecaAudio && global.SuecaAudio.sfx) {
      global.SuecaAudio.sfx.bid(Math.min(8, 3 + readyList.length));
    }
    renderButton();
    render();
    return { count: readyList.length, xp: gainedXp };
  }

  /** XP All-Time do Nugger Pass: 1 pt Treino = 1 XP, 1 pt Online = 1,5 XP + XP das Missões. */
  function calcXp(matches, questXp) {
    let total = Math.max(0, Number(questXp) || 0);
    for (const m of Array.isArray(matches) ? matches : []) {
      const pts = Math.max(0, Number(m && m.score) || 0);
      total += m && m.online ? Math.round(pts * 1.5) : pts;
    }
    return total;
  }

  function currentAcc() {
    return global.SuecaConta && global.SuecaConta.current ? global.SuecaConta.current() : null;
  }

  function claimedSet(acc) {
    const a = acc || currentAcc();
    const list = a && Array.isArray(a.passClaimed) ? a.passClaimed : [];
    return new Set(list.filter((n) => Number.isInteger(n) && n >= 1 && n <= TIERS.length));
  }

  function currentXp(acc) {
    const a = acc || currentAcc();
    return a ? calcXp(a.matches, questXpOf(a)) : 0;
  }

  function currentTierNum(xp) {
    let n = 0;
    for (const t of TIERS) if (xp >= t.xp) n = t.tier;
    return n;
  }

  /** Verifica se uma recompensa exclusiva do Passe foi resgatada (retorna true se não for do Passe). */
  function isUnlocked(type, id, acc) {
    const reqTier = REWARD_TIER.get(type + ":" + id);
    if (!reqTier) return true;
    const a = acc || currentAcc();
    if (!a) return false;
    return claimedSet(a).has(reqTier);
  }

  function unlockedFrames(acc) {
    const a = acc || currentAcc();
    if (!a) return [];
    const set = claimedSet(a);
    return Object.values(FRAMES).filter((f) => set.has(REWARD_TIER.get("frame:" + f.id)));
  }

  function unlockedTitles(acc) {
    const a = acc || currentAcc();
    if (!a) return [];
    const set = claimedSet(a);
    const out = [];
    for (const t of TIERS) {
      if (!set.has(t.tier)) continue;
      for (const r of t.rewards) if (r.type === "title") out.push(r.id);
    }
    return out;
  }

  function unlockedFalas(acc) {
    const a = acc || currentAcc();
    if (!a) return [];
    const set = claimedSet(a);
    const out = [];
    for (const t of TIERS) {
      if (!set.has(t.tier)) continue;
      for (const r of t.rewards) if (r.type === "fala") out.push(r.id);
    }
    return out;
  }

  function allPassFalas() {
    const out = [];
    for (const t of TIERS) {
      for (const r of t.rewards) if (r.type === "fala") out.push(r.id);
    }
    return out;
  }

  function allPassTitles() {
    const out = [];
    for (const t of TIERS) {
      for (const r of t.rewards) if (r.type === "title") out.push(r.id);
    }
    return out;
  }

  function unclaimedTierCount(acc) {
    const a = acc || currentAcc();
    if (!a) return 0;
    const xp = currentXp(a);
    const claimed = claimedSet(a);
    return TIERS.filter((t) => xp >= t.xp && !claimed.has(t.tier)).length;
  }

  function unclaimedCount(acc) {
    const a = acc || currentAcc();
    if (!a) return 0;
    return unclaimedTierCount(a) + unclaimedQuestCount(a);
  }

  function claimTiers(tierNums) {
    const K = global.SuecaConta;
    const a = currentAcc();
    if (!K || !a || !K.claimPassTiers) return 0;
    const xp = currentXp(a);
    const claimed = claimedSet(a);
    const valid = tierNums.filter((n) => {
      const t = TIERS[n - 1];
      return t && xp >= t.xp && !claimed.has(n);
    });
    if (!valid.length) return 0;
    K.claimPassTiers(valid);
    if (global.SuecaAudio && global.SuecaAudio.sfx) {
      if (valid.includes(30)) global.SuecaAudio.sfx.verdict(true, true, false);
      else global.SuecaAudio.sfx.bid(Math.min(8, 3 + valid.length));
    }
    renderButton();
    render();
    return valid.length;
  }

  function equipReward(type, id) {
    const L = global.SuecaLook;
    const K = global.SuecaConta;
    const U = global.SuecaUI;
    if (!isUnlocked(type, id)) return;
    if (type === "nameColor" && L) {
      L.setPref("nameColor", id);
      if (K && K.setNameColor) K.setNameColor(id);
      if (U && U.refreshActiveView) U.refreshActiveView();
      if (U) U.showToast(T("Cor equipada!"));
    } else if (type === "tableColor" || type === "tablePattern" || type === "backColor" || type === "backPattern" || type === "paper" || type === "track" || type === "holoStyle" || type === "trickFx" || type === "cutSound") {
      if (L) L.setPref(type, id);
      if (type === "track" && global.SuecaAudio) global.SuecaAudio.syncVolumes();
      if (type === "cutSound" && global.SuecaAudio && global.SuecaAudio.sfx) global.SuecaAudio.sfx.cutMeme(id);
      if (type === "holoStyle" && U && U.redrawCards) U.redrawCards();
      if (type === "trickFx" && U && U.shareProfile) U.shareProfile();
      if (U) U.showToast(T("Recompensa equipada!"));
    } else if (type === "frame" && K && K.setFrame) {
      K.setFrame(id);
      if (U) U.showToast(T("Moldura equipada!"));
    } else if (type === "title" && K && K.setTitle) {
      K.setTitle(id);
      if (U) U.showToast(T("Título equipado!"));
    } else if (type === "fala") {
      if (U) U.showToast(T("Fala desbloqueada! Vai a Falas para a pôr no teu deck."));
    }
    render();
  }

  function isEquipped(type, id) {
    const L = global.SuecaLook;
    const K = global.SuecaConta;
    if (type === "frame") return !!(K && K.currentFrame && K.currentFrame() === id);
    if (type === "title") return !!(K && K.currentTitle && K.currentTitle() === id);
    if (L && L.prefs && type in L.prefs) return L.prefs[type] === id;
    return false;
  }

  function renderButton() {
    const btn = $("btn-home-passe");
    if (!btn) return;
    const n = unclaimedCount();
    btn.innerHTML = "🎟️ Nugger Pass" + (n > 0 ? ' <span class="pass-btn-badge">' + n + "</span>" : "");
    btn.classList.toggle("has-unclaimed", n > 0);
  }

  function render() {
    const body = $("passe-body");
    if (!body) return;
    const U = global.SuecaUI;
    const esc = U ? U.escapeHtml : (s) => String(s);
    const acc = currentAcc();
    const xp = currentXp(acc);
    const tierNow = currentTierNum(xp);
    const claimed = claimedSet(acc);
    const unclaimed = acc ? TIERS.filter((t) => xp >= t.xp && !claimed.has(t.tier)) : [];
    const qSt = questStatusList(acc);
    const readyQuests = qSt.daily.concat([qSt.weekly]).filter((q) => q.ready);
    const nextTier = TIERS.find((t) => xp < t.xp) || null;
    const pct = Math.min(100, Math.round((100 * xp) / MAX_XP));

    const headerHtml =
      '<div class="pass-hero">' +
        '<div class="pass-hero-top">' +
          '<div><strong class="pass-lvl">' + T("Patamar") + " " + tierNow + "/30</strong>" +
          '<small class="pass-xp-note">' + xp + " / " + MAX_XP + " XP · " +
            (nextTier ? T("Faltam ") + (nextTier.xp - xp) + T(" XP para o Patamar ") + nextTier.tier : "👑 " + T("Nugger Pass Completo!")) +
          "</small></div>" +
          (activeTab === "tiers" && unclaimed.length > 0
            ? '<button type="button" class="btn-primary btn-sm" id="btn-pass-claim-all">🎁 ' + T("Resgatar Tudo") + " (" + unclaimed.length + ")</button>"
            : activeTab === "quests" && readyQuests.length > 0
            ? '<button type="button" class="btn-primary btn-sm" id="btn-quests-claim-all">⚡ ' + T("Resgatar XP") + " (+" + readyQuests.reduce((s, q) => s + q.xp, 0) + ")</button>"
            : "") +
        "</div>" +
        '<div class="win-bar pass-bar"><i style="width:' + pct + '%"></i></div>' +
        '<small class="pass-formula">⚡ ' + T("1 pt no Treino = 1 XP · 1 pt Online = 1,5 XP + Missões Diárias & Semanal") + "</small>" +
      "</div>" +
      '<div class="puzzles-tabs pass-subtabs">' +
        '<button type="button" class="chip-btn' + (activeTab === "tiers" ? " active" : "") + '" data-pass-tab="tiers">🎁 ' + T("Patamares (30)") +
          (unclaimed.length > 0 ? ' <span class="pass-btn-badge">' + unclaimed.length + "</span>" : "") +
        "</button>" +
        '<button type="button" class="chip-btn' + (activeTab === "quests" ? " active" : "") + '" data-pass-tab="quests">📋 ' + T("Missões (+XP)") +
          (readyQuests.length > 0 ? ' <span class="pass-btn-badge">' + readyQuests.length + "</span>" : "") +
        "</button>" +
      "</div>" +
      (!acc
        ? '<p class="cloud-info-box">🎟️ ' + T("Entra na tua Conta para guardar XP, completar missões e resgatar todas as 30 recompensas do Nugger Pass!") + "</p>"
        : "");

    if (activeTab === "quests") {
      const renderQuest = (q) => {
        const qPct = Math.min(100, Math.round((100 * q.progress) / q.target));
        const stCls = q.claimed ? "claimed" : q.ready ? "ready" : "";
        return (
          '<li class="quest-card ' + stCls + (q.scope === "week" ? " weekly" : "") + '">' +
            '<div class="quest-icon">' + q.icon + "</div>" +
            '<div class="quest-body">' +
              '<div class="quest-top"><strong>' + esc(T(q.title)) + '</strong><span class="quest-xp-pill">+' + q.xp + " XP</span></div>" +
              '<small class="quest-desc">' + esc(T(q.desc)) + "</small>" +
              '<div class="quest-prog-row">' +
                '<div class="win-bar quest-bar"><i style="width:' + qPct + '%"></i></div>' +
                '<span class="quest-prog-num">' + q.progress + "/" + q.target + "</span>" +
              "</div>" +
            "</div>" +
            '<div class="quest-action">' +
              (q.ready
                ? '<button type="button" class="btn-primary btn-sm" data-claim-quest="' + esc(q.claimKey) + '">🎁 ' + T("Resgatar") + "</button>"
                : q.claimed
                ? '<span class="pass-status-tag ok">✓ ' + T("Feito") + "</span>"
                : '<span class="pass-status-tag">' + qPct + "%</span>") +
            "</div>" +
          "</li>"
        );
      };
      body.innerHTML =
        headerHtml +
        '<div class="quest-section-head"><strong>☀️ ' + T("Missões Diárias") + '</strong><small>' + T("Renovam todos os dias à meia-noite") + "</small></div>" +
        '<ul class="quest-list">' + qSt.daily.map(renderQuest).join("") + "</ul>" +
        '<div class="quest-section-head"><strong>🌟 ' + T("Missão Semanal") + '</strong><small>' + T("Renova todas as segundas-feiras") + "</small></div>" +
        '<ul class="quest-list">' + renderQuest(qSt.weekly) + "</ul>";
      return;
    }

    const listHtml = TIERS.map((t) => {
      const reached = !!acc && xp >= t.xp;
      const isClaimed = !!acc && claimed.has(t.tier);
      const ready = reached && !isClaimed;
      const stateCls = isClaimed ? "claimed" : ready ? "ready" : "locked";
      const milestoneCls = t.tier % 5 === 0 ? " milestone" : "";

      const rewardsHtml = t.rewards.map((r) => {
        const eq = isClaimed && isEquipped(r.type, r.id);
        const canEquip = isClaimed && r.type !== "fala";
        const previewDot = r.type === "nameColor"
          ? ' <span class="pname nc-' + r.id + ' pname-grad pass-mini-demo">Aa</span>'
          : "";
        return (
          '<div class="pass-reward-item">' +
            '<span class="pass-reward-text">' + r.icon + " " + esc(T(r.label)) + previewDot + "</span>" +
            (canEquip
              ? '<button type="button" class="' + (eq ? "btn-ghost" : "btn-secondary") + ' btn-sm pass-equip-btn" data-equip-type="' + r.type + '" data-equip-id="' + esc(r.id) + '"' + (eq ? " disabled" : "") + ">" +
                  (eq ? T("Equipado ✓") : T("Equipar")) +
                "</button>"
              : "") +
          "</div>"
        );
      }).join("");

      const actionHtml = ready
        ? '<button type="button" class="btn-primary btn-sm pass-claim-btn" data-claim-tier="' + t.tier + '">🎁 ' + T("Resgatar") + "</button>"
        : isClaimed
        ? '<span class="pass-status-tag ok">✓ ' + T("Resgatado") + "</span>"
        : '<span class="pass-status-tag">🔒 ' + t.xp + " XP</span>";

      return (
        '<li class="pass-tier-row ' + stateCls + milestoneCls + '">' +
          '<div class="pass-tier-num"><b>' + t.tier + "</b><small>" + t.xp + " XP</small></div>" +
          '<div class="pass-tier-rewards">' + rewardsHtml + "</div>" +
          '<div class="pass-tier-action">' + actionHtml + "</div>" +
        "</li>"
      );
    }).join("");

    body.innerHTML = headerHtml + '<ol class="pass-list">' + listHtml + "</ol>";
  }

  function open() {
    const modal = $("modal-passe");
    if (!modal) return;
    render();
    modal.classList.remove("hidden");
  }

  function close() {
    const modal = $("modal-passe");
    if (modal) modal.classList.add("hidden");
  }

  document.addEventListener("DOMContentLoaded", () => {
    renderButton();
    const btn = $("btn-home-passe");
    if (btn) btn.addEventListener("click", open);
    const closeBtn = $("btn-close-passe");
    if (closeBtn) closeBtn.addEventListener("click", close);
    const modal = $("modal-passe");
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) close();
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") close();
    });
    const body = $("passe-body");
    if (body) {
      body.addEventListener("click", (e) => {
        const tabBtn = e.target.closest("[data-pass-tab]");
        const claimBtn = e.target.closest("[data-claim-tier]");
        const claimQuestBtn = e.target.closest("[data-claim-quest]");
        const eqBtn = e.target.closest("[data-equip-type]");
        if (tabBtn) {
          activeTab = tabBtn.dataset.passTab === "quests" ? "quests" : "tiers";
          render();
        } else if (e.target.id === "btn-pass-claim-all") {
          const xp = currentXp();
          const claimed = claimedSet();
          const all = TIERS.filter((t) => xp >= t.xp && !claimed.has(t.tier)).map((t) => t.tier);
          const n = claimTiers(all);
          if (n > 0 && global.SuecaUI) global.SuecaUI.showToast("🎁 " + n + " " + T("patamares resgatados no Nugger Pass!"));
        } else if (e.target.id === "btn-quests-claim-all") {
          const res = claimQuests(null);
          if (res.count > 0 && global.SuecaUI) global.SuecaUI.showToast("⚡ +" + res.xp + " XP " + T("resgatados das missões!"));
        } else if (claimQuestBtn) {
          const res = claimQuests([claimQuestBtn.dataset.claimQuest]);
          if (res.count > 0 && global.SuecaUI) global.SuecaUI.showToast("⚡ +" + res.xp + " XP " + T("no Nugger Pass!"));
        } else if (claimBtn) {
          const n = Number(claimBtn.dataset.claimTier);
          if (claimTiers([n]) && global.SuecaUI) {
            global.SuecaUI.showToast("🎁 " + T("Patamar ") + n + T(" resgatado!"));
          }
        } else if (eqBtn) {
          equipReward(eqBtn.dataset.equipType, eqBtn.dataset.equipId);
        }
      });
    }
  });

  global.SuecaPasse = {
    TIERS,
    FRAMES,
    MAX_XP,
    DAILY_SLOTS,
    WEEKLY_POOL,
    dayKeyOf,
    weekKeyOf,
    activeQuestsFor,
    questStatusList,
    questXpOf,
    unclaimedQuestCount,
    recordQuestEvents,
    claimQuests,
    calcXp,
    currentXp,
    currentTierNum,
    isUnlocked,
    unlockedFrames,
    unlockedTitles,
    unlockedFalas,
    allPassFalas,
    allPassTitles,
    unclaimedCount,
    claimTiers,
    renderButton,
    render,
    open,
    close,
  };
})(window);
