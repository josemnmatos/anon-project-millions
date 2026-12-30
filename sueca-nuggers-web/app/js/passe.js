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

  /** XP All-Time do Nugger Pass: 1 pt Treino = 1 XP, 1 pt Online = 1,5 XP. */
  function calcXp(matches) {
    let total = 0;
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
    return a ? calcXp(a.matches) : 0;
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

  function unclaimedCount(acc) {
    const a = acc || currentAcc();
    if (!a) return 0;
    const xp = calcXp(a.matches);
    const claimed = claimedSet(a);
    return TIERS.filter((t) => xp >= t.xp && !claimed.has(t.tier)).length;
  }

  function claimTiers(tierNums) {
    const K = global.SuecaConta;
    const a = currentAcc();
    if (!K || !a || !K.claimPassTiers) return 0;
    const xp = calcXp(a.matches);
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
    const nextTier = TIERS.find((t) => xp < t.xp) || null;
    const pct = Math.min(100, Math.round((100 * xp) / MAX_XP));

    const headerHtml =
      '<div class="pass-hero">' +
        '<div class="pass-hero-top">' +
          '<div><strong class="pass-lvl">' + T("Patamar") + " " + tierNow + "/30</strong>" +
          '<small class="pass-xp-note">' + xp + " / " + MAX_XP + " XP · " +
            (nextTier ? T("Faltam ") + (nextTier.xp - xp) + T(" XP para o Patamar ") + nextTier.tier : "👑 " + T("Nugger Pass Completo!")) +
          "</small></div>" +
          (unclaimed.length > 0
            ? '<button type="button" class="btn-primary btn-sm" id="btn-pass-claim-all">🎁 ' + T("Resgatar Tudo") + " (" + unclaimed.length + ")</button>"
            : "") +
        "</div>" +
        '<div class="win-bar pass-bar"><i style="width:' + pct + '%"></i></div>' +
        '<small class="pass-formula">⚡ ' + T("1 pt no Treino = 1 XP · 1 pt Online = 1,5 XP (All-Time)") + "</small>" +
      "</div>" +
      (!acc
        ? '<p class="cloud-info-box">🎟️ ' + T("Entra na tua Conta para guardar XP e resgatar todas as 30 recompensas do Nugger Pass!") + "</p>"
        : "");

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
        const claimBtn = e.target.closest("[data-claim-tier]");
        const eqBtn = e.target.closest("[data-equip-type]");
        if (e.target.id === "btn-pass-claim-all") {
          const xp = currentXp();
          const claimed = claimedSet();
          const all = TIERS.filter((t) => xp >= t.xp && !claimed.has(t.tier)).map((t) => t.tier);
          const n = claimTiers(all);
          if (n > 0 && global.SuecaUI) global.SuecaUI.showToast("🎁 " + n + " " + T("patamares resgatados no Nugger Pass!"));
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
