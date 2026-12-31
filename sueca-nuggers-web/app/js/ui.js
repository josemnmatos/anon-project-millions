/* Sueca Nuggers — Controlador de Interface (Mobile-first & Desktop) */
(function (global) {
  "use strict";

  const I = global.SuecaI18n;
  const T = I.T;

  const E = global.SuecaEngine;
  const B = global.SuecaBots;
  const N = global.SuecaNet;
  const L = global.SuecaLook;
  const A = global.SuecaAudio;

  const $ = (id) => document.getElementById(id);

  const UI = {
    session: null,
    state: null,
    draftBid: 45,
    selectedDiscards: new Set(),
    lastBannerKey: null,
    lastResolutionKey: null,
    activeEmotes: {}, // seat -> { text, timer }
    actionLocked: false,
    packTimers: [],
    sfxMuted: false,
    muted: {}, // seat -> nome de quem silenciei nesta sala (só para mim)
    shownTrickCards: new Set(), // cartas da vaza já animadas (para não repetir a animação)
    autoSingle: false, // QoL: jogar automaticamente quando só há 1 carta legal
    evalBarOn: true,   // Barra de avaliação ao vivo (estilo Chess.com) no Modo Treino
    autoPlayTimer: null,
    autoPlayKey: "",
    practiceMode: "3p",
    onlineMode: "3p",
    kbActive: false,
    kbCardIdx: 0,
    kbTrumpIdx: 0,
    stepAuctionBid: null,
    callSuit: "C",
    callCardSuit: "C",
    callCardRank: "A",
    lastRevealKey: null,
  };

  const RANK_NAME = { A: T("Ás"), K: T("Rei"), J: T("Valete"), Q: T("Dama") };
  const LAST_ROOM_KEY = "sueca_nuggers_last_room"; // sessionStorage: só este separador

  try {
    UI.sfxMuted = localStorage.getItem("sueca_nuggers_muted") === "1";
    UI.autoSingle = localStorage.getItem("sueca_nuggers_auto_single") === "1";
    const evPref = localStorage.getItem("sueca_nuggers_eval_bar");
    UI.evalBarOn = evPref === null ? true : evPref === "1";
  } catch (_) {}

  A.setMuted(UI.sfxMuted);

  const SFX = A.sfx;

  function clearPackTimers() {
    for (const t of UI.packTimers) clearTimeout(t);
    UI.packTimers = [];
  }

  function setMuted(muted) {
    UI.sfxMuted = muted;
    A.setMuted(muted);
    try { localStorage.setItem("sueca_nuggers_muted", muted ? "1" : "0"); } catch (_) {}
  }

  // Sons da mesa: comparar o estado anterior com o novo
  function playTableSounds(prev, state) {
    const samePhase = prev && prev.phase === state.phase;
    if (state.isClassic4) {
      if (state.phase === "PLAY" && !samePhase && state.trickNumber === 1 && (!state.currentTrick || state.currentTrick.length === 0)) {
        SFX.deal();
        return;
      }
    } else if (state.phase === "AUCTION" && !samePhase && state.auctionHistory.length === 0) {
      SFX.deal();
      return;
    }
    if (!prev || prev.phase === "LOBBY") return;

    const me = state.viewerSeat;
    const nSeats = state.isItaliana5 ? 5 : state.isClassic4 ? 4 : 3;
    const count = (s) => (s.trickNumber || 0) * nSeats + (s.currentTrick ? s.currentTrick.length : 0);
    if (!state.isClassic4 && state.auctionHistory && prev.auctionHistory && state.auctionHistory.length > prev.auctionHistory.length) {
      const last = state.auctionHistory[state.auctionHistory.length - 1];
      if (last.bid === null) SFX.pass();
      else SFX.bid(state.isItaliana5 ? E.premioItaliana(last.bid) * 2 : E.premio(last.bid));
    }
    if (!state.isClassic4 && state.trump && !prev.trump) {
      SFX.trump();
      if (state.raisedFrom) setTimeout(() => SFX.bid(state.premio), 380);
    }
    if (state.isItaliana5 && state.partnerRevealed && !prev.partnerRevealed && !state.isSolo) {
      SFX.verdict(true, true, false);
    }
    if (prev.phase === "EXCHANGE" && state.phase === "PLAY" && state.exchangeCount > 0) SFX.card();
    if (state.currentTrick.length > 0 && count(state) > count(prev)) SFX.card();
    if (state.phase === "TRICK_END" && !samePhase && state.lastTrick) {
      const lt = state.lastTrick;
      const w = lt.winner;
      const mySide = state.isItaliana5
        ? (w === me || (me === state.apostador && state.revealedPartner === w) || (state.iAmSecretPartner && w === state.apostador))
        : state.isClassic4
        ? (E.teamOf4 && E.teamOf4(w) === E.teamOf4(me))
        : (w === me || (me !== state.apostador && w !== state.apostador));
      // Som especial ao cortar Ás (A) ou Bisca (7) com trunfo!
      const cards = lt.cards || [];
      const leadSuit = cards[0] ? cards[0].card[1] : null;
      const winPlay = cards.find((p) => p.seat === w);
      const isTrumpCut = !!(state.trump && leadSuit && leadSuit !== state.trump && winPlay && winPlay.card[1] === state.trump);
      const cutHigh = isTrumpCut && cards.some((p) => p.seat !== w && (p.card[0] === "A" || p.card[0] === "7"));
      const cutPack = (L && L.prefs && L.prefs.cutSound) || "nenhum";
      if (cutHigh && cutPack !== "nenhum" && SFX.cutMeme) {
        setTimeout(() => SFX.cutMeme(cutPack), 120);
      } else {
        setTimeout(mySide ? SFX.trickWon : SFX.trickLost, 160);
      }
    }
    if (state.currentTurn === me && (prev.currentTurn !== me || !samePhase)) SFX.myTurn();
  }

  function sendGuardedAction(action) {
    if (UI.actionLocked) return;
    UI.actionLocked = true;
    UI.session.sendAction(action);
    setTimeout(() => { UI.actionLocked = false; }, 650);
  }

  // --- Relógio da vez ---

  const secondsLeft = () => Math.max(0, Math.ceil((UI.turnEndsAt - Date.now()) / 1000));

  /** Segundos que faltam, junto de quem está a jogar ("" se a mesa não tiver limite). */
  function clockHtml(state) {
    if (typeof state.turnLeft !== "number") return "";
    const s = secondsLeft();
    return '<b class="turn-clock' + (s <= 5 ? " low" : "") + T('" title="Tempo para jogar">') + s + "</b>";
  }

  function tickClock() {
    const state = UI.state;
    if (!state || typeof state.turnLeft !== "number") return;
    const s = secondsLeft();
    if (s === UI.clockShown) return;
    UI.clockShown = s;
    document.querySelectorAll(".turn-clock").forEach((el) => {
      el.textContent = s;
      el.classList.toggle("low", s <= 5);
    });
    if (s > 0 && s <= 5 && state.currentTurn === state.viewerSeat) SFX.tick(5 - s);
  }

  // --- Utilitários de UI ---

  function showToast(msg, isError, extraClass) {
    const container = $("toast-container");
    const el = document.createElement("div");
    el.className = "toast" + (isError ? " error" : "") + (extraClass ? " " + extraClass : "");
    el.textContent = T(msg);
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s";
      setTimeout(() => el.remove(), 260);
    }, extraClass ? 5500 : 3200);
  }

  function showScreen(name) {
    for (const id of ["screen-home", "screen-lobby", "screen-table"]) {
      $(id).classList.toggle("active", id === "screen-" + name);
    }
    syncPublicList();
  }

  // --- Mesas públicas: só há ligação enquanto a página "Entrar" está à vista ---

  function syncPublicList() {
    const busy = UI.session && UI.session.mode !== "IDLE";
    const want = !busy && $("screen-home").classList.contains("active") && $("tab-join").classList.contains("active");
    if (want && !UI.stopPublic) {
      renderPublicRooms([], false);
      UI.stopPublic = N.watchPublic(renderPublicRooms);
    } else if (!want && UI.stopPublic) {
      UI.stopPublic();
      UI.stopPublic = null;
    }
  }

  function renderPublicRooms(rooms, connected) {
    const html = rooms.length
      ? '<ul class="hist-list">' + rooms.map((r) =>
          '<li><b class="room-count">' + r.n + "/" + (r.maxN || 3) + '</b><span class="hist-main"><strong>' + T("Mesa de ") + escapeHtml(r.name) + "</strong><small>" +
            (r.italiana5 ? T("Sueca Italiana 5J") + " · " : r.classic4 ? T("Sueca Clássica 2v2") + " · " : "") +
            (r.fast ? T("Modo rápido") : T("Partida normal")) + "</small></span>" +
            '<button type="button" class="btn-primary btn-sm" data-room="' + r.code + '">' + T("Entrar") + "</button></li>").join("") + "</ul>"
      : '<p class="conta-note">' + (connected ? T("Não há mesas públicas abertas agora. Cria tu uma!") : T("À procura de mesas...")) + "</p>";
    const box = $("public-rooms");
    if (box.dataset.html === html) return;
    box.dataset.html = html;
    box.innerHTML = html;
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /** Cor do nome, badge DEV, título de maestria, moldura e efeito de vaza de uma cadeira. */
  function seatStyle(state, seat) {
    if (!state || !state.seats || !state.seats[seat] || state.seats[seat].isBot) {
      return { nameColor: "branco", dev: false, title: "", frame: "", trickFx: "nenhum" };
    }
    if (seat === state.viewerSeat && !state.isSpectator) {
      return {
        nameColor: (L && L.prefs && L.prefs.nameColor) || "branco",
        dev: !!(global.SuecaConta && global.SuecaConta.isDev && global.SuecaConta.isDev()),
        title: (global.SuecaConta && global.SuecaConta.currentTitle && global.SuecaConta.currentTitle()) || "",
        frame: (global.SuecaConta && global.SuecaConta.currentFrame && global.SuecaConta.currentFrame()) || "",
        trickFx: (L && L.prefs && L.prefs.trickFx) || "nenhum",
      };
    }
    const p = UI.session && UI.session.profiles && UI.session.profiles[seat];
    return {
      nameColor: (p && L && L.validNameColor(p.nameColor)) ? p.nameColor : "branco",
      dev: !!(p && p.dev),
      title: (p && p.title) ? p.title : "",
      frame: (p && p.frame) ? p.frame : "",
      trickFx: (p && p.trickFx) ? p.trickFx : "nenhum",
    };
  }

  function titleTagHtml(title, extraCls) {
    if (!title) return "";
    return '<span class="player-title' + (extraCls ? " " + extraCls : "") + '">«' + escapeHtml(T(title)) + "»</span>";
  }

  /** Devolve HTML seguro do nome com cor estilo Brawl Stars, gradiente do Passe ou (se DEV) tag dourada + metalizado. */
  function renderStyledName(text, opts) {
    opts = opts || {};
    const color = (L && L.validNameColor(opts.nameColor)) ? opts.nameColor : "branco";
    const dev = !!opts.dev;
    const grad = !!(L && L.isGradColor && L.isGradColor(color));
    const safe = escapeHtml(text);
    if (!dev && !grad && color === "branco" && !opts.forceSpan) return safe;
    const badge = dev
      ? '<span class="dev-badge' + (opts.compact ? " compact" : "") + '" title="' + T("Criador da Sueca Nuggers") + '">DEV</span>'
      : "";
    const nameCls = "pname nc-" + color + (dev ? " pname-metal" : grad ? " pname-grad" : "");
    return '<span class="pname-wrap' + (opts.compact ? " compact" : "") + '">' + badge + '<span class="' + nameCls + '">' + safe + "</span></span>";
  }

  function styledSeat(state, seat, opts) {
    opts = opts || {};
    const text = opts.text !== undefined ? opts.text : (opts.short ? shortName(state, seat) : seatName(state, seat));
    const st = seatStyle(state, seat);
    return renderStyledName(text, { nameColor: st.nameColor, dev: st.dev, compact: !!opts.compact });
  }

  function refreshHomeNamePreview() {
    const el = $("home-name-preview");
    const inp = $("input-player-name");
    if (!el || !inp) return;
    const raw = inp.value.trim() || T("Jogador");
    const dev = !!(global.SuecaConta && global.SuecaConta.isDev && global.SuecaConta.isDev());
    const nameColor = (L && L.prefs && L.prefs.nameColor) || "branco";
    el.innerHTML = renderStyledName(raw, { nameColor, dev, compact: true, forceSpan: true });
  }

  /** Nome de quem está na cadeira; o das outras pessoas é um botão que abre o perfil. */
  function nameHtml(state, seat, cls) {
    const cfg = state.seats[seat];
    const name = styledSeat(state, seat) + (isMuted(seat) ? " 🔇" : "");
    if (cfg.isBot || !cfg.connected || seat === state.viewerSeat) return '<span class="' + cls + '">' + name + "</span>";
    return '<button type="button" class="name-link ' + cls + '" data-profile="' + seat + T('" title="Ver perfil">') + name + "</button>";
  }

  const isMuted = (seat) => !!UI.state && !!UI.state.seats[seat] && UI.muted[seat] === UI.state.seats[seat].name;

  function seatName(state, seat) {
    if (!state || !state.seats || !state.seats[seat]) return seat;
    return I.seat(state.seats[seat]);
  }

  // Nome sem o estilo do bot: "Zaidu (Mestre)" -> "Zaidu"
  function shortName(state, seat) {
    return seatName(state, seat).replace(/\s*\([^)]*\)$/, "");
  }

  function relativeSeats(mySeat, isClassic4, isItaliana5) {
    if (isItaliana5) {
      const me = E.JOGADORES_5.includes(mySeat) ? mySeat : "A";
      return {
        bottom: me,
        right: E.seguinte5(me),
        topRight: E.seguinte5(E.seguinte5(me)),
        topLeft: E.anterior5(E.anterior5(me)),
        left: E.anterior5(me),
        top: null,
      };
    }
    if (isClassic4) {
      const me = E.JOGADORES_4.includes(mySeat) ? mySeat : "A";
      return {
        bottom: me,
        right: E.seguinte4(me),
        top: E.parceiro4(me),
        topLeft: null,
        topRight: null,
        left: E.anterior4(me),
      };
    }
    // Ordem anti-horária: Eu (baixo) -> Direita (seguinte) -> Esquerda (anterior)
    const me = E.JOGADORES.includes(mySeat) ? mySeat : "A";
    return {
      bottom: me,
      right: E.seguinte(me),
      top: null,
      topLeft: null,
      topRight: null,
      left: E.anterior(me),
    };
  }

  function buildCardHtml(card, opts) {
    opts = opts || {};
    const rank = card[0];
    const suitCode = card[1];
    const suit = E.SUIT_INFO[suitCode];
    const pts = opts.goldenSeven ? 20 : E.VALOR[rank];
    const classes = ["pcard"];
    classes.push("suit-" + suitCode);
    if (opts.isTrump) classes.push("is-trump");
    if (opts.goldenSeven) classes.push("golden-seven");
    const holoStyle = opts.holoStyle !== undefined ? opts.holoStyle : ((L && L.prefs && L.prefs.holoStyle) || "nenhum");
    const holoAll = opts.holoAll !== undefined ? opts.holoAll : !!(L && L.prefs && L.prefs.holoAll);
    if (holoStyle && holoStyle !== "nenhum" && (holoAll || rank === "A" || rank === "7")) {
      classes.push("holo", "holo-" + holoStyle);
    }
    if (opts.playable) classes.push("playable");
    if (opts.disabled) classes.push("disabled-card");
    if (opts.selectedDiscard) classes.push("selected-discard");
    if (opts.trickCard) classes.push("trick-card");
    if (opts.enterFrom) classes.push("enter-" + opts.enterFrom);
    if (opts.winnerGlow) classes.push("winner-glow");

    let tagHtml = "";
    if (opts.selectedDiscard) {
      tagHtml = opts.passTag ? T('<span class="pcard-tag discard">Passar</span>') : T('<span class="pcard-tag discard">Descartar</span>');
    } else if (opts.drawnNew) {
      tagHtml = T('<span class="pcard-tag drawn">Nova</span>');
    }

    const ptsBadge = pts > 0 ? '<span class="pcard-pts-dot">' + pts + "</span>" : "";

    return (
      '<div class="' + classes.join(" ") + '" data-card="' + card + '" ' +
        (opts.playable ? 'role="button" tabindex="0"' : 'role="img"') +
        ' aria-label="' + (RANK_NAME[rank] || rank) + T(" de ") + T(suit.name) + '">' +
        tagHtml +
        ptsBadge +
        '<div class="pcard-corner tl"><span class="pcard-rank">' + rank + '</span><span class="pcard-suit-sm">' + L.suitSvg(suitCode) + "</span></div>" +
        '<div class="pcard-center">' + L.cardCenter(card) + "</div>" +
        '<div class="pcard-corner br"><span class="pcard-rank">' + rank + '</span><span class="pcard-suit-sm">' + L.suitSvg(suitCode) + "</span></div>" +
      "</div>"
    );
  }

  function populateBotSelect(selectEl, defaultId) {
    selectEl.innerHTML = "";
    for (const bot of B.BOT_CATALOG) {
      const opt = document.createElement("option");
      opt.value = bot.id;
      opt.textContent = T(bot.label);
      if (bot.id === defaultId) opt.selected = true;
      selectEl.appendChild(opt);
    }
  }

  function getSavedName() {
    try {
      return localStorage.getItem("sueca_nuggers_name") || "";
    } catch (_) {
      return "";
    }
  }

  function saveName(name) {
    try {
      localStorage.setItem("sueca_nuggers_name", name);
    } catch (_) {}
  }

  // --- Retomar partida (treino guardado ou sala online deste separador) ---

  function getLastRoom() {
    try { return sessionStorage.getItem(LAST_ROOM_KEY) || ""; } catch (_) { return ""; }
  }

  function setLastRoom(code) {
    try {
      if (code) sessionStorage.setItem(LAST_ROOM_KEY, code);
      else sessionStorage.removeItem(LAST_ROOM_KEY);
    } catch (_) {}
  }

  function renderResumePanel() {
    const panel = $("resume-panel");
    const room = getLastRoom();
    const saved = N.readPracticeSave();
    if (!room && !saved) {
      panel.classList.add("hidden");
      return;
    }
    if (room) {
      $("resume-title").textContent = T("Estavas na sala ") + room;
      $("resume-desc").textContent = T("Volta a entrar para recuperar a tua cadeira.");
    } else if (saved.match.isItaliana5 || (saved.lobbyConfig && saved.lobbyConfig.italiana5)) {
      const sc = saved.match.scores || {};
      $("resume-title").textContent = T("Tens uma Sueca Italiana (5J) a meio");
      $("resume-desc").textContent =
        T("Ronda ") + saved.match.roundNumber + " · " +
        E.JOGADORES_5.map((s) => shortName({ seats: saved.lobbySeats }, s).slice(0, 8) + " " + (sc[s] || 0)).join(" · ");
    } else if (saved.match.isClassic4 || (saved.lobbyConfig && saved.lobbyConfig.classic4)) {
      const ts = saved.match.teamScores || { AC: 0, BD: 0 };
      $("resume-title").textContent = T("Tens uma Sueca Clássica (2v2) a meio");
      $("resume-desc").textContent =
        T("Ronda ") + saved.match.roundNumber + " · " + T("Nós ") + ts.AC + " — " + ts.BD + " " + T("Rivais");
    } else {
      const sc = saved.match.scores;
      $("resume-title").textContent = T("Tens uma partida a meio");
      $("resume-desc").textContent =
        T("Ronda ") + saved.match.roundNumber + " · " +
        E.JOGADORES.map((s) => shortName({ seats: saved.lobbySeats }, s) + " " + sc[s]).join(" · ");
    }
    panel.classList.remove("hidden");
  }

  function resumeGame() {
    UI.lastResolutionKey = null;
    const room = getLastRoom();
    if (room) {
      // Volta a ser guardada quando entrar; se a sala já não existir, o painel não fica preso
      setLastRoom("");
      renderResumePanel();
      UI.session.joinOnlineRoom(room, $("input-player-name").value.trim() || T("Amigo"));
    } else if (!UI.session.resumePractice()) {
      showToast(T("Não foi possível recuperar a partida."), true);
      renderResumePanel();
    }
  }

  // --- Inicialização de Eventos do Menu ---

  function initHome() {
    $("input-player-name").value = getSavedName();
    refreshHomeNamePreview();
    $("input-player-name").addEventListener("input", refreshHomeNamePreview);
    if ($("home-name-preview")) {
      $("home-name-preview").addEventListener("click", () => {
        if (global.SuecaCustomize && global.SuecaCustomize.open) global.SuecaCustomize.open();
      });
    }
    populateBotSelect($("select-bot-b"), "HA-P2-DAG");
    populateBotSelect($("select-bot-c"), "HA-B");

    renderResumePanel();
    $("btn-resume").addEventListener("click", resumeGame);

    // Tabs do menu
    document.querySelectorAll(".mode-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.tab;
        document.querySelectorAll(".mode-tab").forEach((b) => {
          b.classList.toggle("active", b === btn);
          b.setAttribute("aria-selected", b === btn ? "true" : "false");
        });
        document.querySelectorAll(".tab-pane").forEach((p) => {
          p.classList.toggle("active", p.id === "tab-" + tab);
        });
        syncPublicList();
      });
    });

    // Presets de bots no Practice Mode
    const presets = {
      easy: ["HA-C", "HA-C"],
      classic: ["HA-P2-DAG", "HA-B"],
      pro: ["HA-P2-DAG", "HA-P2-DAG"],
      chaos: ["HA-A", "HA-DAG"],
    };
    document.querySelectorAll(".chip-btn[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".chip-btn[data-preset]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const pair = presets[btn.dataset.preset];
        if (pair) {
          $("select-bot-b").value = pair[0];
          $("select-bot-c").value = pair[1];
        }
      });
    });

    $("select-practice-rule").addEventListener("change", (e) => {
      $("practice-rule-desc").textContent =
        e.target.value === "maior"
          ? T("Vence a maior pontuação")
          : T("Ganham todos os que chegarem à meta");
    });
    // No modo rápido o tempo é sempre o mesmo
    for (const kind of ["practice", "online"]) {
      $("select-" + kind + "-pace").addEventListener("change", (e) => {
        $("select-" + kind + "-time").disabled = e.target.value === "fast";
      });
    }

    // Preferência guardada do Avaliador de jogadas (só no Modo Treino)
    const revSel = $("select-practice-review");
    if (revSel) {
      try {
        const savedRev = localStorage.getItem("sueca_nuggers_practice_review");
        if (savedRev === "on" || savedRev === "off") revSel.value = savedRev;
      } catch (_) {}
      revSel.addEventListener("change", () => {
        try { localStorage.setItem("sueca_nuggers_practice_review", revSel.value); } catch (_) {}
      });
    }

    // Seletor 3J (Sueca Nuggers) vs 4J (Sueca Clássica 2v2) vs 5J (Sueca Italiana 2v3)
    const syncPracticeModeUI = (mode) => {
      UI.practiceMode = mode === "5p" ? "5p" : mode === "4p" ? "4p" : "3p";
      const is3 = UI.practiceMode === "3p";
      const is4 = UI.practiceMode === "4p";
      const is5 = UI.practiceMode === "5p";
      document.querySelectorAll("[data-gamemode-practice]").forEach((b) => {
        b.classList.toggle("active", b.dataset.gamemodePractice === UI.practiceMode);
      });
      document.querySelectorAll("[data-practice-3p]").forEach((el) => el.classList.toggle("hidden", !is3));
      const intro = $("practice-mode-intro");
      if (intro) {
        intro.textContent = is5
          ? T("Sueca Italiana a 5 jogadores (2 vs 3)! Leilão a partir de 60, escolhes o trunfo e a carta do Parceiro Secreto — só se descobre quem é quando a carta cai na mesa!")
          : is4
          ? T("Sueca Portuguesa clássica 2 vs 2! Tu e 1 bot parceiro contra 2 bots rivais — sem leilão, até aos 4 jogos (2 no rápido).")
          : T("Treina sozinho contra bots, no telemóvel ou no PC, até sem internet.");
      }
      const pDesc = $("practice-pace-desc");
      if (pDesc) {
        pDesc.textContent = is4
          ? T("Rápido: 5 s por carta, partida até aos 2 jogos")
          : T("Rápido: 5 s por carta, 10 s para o resto, até aos 5 pontos");
      }
      $("btn-start-practice").textContent = is5
        ? T("Jogar Sueca Italiana (5J)")
        : is4
        ? T("Jogar Sueca Clássica (2v2)")
        : T("Jogar Contra Bots");
    };
    document.querySelectorAll("[data-gamemode-practice]").forEach((btn) => {
      btn.addEventListener("click", () => syncPracticeModeUI(btn.dataset.gamemodePractice));
    });

    const syncOnlineModeUI = (mode) => {
      UI.onlineMode = mode === "5p" ? "5p" : mode === "4p" ? "4p" : "3p";
      const is3 = UI.onlineMode === "3p";
      const is4 = UI.onlineMode === "4p";
      const is5 = UI.onlineMode === "5p";
      document.querySelectorAll("[data-gamemode-online]").forEach((b) => {
        b.classList.toggle("active", b.dataset.gamemodeOnline === UI.onlineMode);
      });
      document.querySelectorAll("[data-online-3p]").forEach((el) => el.classList.toggle("hidden", !is3));
      const intro = $("online-mode-intro");
      if (intro) {
        intro.innerHTML = is5
          ? T("Cria uma sala de <strong>Sueca Italiana (5 cadeiras · 2v3)</strong> com Parceiro Secreto! Podem jogar <strong>até 5 amigos</strong> ou completar as vagas com bots!")
          : is4
          ? T("Cria uma sala de <strong>Sueca Clássica 2 vs 2</strong> (4 cadeiras). Podem jogar <strong>4 amigos</strong> ou completar as vagas com bots!")
          : T("Cria uma sala online e envia o link no WhatsApp. Podem jogar <strong>3 amigos</strong> ou <strong>2 amigos + 1 bot</strong>!");
      }
      const oDesc = $("online-pace-desc");
      if (oDesc) {
        oDesc.textContent = is4
          ? T("Rápido: 5 s por carta, partida até aos 2 jogos")
          : T("Rápido: 5 s por carta, 10 s para o resto, até aos 5 pontos");
      }
      $("btn-create-room").textContent = is5
        ? T("Criar Mesa Italiana (5J)")
        : is4
        ? T("Criar Mesa 4J (2v2)")
        : T("Criar Mesa Online");
    };
    document.querySelectorAll("[data-gamemode-online]").forEach((btn) => {
      btn.addEventListener("click", () => syncOnlineModeUI(btn.dataset.gamemodeOnline));
    });

    // Iniciar Practice Mode
    $("btn-start-practice").addEventListener("click", () => {
      const name = $("input-player-name").value.trim() || T("Tu");
      saveName(name);
      UI.lastResolutionKey = null;
      UI.session.startPractice({
        playerName: name,
        classic4: UI.practiceMode === "4p",
        italiana5: UI.practiceMode === "5p",
        botB: $("select-bot-b").value,
        botC: $("select-bot-c").value,
        desempate: $("select-practice-rule").value,
        showPoints: $("select-practice-points").value === "visible",
        turnSeconds: Number($("select-practice-time").value),
        fast: $("select-practice-pace").value === "fast",
        review: revSel ? revSel.value === "on" : false,
        arcade: $("select-practice-arcade") ? $("select-practice-arcade").value === "on" : false,
        seriesTotal: $("select-practice-series") ? Number($("select-practice-series").value) : 1,
      });
    });

    // Criar Mesa Online
    $("btn-create-room").addEventListener("click", () => {
      const name = $("input-player-name").value.trim() || T("Anfitrião");
      saveName(name);
      UI.lastResolutionKey = null;
      UI.session.createOnlineRoom({
        playerName: name,
        classic4: UI.onlineMode === "4p",
        italiana5: UI.onlineMode === "5p",
        desempate: $("select-online-rule").value,
        showPoints: $("select-online-points").value === "visible",
        turnSeconds: Number($("select-online-time").value),
        fast: $("select-online-pace").value === "fast",
        isPublic: $("select-online-public").value === "public",
        arcade: $("select-online-arcade") ? $("select-online-arcade").value === "on" : false,
        seriesTotal: $("select-online-series") ? Number($("select-online-series").value) : 1,
      });
    });

    // Entrar numa Mesa Online
    $("public-rooms").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-room]");
      if (!btn) return;
      $("input-room-code").value = btn.dataset.room;
      triggerJoin();
    });
    const triggerJoin = () => {
      const name = $("input-player-name").value.trim() || T("Amigo");
      const code = N.parseRoomCode($("input-room-code").value);
      $("input-room-code").value = code;
      if (code.length < 4) {
        showToast(T("Escreve o código da sala (5 letras/números) ou cola o link de convite."), true);
        return;
      }
      saveName(name);
      UI.lastResolutionKey = null;
      UI.session.joinOnlineRoom(code, name);
    };
    $("btn-join-room").addEventListener("click", triggerJoin);
    $("input-room-code").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        triggerJoin();
      }
    });
    $("input-room-code").addEventListener("input", () => {
      const val = $("input-room-code").value;
      if (val.includes("sala=")) {
        $("input-room-code").value = N.parseRoomCode(val);
      }
    });

    // Lobby buttons
    $("btn-lobby-leave").addEventListener("click", leaveToHome);
    $("btn-start-online").addEventListener("click", () => UI.session.startOnlineMatch());
    $("btn-copy-code").addEventListener("click", () => {
      if (!UI.state || !UI.state.roomCode) return;
      copyText(UI.state.roomCode, T("Código copiado: ") + UI.state.roomCode);
    });
    $("btn-copy-link").addEventListener("click", () => {
      if (!UI.state || !UI.state.roomCode) return;
      if (window.location.protocol === "file:") {
        copyText(
          UI.state.roomCode,
          T("Código copiado (") + UI.state.roomCode + T(")! Para link direto no WhatsApp, abre a versão publicada online (Vercel/Netlify).")
        );
        return;
      }
      copyText(inviteUrl(), T("Link de convite copiado! Cola no WhatsApp."));
    });
    $("btn-share-whatsapp").addEventListener("click", () => {
      if (!UI.state || !UI.state.roomCode) return;
      const invite = window.location.protocol === "file:"
        ? T("Código da mesa: ") + UI.state.roomCode
        : inviteUrl();
      const text = T("Bora jogar Sueca Nuggers! ") + invite;
      window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
    });

    // Mesa buttons
    $("btn-table-menu").addEventListener("click", () => {
      const isPractice = UI.state && UI.state.mode === "LOCAL";
      const isHost = UI.state && UI.state.mode === "ONLINE_HOST";
      const question = isPractice
        ? T("Voltar ao menu? A partida fica guardada e podes continuá-la depois.")
        : isHost
        ? T("És o anfitrião: se saíres, a partida acaba para todos. Queres sair?")
        : T("Queres sair da partida atual e voltar ao menu?");
      if (confirm(question)) leaveToHome();
    });

    $("my-meta-row").addEventListener("click", (e) => {
      if (e.target.closest("[data-come-back]")) UI.session.comeBack();
    });

    // Folha de jogo (marcador ou botão ☰)
    $("hud-scoreboard").addEventListener("click", openSheetModal);
    $("btn-table-sheet").addEventListener("click", openSheetModal);
    $("btn-close-sheet").addEventListener("click", () => $("modal-sheet").classList.add("hidden"));
    $("modal-sheet").addEventListener("click", (e) => {
      if (e.target === $("modal-sheet")) $("modal-sheet").classList.add("hidden");
    });
    $("btn-sheet-sound").addEventListener("click", () => {
      setMuted(!UI.sfxMuted);
      renderSoundButton();
    });

    // Som de clique em todos os botões (as cartas e as apostas têm som próprio)
    document.addEventListener("click", (e) => {
      if (e.target.closest("button")) SFX.click();
    });

    // Controlos completos por teclado (Setas / WASD / Espaço / Enter / Atalhos)
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        for (const id of ["modal-rules", "modal-last-trick", "modal-sheet"]) $(id).classList.add("hidden");
        return;
      }
      handleTableKeydown(e);
    });

    const openRulesModal = (tabName) => {
      const active = tabName === "arcade" ? "arcade" : "base";
      const basePane = $("rules-pane-base");
      const arcPane = $("rules-pane-arcade");
      if (arcPane && !arcPane.dataset.built) {
        arcPane.dataset.built = "1";
        arcPane.innerHTML =
          '<p>' + T("No <strong>Modo Arcade</strong>, cada ronda sorteia automaticamente uma carta modificadora diferente que altera as regras dessa ronda. Podes ativá-lo tanto no <strong>Modo Treino</strong> como ao <strong>Criar Mesa Online</strong>!") + "</p>" +
          '<div class="arcade-rules-list">' +
            E.ARCADE_MODS.map((m) =>
              '<article class="arcade-rule-card">' +
                '<div class="arc-rule-head"><span class="arc-rule-icon">' + m.icon + '</span><strong>' + T(m.name) + "</strong></div>" +
                "<p>" + T(m.desc) + "</p>" +
              "</article>"
            ).join("") +
          "</div>";
      }
      if (basePane) basePane.classList.toggle("hidden", active !== "base");
      if (arcPane) arcPane.classList.toggle("hidden", active !== "arcade");
      document.querySelectorAll(".rules-tab").forEach((b) => {
        b.classList.toggle("active", b.dataset.rulestab === active);
      });
      $("modal-rules").classList.remove("hidden");
    };

    $("btn-home-rules").addEventListener("click", () => openRulesModal("base"));
    $("btn-table-rules").addEventListener("click", () => {
      $("modal-sheet").classList.add("hidden");
      openRulesModal("base");
    });
    document.querySelectorAll(".rules-tab").forEach((btn) => {
      btn.addEventListener("click", () => openRulesModal(btn.dataset.rulestab));
    });
    document.addEventListener("click", (e) => {
      const arcLink = e.target.closest("[data-open-arcade-rules]");
      if (arcLink) {
        e.preventDefault();
        e.stopPropagation();
        openRulesModal("arcade");
      }
    });
    if ($("arcade-banner")) {
      $("arcade-banner").title = T("Clica para ver os 7 modificadores do Modo Arcade");
      $("arcade-banner").style.cursor = "pointer";
      $("arcade-banner").addEventListener("click", () => openRulesModal("arcade"));
    }
    $("btn-close-rules").addEventListener("click", () => $("modal-rules").classList.add("hidden"));
    $("modal-rules").addEventListener("click", (e) => {
      if (e.target === $("modal-rules")) $("modal-rules").classList.add("hidden");
    });

    if ($("btn-sheet-autoplay")) {
      $("btn-sheet-autoplay").addEventListener("click", () => {
        UI.autoSingle = !UI.autoSingle;
        try { localStorage.setItem("sueca_nuggers_auto_single", UI.autoSingle ? "1" : "0"); } catch (_) {}
        renderAutoPlayButton();
      });
    }
    if ($("btn-sheet-evalbar")) {
      $("btn-sheet-evalbar").addEventListener("click", () => {
        UI.evalBarOn = !UI.evalBarOn;
        try { localStorage.setItem("sueca_nuggers_eval_bar", UI.evalBarOn ? "1" : "0"); } catch (_) {}
        renderEvalBarButton();
        if (UI.state) renderEvalBar(UI.state);
      });
    }
    if ($("eval-bar-wrap")) {
      $("eval-bar-wrap").addEventListener("click", () => {
        const ev = UI.state && UI.state.liveEval;
        if (!ev) return;
        showToast("📊 " + T("Apostador:") + " " + ev.pct + "% (" + T("esperado") + " ~" + ev.expected + " vs " + ev.aposta + ")");
      });
    }

    if ($("btn-close-review")) {
      $("btn-close-review").addEventListener("click", () => $("modal-review").classList.add("hidden"));
      $("modal-review").addEventListener("click", (e) => {
        if (e.target === $("modal-review")) $("modal-review").classList.add("hidden");
      });
    }

    $("btn-last-trick").addEventListener("click", openLastTrickModal);
    $("btn-close-last-trick").addEventListener("click", () => $("modal-last-trick").classList.add("hidden"));
    $("modal-last-trick").addEventListener("click", (e) => {
      if (e.target === $("modal-last-trick")) $("modal-last-trick").classList.add("hidden");
    });

    // Verificar parâmetro ?sala=XXXXX no link de convite
    const params = new URLSearchParams(window.location.search);
    const salaParam = params.get("sala");
    if (salaParam) {
      $("input-room-code").value = salaParam.toUpperCase().slice(0, 6);
      const joinTab = document.querySelector('.mode-tab[data-tab="join"]');
      if (joinTab) joinTab.click();
      showToast(T("Código de sala detetado! Escreve o teu nome e carrega em Entrar."));
    }
  }

  function inviteUrl() {
    const base = window.location.origin + window.location.pathname;
    return base + "?sala=" + encodeURIComponent(UI.state.roomCode);
  }

  function copyText(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast(successMsg),
        () => fallbackCopy(text, successMsg)
      );
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      showToast(successMsg);
    } catch (_) {
      showToast(T("Copia manualmente: ") + text);
    }
    ta.remove();
  }

  function leaveToHome() {
    clearPackTimers();
    UI.session.destroy();
    setLastRoom("");
    UI.state = null;
    goHome();
  }

  function goHome() {
    clearTimeout(UI.autoPlayTimer);
    UI.autoPlayKey = "";
    UI.selectedDiscards.clear();
    UI.lastResolutionKey = null;
    UI.dealtRound = null;
    A.setMood("normal");
    for (const id of ["modal-round-end", "modal-last-trick", "modal-sheet", "modal-review", "modal-table-chat"]) {
      if ($(id)) $(id).classList.add("hidden");
    }
    renderResumePanel();
    showScreen("home");
  }

  // --- Renderização Principal ---

  function onStateUpdate(state) {
    UI.actionLocked = false;
    const prev = UI.state;
    UI.state = state;
    if (state && typeof state.turnLeft === "number") UI.turnEndsAt = Date.now() + state.turnLeft;
    if (!state || !prev || prev.roomCode !== state.roomCode) UI.muted = {};
    global.SuecaPerfil.onState(prev, state);

    if (!state) {
      clearPackTimers();
      A.setMood("normal");
      setLastRoom("");
      goHome();
      return;
    }
    if (state.mode === "ONLINE_GUEST") setLastRoom(state.roomCode);

    if (state.phase === "LOBBY") {
      $("modal-round-end").classList.add("hidden");
      showScreen("lobby");
      renderLobby(state);
      return;
    }

    // Se mudámos de fase para EXCHANGE, limpar seleção anterior
    if (!prev || prev.phase !== state.phase) {
      UI.selectedDiscards.clear();
      if (state.phase === "AUCTION") {
        UI.draftBid = state.minBid || (state.isItaliana5 ? 60 : 45);
        UI.revealedKey = null;
        UI.raiseTo = null;
        if (state.roundNumber === 1) {
          UI.lastResolutionKey = null;
          UI.lastBannerKey = null;
          UI.lastRevealKey = null;
          UI.dealtRound = null;
        }
      } else if (state.phase === "CALL" && state.apostador === state.viewerSeat && state.myHand && state.myHand.length) {
        const rec = B.decideCallItaliana ? B.decideCallItaliana(state.myHand) : { suit: "C", card: "AC" };
        UI.callSuit = rec.suit;
        UI.callCardSuit = rec.card[1];
        UI.callCardRank = rec.card[0];
      }
    } else if (state.phase === "AUCTION") {
      const minB = state.minBid || (state.isItaliana5 ? 60 : 45);
      if (UI.draftBid < minB) UI.draftBid = minB;
    }

    if (state.raisedFrom && prev && !prev.raisedFrom && state.apostador !== state.viewerSeat) {
      showToast(seatName(state, state.apostador) + T(" subiu a aposta de ") + state.raisedFrom + T(" para ") + state.aposta + "!");
    }

    // A troca só se anuncia uma vez, no início das vazas
    if (prev && prev.phase === "EXCHANGE" && state.phase === "PLAY" && state.apostador !== state.viewerSeat) {
      const n = state.exchangeCount;
      showToast(shortName(state, state.apostador) + (n ? T(" trocou ") + n + (n === 1 ? T(" carta") : T(" cartas")) : T(" não trocou cartas")));
    }

    if (state.timeout && UI.lastTimeoutKey !== state.timeout.key) {
      UI.lastTimeoutKey = state.timeout.key;
      showToast(state.timeout.seat === state.viewerSeat
        ? (state.timeout.last ? T("Acabou o teu tempo! Se faltares à próxima vaza, sais da mesa.") : T("Acabou o teu tempo! O jogo decidiu por ti."))
        : T("Acabou o tempo de ") + shortName(state, state.timeout.seat) + ".");
    }

    // Alguém saiu e ficou um bot, ou voltou
    if (prev && prev.matchId === state.matchId) {
      const seatList = state.isItaliana5 ? E.JOGADORES_5 : state.isClassic4 ? E.JOGADORES_4 : E.JOGADORES;
      for (const seat of seatList) {
        const was = prev.seats && prev.seats[seat];
        const now = state.seats && state.seats[seat];
        if (!was || !now) continue;
        if (seat !== state.viewerSeat && ((!was.isBot && now.isBot) || (!was.away && now.away))) {
          showToast(was.name + T(" saiu do jogo: agora joga um bot."));
        } else if (seat !== state.viewerSeat && state.mode === "ONLINE_GUEST" && ((was.isBot && !now.isBot) || (was.away && !now.away))) {
          showToast(now.name + T(" voltou ao jogo!"));
        }
      }
      if (prev.auctionBanned && state.auctionBanned && !prev.auctionBanned[state.viewerSeat] && state.auctionBanned[state.viewerSeat]) {
        showToast(T("Faltaste a 4 apostas seguidas: nesta ronda já não podes apostar."), true);
      }
    }

    // Toasts de eventos importantes (ex.: Todos Passam -> 45 / 60, Parceiro Secreto revelado!)
    if (state.bannerEvent && (state.bannerEvent.type === "FORCED_45" || state.bannerEvent.type === "FORCED_60")) {
      const minForced = state.bannerEvent.type === "FORCED_60" ? 60 : 45;
      const bKey = state.roundNumber + "-" + state.bannerEvent.type;
      if (UI.lastBannerKey !== bKey) {
        UI.lastBannerKey = bKey;
        showToast(T("Todos passaram! ") + (state.bannerEvent.seat === state.viewerSeat ? T("És o dealer: jogas") : shortName(state, state.bannerEvent.seat) + T(" é o dealer: joga")) + T(" a ") + minForced + ".");
      }
    }
    if (state.isItaliana5 && state.partnerRevealed && state.revealedPartner && !state.isSolo) {
      const rKey = state.matchId + "-" + state.roundNumber + "-REV";
      if (UI.lastRevealKey !== rKey) {
        UI.lastRevealKey = rKey;
        showToast("🕵️ " + T("PARCEIRO REVELADO! ") + shortName(state, state.revealedPartner) + T(" jogou ") + E.formatCardText(state.partnerCard) + "!", false, "conquista");
      }
    }

    global.SuecaConta.track(state);
    playTableSounds(prev, state);
    showScreen("table");
    renderTable(state);
    if (!$("modal-sheet").classList.contains("hidden")) renderSheet(state);
  }

  // --- Render Lobby ---

  function renderLobby(state) {
    const is4 = !!state.isClassic4;
    const is5 = !!state.isItaliana5;
    const seatList = is5 ? E.JOGADORES_5 : is4 ? E.JOGADORES_4 : E.JOGADORES;
    $("lobby-room-code").textContent = state.roomCode || "-----";
    const titleEl = $("lobby-seats-title");
    if (titleEl) {
      titleEl.textContent = is5
        ? T("Jogadores na Mesa (5 cadeiras · 2v3)")
        : is4
        ? T("Jogadores na Mesa (4 cadeiras · 2v2)")
        : T("Jogadores na Mesa (3 cadeiras)");
    }
    $("lobby-rule-pill").textContent = is5
      ? T("Sueca Italiana 5J (2v3)") +
        (state.showPoints ? T(" · Pts visíveis") : T(" · Pts escondidos")) +
        (state.fast ? T(" · Rápido, até aos 5") : state.turnSeconds ? " · " + state.turnSeconds + " s" : "") +
        (state.isPublic ? T(" · Pública") : "")
      : is4
      ? T("Sueca Clássica 2v2") +
        (state.showPoints ? T(" · Pts visíveis") : T(" · Pts escondidos")) +
        (state.fast ? T(" · Rápido (2 jogos)") : T(" · 4 jogos") + (state.turnSeconds ? " · " + state.turnSeconds + " s" : "")) +
        (state.isPublic ? T(" · Pública") : "")
      : T("Regra: ") + (state.desempate === "maior" ? T("Maior") : T("Todos")) +
        (state.showPoints ? T(" · Pts visíveis") : T(" · Pts escondidos")) +
        (state.fast ? T(" · Rápido, até aos 5") : state.turnSeconds ? " · " + state.turnSeconds + " s" : "") +
        (state.arcade ? T(" · Arcade") : "") +
        (state.seriesTotal > 1 ? T(" · Série de ") + state.seriesTotal : "") +
        (state.isPublic ? T(" · Pública") : "");

    const isHost = state.mode === "ONLINE_HOST";
    $("lobby-host-controls").classList.toggle("hidden", !isHost);
    const waitEl = $("lobby-guest-wait");
    waitEl.classList.toggle("hidden", isHost);
    if (!isHost) {
      waitEl.textContent = state.isSpectator
        ? T("👀 Modo Espectador · Posição #") + (state.spectatorPos || 1) + T(" na fila (Rei da Mesa). Entras assim que vagar um lugar ou na próxima partida!")
        : T("À espera que o anfitrião inicie a partida...");
    }

    const list = $("lobby-seats-list");
    list.innerHTML = "";
    for (const seat of seatList) {
      const cfg = state.seats[seat];
      if (!cfg) continue;
      const row = document.createElement("div");
      row.className = "lobby-seat-row";

      const dotCls = cfg.isBot ? "bot" : cfg.connected ? "online" : "";
      const roleDesc = seat === "A" ? T("Anfitrião") : cfg.isBot ? "Bot" : cfg.connected ? T("Ligado") : T("Vaga livre");
      const teamDesc = is4 ? (E.teamOf4(seat) === "AC" ? " · 🤝 " + T("Equipa 1") : " · ⚔️ " + T("Equipa 2")) : "";

      let controlsHtml = "";
      if (isHost && seat !== "A") {
        const botOptions = B.BOT_CATALOG.map(
          (b) => '<option value="' + b.id + '"' + (cfg.botType === b.id ? " selected" : "") + ">" + T(b.short) + "</option>"
        ).join("");
        controlsHtml =
          '<div class="lobby-seat-controls">' +
            (cfg.isBot
              ? '<select class="compact-select seat-bot-select" data-seat="' + seat + '" style="min-width:110px">' + botOptions + "</select>" +
                '<button class="btn-ghost btn-sm seat-toggle-human" data-seat="' + seat + T('" type="button">Abrir p/ Amigo</button>')
              : (cfg.connected ? '<button class="btn-ghost btn-sm" data-kick="' + seat + T('" type="button">Tirar</button>') : "") +
                '<button class="btn-secondary btn-sm seat-toggle-bot" data-seat="' + seat + T('" type="button">+ Por Bot</button>')) +
          "</div>";
      } else {
        controlsHtml = '<span class="pill-badge">' + roleDesc + "</span>";
      }

      const stLobby = seatStyle(state, seat);
      if (stLobby.frame) row.classList.add("frame-" + stLobby.frame);
      row.innerHTML =
        '<div class="lobby-seat-info">' +
          '<span class="seat-dot ' + dotCls + '"></span>' +
          '<div style="min-width:0"><strong>' + nameHtml(state, seat, "") + "</strong>" + (stLobby.title ? " " + titleTagHtml(stLobby.title) : "") + T('<div style="font-size:0.75rem;color:var(--text-muted)">Cadeira ') + seat + " · " + roleDesc + teamDesc + "</div></div>" +
        "</div>" +
        controlsHtml;

      list.appendChild(row);
    }

    if (state.spectators && state.spectators.length > 0) {
      const qRow = document.createElement("div");
      qRow.className = "lobby-seat-row";
      qRow.innerHTML =
        '<div class="lobby-seat-info"><span>👀</span><div style="min-width:0"><strong>' +
        T("Fila de Espectadores (Rei da Mesa)") +
        '</strong><div style="font-size:0.75rem;color:var(--text-muted)">' +
        state.spectators.map((n, idx) => "#" + (idx + 1) + " " + escapeHtml(n)).join(" · ") +
        "</div></div></div>" +
        '<span class="pill-badge">' + state.spectators.length + "</span>";
      list.appendChild(qRow);
    }

    if (isHost) {
      list.querySelectorAll(".seat-toggle-bot").forEach((btn) => {
        btn.addEventListener("click", () => {
          UI.session.configureLobbySeat(btn.dataset.seat, true, "HA-P2-DAG");
        });
      });
      list.querySelectorAll(".seat-toggle-human").forEach((btn) => {
        btn.addEventListener("click", () => {
          UI.session.configureLobbySeat(btn.dataset.seat, false, null);
        });
      });
      list.querySelectorAll(".seat-bot-select").forEach((sel) => {
        sel.addEventListener("change", () => {
          UI.session.configureLobbySeat(sel.dataset.seat, true, sel.value);
        });
      });
      $("btn-start-online").disabled = !state.canStart;
    }
    global.SuecaConta.renderLobbyFriends();
    global.SuecaChat.render(state);
  }

  // --- Render Mesa de Jogo ---

  function renderTable(state) {
    // Enquanto a carta do monte não é revelada, o marcador mostra os pontos antigos (sem spoilers)
    if (!state.isClassic4 && !state.isItaliana5 && state.resolution && UI.revealedKey !== state.roundNumber + "-" + state.phase) {
      state = Object.assign({}, state, { scores: state.resolution.scoresBefore });
    }
    const is4 = !!state.isClassic4;
    const is5 = !!state.isItaliana5;
    const rel = relativeSeats(state.viewerSeat, is4, is5);

    // 1. Topbar
    const seriesPrefix = state.series ? "🏆 " + state.series.current + "/" + state.series.total + " · " : "";
    const towerPrefix = state.towerFloor ? "🐉 " + T("Andar ") + state.towerFloor.num + "/5 · " : "";
    $("hud-round").textContent = (towerPrefix || (is5 ? "🎭 5J · " : is4 ? "🤝 2v2 · " : seriesPrefix)) + T("Ronda ") + state.roundNumber;
    const roomTag = $("hud-room-tag");
    if (state.roomCode) {
      roomTag.textContent = T("Sala ") + state.roomCode;
      roomTag.classList.remove("hidden");
    } else {
      roomTag.classList.add("hidden");
    }

    // Scoreboard
    const sb = $("hud-scoreboard");
    const isNarrow = window.innerWidth <= 480;
    if (is4) {
      const myTeam = E.teamOf4(rel.bottom);
      const oppTeam = myTeam === "AC" ? "BD" : "AC";
      const myPts = (state.teamScores && state.teamScores[myTeam]) || 0;
      const oppPts = (state.teamScores && state.teamScores[oppTeam]) || 0;
      sb.innerHTML =
        '<div class="score-pill me' + (myPts >= state.meta - 1 ? " danger-near" : "") + '"><span>🤝 ' + T("Nós") + '</span><span class="sc-val">' + myPts + "/" + state.meta + "</span></div>" +
        '<div class="score-pill' + (oppPts >= state.meta - 1 ? " danger-near" : "") + '"><span>⚔️ ' + T("Rivais") + '</span><span class="sc-val">' + oppPts + "/" + state.meta + "</span></div>";
    } else {
      const sbSeats = is5 ? E.JOGADORES_5 : E.JOGADORES;
      sb.innerHTML = sbSeats.map((seat) => {
        const pts = state.scores[seat] || 0;
        const isMe = seat === state.viewerSeat;
        const cls = "score-pill" + (isMe ? " me" : "") + (pts >= state.meta - 2 ? " danger-near" : "");
        let rawName = shortName(state, seat);
        if (isNarrow || is5) {
          rawName = rawName.replace(/^Bot\s+/i, "").slice(0, is5 ? 5 : 6);
        } else {
          rawName = rawName.slice(0, 12);
        }
        return '<div class="' + cls + '"><span>' + styledSeat(state, seat, { text: rawName, compact: true }) + '</span><span class="sc-val">' + pts + "</span></div>";
      }).join("");
    }

    // Botão Última Vaza
    $("btn-last-trick").classList.toggle("hidden", !state.lastTrick || state.phase === "AUCTION");

    // 2. Adversários (3J: 2 | 4J: 3 | 5J: 4)
    const oppRow = $("opponents-row");
    if (oppRow) {
      oppRow.classList.toggle("four-players", is4);
      oppRow.classList.toggle("five-players", is5);
    }
    const oppTop = $("opp-top");
    const oppTopL = $("opp-top-left");
    const oppTopR = $("opp-top-right");
    if (oppTop) oppTop.classList.toggle("hidden", !is4);
    if (oppTopL) oppTopL.classList.toggle("hidden", !is5);
    if (oppTopR) oppTopR.classList.toggle("hidden", !is5);
    renderOpponent($("opp-left"), state, rel.left);
    if (is4 && oppTop && rel.top) renderOpponent(oppTop, state, rel.top);
    if (is5 && oppTopL && rel.topLeft) renderOpponent(oppTopL, state, rel.topLeft);
    if (is5 && oppTopR && rel.topRight) renderOpponent(oppTopR, state, rel.topRight);
    renderOpponent($("opp-right"), state, rel.right);

    // 3. Modificador Arcade e Faixa de Espectadores / Rei da Mesa
    const arcEl = $("arcade-banner");
    if (arcEl) {
      if (state.arcadeMod) {
        let extra = "";
        if (state.arcadeMod.id === "BLIND_TRUMP" && state.trump) {
          const sInfo = E.SUIT_INFO[state.trump];
          extra = ' · <span class="trump-pill suit-' + state.trump + '">' + L.suitSvg(state.trump) + T(sInfo.name) + "</span>";
        }
        arcEl.innerHTML =
          '<span class="arcade-tag">' + state.arcadeMod.icon + " <strong>" + T(state.arcadeMod.name) + "</strong>" + extra + "</span>" +
          '<span class="arcade-desc">' + T(state.arcadeMod.desc) + "</span>";
        arcEl.classList.remove("hidden");
      } else {
        arcEl.classList.add("hidden");
      }
    }
    const specEl = $("spectator-banner");
    if (specEl) {
      if (state.isSpectator) {
        let predHtml = "";
        if (state.canSpecGuess) {
          const g = state.mySpecGuess;
          predHtml =
            '<span class="spec-guess-wrap">' +
              '<button type="button" class="chip-btn spec-guess-btn' + (g === "WIN" ? " active" : "") + '" data-spec-guess="WIN">👍 ' + T("Cumpre!") + "</button>" +
              '<button type="button" class="chip-btn spec-guess-btn' + (g === "FAIL" ? " active" : "") + '" data-spec-guess="FAIL">👎 ' + T("Vai falhar!") + "</button>" +
            "</span>";
        } else if (state.myLastGuessResult === "HIT") {
          predHtml = '<span class="spec-guess-res hit">✅ ' + T("Acertaste o palpite! (+1)") + "</span>";
        } else if (state.myLastGuessResult === "MISS") {
          predHtml = '<span class="spec-guess-res miss">❌ ' + T("Falhaste o palpite") + "</span>";
        } else if (state.mySpecGuess) {
          predHtml = '<span class="spec-guess-res">' + (state.mySpecGuess === "WIN" ? "👍 " + T("Palpite: Cumpre") : "👎 " + T("Palpite: Falha")) + "</span>";
        }
        specEl.innerHTML =
          '<span class="spec-info">👀 <strong>' + T("Modo Espectador") + "</strong> · #" + (state.spectatorPos || 1) +
          T(" na fila") + ' · 🔮 ' + T("Profeta:") + " <b>" + (state.myProphetPts || 0) + "</b></span>" +
          predHtml;
        specEl.classList.remove("hidden");
        specEl.querySelectorAll("[data-spec-guess]").forEach((btn) => {
          btn.addEventListener("click", () => {
            UI.session.sendSpectatorGuess(btn.dataset.specGuess);
          });
        });
      } else if (state.spectatorStats && state.spectatorStats.length > 0) {
        const listStr = state.spectatorStats.map((sp) =>
          escapeHtml(sp.name) + (sp.prophetPts > 0 ? " (🔮 " + sp.prophetPts + ")" : "")
        ).join(", ");
        specEl.innerHTML = "👀 " + T("A assistir (fila):") + " " + listStr;
        specEl.classList.remove("hidden");
      } else if (state.spectators && state.spectators.length > 0) {
        specEl.innerHTML = "👀 " + T("A assistir (fila):") + " " + state.spectators.map(escapeHtml).join(", ");
        specEl.classList.remove("hidden");
      } else {
        specEl.classList.add("hidden");
      }
    }

    // 3b. Faixa de Contrato / Trunfo e Barra Chess.com
    renderContractStrip(state);
    renderTrumpWidget(state);
    renderEvalBar(state);

    // 4. Monte (escondido em 4J e 5J porque todas as 40 cartas estão nas mãos)
    const showMonte = state.phase !== "LOBBY" && !is4 && !is5;
    $("monte-widget").classList.toggle("hidden", !showMonte);
    $("monte-count").textContent = T("Monte: ") + state.monteRemaining;

    // 5. Painel Central (Pass / Auction / Trump / Call / Exchange / Trick)
    $("panel-auction").classList.toggle("hidden", state.phase !== "AUCTION");
    $("panel-trump").classList.toggle("hidden", state.phase !== "TRUMP" && state.phase !== "CALL");
    $("panel-exchange").classList.toggle("hidden", state.phase !== "EXCHANGE" && state.phase !== "PASS");
    const isTrickPhase = state.phase === "PLAY" || state.phase === "TRICK_END";
    $("panel-trick").classList.toggle("hidden", !isTrickPhase);
    $("panel-trick").classList.toggle("four-players", is4);
    $("panel-trick").classList.toggle("five-players", is5);
    if ($("trick-slot-top")) $("trick-slot-top").classList.toggle("hidden", !is4);
    if ($("trick-slot-top-left")) $("trick-slot-top-left").classList.toggle("hidden", !is5);
    if ($("trick-slot-top-right")) $("trick-slot-top-right").classList.toggle("hidden", !is5);

    if (state.phase === "PASS") renderPassPanel(state);
    else if (state.phase === "AUCTION") renderAuctionPanel(state);
    else if (state.phase === "CALL") renderCallPartnerPanel(state);
    else if (state.phase === "TRUMP") renderTrumpPanel(state);
    else if (state.phase === "EXCHANGE") renderExchangePanel(state);
    else if (isTrickPhase) renderTrickArena(state, rel);

    // 6. Minha zona, mão e barra de atalhos de teclado
    renderMyMeta(state);
    renderMyHand(state);
    renderKbHint(state);
    syncKbSelection();

    // 7. Chat da mesa (online) e Modal de fim de ronda / partida
    if (global.SuecaChat) global.SuecaChat.render(state);
    if (state.phase === "ROUND_END" || state.phase === "MATCH_END") {
      renderResolutionModal(state);
    } else {
      $("modal-round-end").classList.add("hidden");
    }
  }

  function lastAuctionActionFor(state, seat) {
    if (state.phase !== "AUCTION") return null;
    for (let i = state.auctionHistory.length - 1; i >= 0; i--) {
      if (state.auctionHistory[i].seat === seat) return state.auctionHistory[i];
    }
    return null;
  }

  function renderOpponent(container, state, seat) {
    const cfg = state.seats[seat];
    if (!cfg) return;
    const is4 = !!state.isClassic4;
    const is5 = !!state.isItaliana5;
    const isTurn = state.currentTurn === seat;
    const isApostador = !is4 && state.apostador === seat;
    const mySeatRef = is4 ? (E.JOGADORES_4.includes(state.viewerSeat) ? state.viewerSeat : "A") : state.viewerSeat;
    const isPartner = is4
      ? E.teamOf4(seat) === E.teamOf4(mySeatRef)
      : (is5 && state.partnerRevealed && state.revealedPartner === seat);
    const oppStyle = seatStyle(state, seat);
    container.className = "opponent-card" + (isTurn ? " active-turn" : "") + (isPartner ? " is-partner" : isApostador ? " is-apostador" : (oppStyle.frame ? " frame-" + oppStyle.frame : ""));

    const dealerHtml = state.dealer === seat ? T('<span class="dealer-badge" title="Dealer">D</span>') : "";
    let roleHtml = "";
    if (cfg.away) {
      roleHtml = T('<span class="role-tag defensor">Ausente</span>');
    } else if (is4) {
      roleHtml = isPartner
        ? '<span class="role-tag parceiro">🤝 ' + T("Parceiro") + "</span>"
        : '<span class="role-tag rival">' + T("Rival") + "</span>";
    } else if (is5 && state.apostador) {
      if (state.apostador === seat) roleHtml = T('<span class="role-tag apostador">Apostador</span>');
      else if (state.partnerRevealed && state.revealedPartner === seat) roleHtml = '<span class="role-tag parceiro">🤝 ' + T("Parceiro") + "</span>";
      else if (state.partnerRevealed || state.isSolo) roleHtml = T('<span class="role-tag defensor">Defesa</span>');
      else roleHtml = '<span class="role-tag misterio">🕵️ ?</span>';
    } else if (state.apostador) {
      roleHtml = state.apostador === seat
        ? T('<span class="role-tag apostador">Apostador</span>')
        : T('<span class="role-tag defensor">Defesa</span>');
    }

    const lastAct = lastAuctionActionFor(state, seat);
    const oppSkipped = state.phase === "AUCTION" && ((state.auctionSkipped && state.auctionSkipped[seat]) || (is5 && state.auctionPassed && state.auctionPassed[seat]));
    let bubbleHtml = "";
    if (oppSkipped) {
      bubbleHtml = T('<div class="bid-bubble pass">Fora do leilão</div>');
    } else if (lastAct) {
      if (lastAct.bid === null || lastAct.bid === undefined) {
        bubbleHtml = T('<div class="bid-bubble pass">Passou</div>');
      } else {
        const prVal = is5 ? E.premioItaliana(lastAct.bid) : E.premio(lastAct.bid);
        bubbleHtml = T('<div class="bid-bubble">Licitou ') + lastAct.bid + " (" + (is5 ? "×" + prVal : prVal + " pt" + (prVal > 1 ? "s" : "")) + ")</div>";
      }
    }

    const emote = UI.activeEmotes[seat];
    const emoteHtml = emote ? '<div class="emote-float">' + escapeHtml(emote.text) + "</div>" : "";

    let reconnectHtml = "";
    if (state.mode === "ONLINE_HOST" && !cfg.isBot && !cfg.connected) {
      reconnectHtml = '<button class="btn-danger btn-sm btn-replace-bot" data-seat="' + seat + T('" type="button" style="margin-top:4px;font-size:0.7rem;padding:3px 7px">Desligado · Por Bot</button>');
    }

    const scoreTxt = is4
      ? '<strong style="color:var(--gold-bright)">' + state.scores[seat] + "</strong>/" + state.meta + " " + T("jogos")
      : '<strong style="color:var(--gold-bright)">' + state.scores[seat] + "</strong>/" + state.meta + " pts";

    container.innerHTML =
      emoteHtml +
      '<div class="opp-top">' +
        '<div class="opp-name-wrap">' + dealerHtml + nameHtml(state, seat, "opp-name") + titleTagHtml(oppStyle.title, "opp-title") + "</div>" +
        roleHtml +
      "</div>" +
      '<div class="opp-bottom">' +
        "<span>" + scoreTxt + "</span>" +
        ((isTurn && clockHtml(state)) || '<span class="opp-fan" aria-hidden="true">' + "<i></i>".repeat(state.handCounts[seat] || 0) + "</span>") +
        "<span>" + state.tricksWon[seat] + (state.tricksWon[seat] === 1 ? T(" vaza") : T(" vazas")) + "</span>" +
      "</div>" +
      reconnectHtml +
      bubbleHtml;

    const repBtn = container.querySelector(".btn-replace-bot");
    if (repBtn) {
      repBtn.addEventListener("click", () => {
        UI.session.configureLobbySeat(seat, true, "HA-P2-DAG");
      });
    }
  }

  function renderContractStrip(state) {
    const strip = $("contract-strip");
    if (state.isItaliana5) {
      if (!state.apostador) {
        strip.classList.add("hidden");
        return;
      }
      strip.classList.remove("hidden");
      const parts = [];
      parts.push('<span class="contract-item">🎭 ' + styledSeat(state, state.apostador, { short: true, compact: true }) + ': <strong style="color:var(--gold-bright)">' + state.aposta + "</strong> (×" + (state.premio || 1) + ")</span>");
      if (state.partnerCard) {
        parts.push('<span class="contract-item">' + T("Chama:") + ' <strong style="color:#ffe46b">' + E.formatCardText(state.partnerCard) + "</strong></span>");
      }
      if (state.isSolo) {
        parts.push('<span class="contract-item" style="color:#ff8f9b">🔥 <strong>1 vs 4</strong></span>');
      } else if (state.partnerRevealed && state.revealedPartner) {
        parts.push('<span class="contract-item" style="color:#7ef2ad">🤝 ' + T("Parceiro:") + " <strong>" + styledSeat(state, state.revealedPartner, { short: true, compact: true }) + "</strong></span>");
      } else if (state.partnerCard) {
        parts.push('<span class="contract-item" style="color:#c8a4ff">🕵️ ' + T("Parceiro secreto") + "</span>");
      }
      if (state.phase === "PLAY" || state.phase === "TRICK_END") {
        parts.push('<span class="contract-item">' + T("Vaza ") + state.trickNumber + "/8</span>");
        if (state.visibleTrickPoints !== null) {
          parts.push('<span class="contract-item" style="color:#7ef2ad">' + T("Pts ataque:") + " <strong>" + state.visibleTrickPoints + "</strong></span>");
        }
      }
      strip.innerHTML = parts.join("");
      return;
    }
    if (state.isClassic4) {
      strip.classList.remove("hidden");
      const s = state.trump ? E.SUIT_INFO[state.trump] : null;
      const parts = [];
      parts.push('<span class="contract-item">🤝 <strong>' + T("Sueca Clássica") + "</strong></span>");
      if (s) {
        parts.push('<span class="contract-item">' + T("Trunfo:") + ' <span class="trump-pill suit-' + state.trump + '">' + L.suitSvg(state.trump) + T(s.name) + (state.trumpCard ? " (" + E.formatCardText(state.trumpCard) + ")" : "") + "</span></span>");
      }
      parts.push('<span class="contract-item">' + T("Vaza ") + state.trickNumber + "/10</span>");
      if (state.visibleTeamPoints) {
        const myTeam = E.teamOf4(E.JOGADORES_4.includes(state.viewerSeat) ? state.viewerSeat : "A");
        const oppTeam = myTeam === "AC" ? "BD" : "AC";
        parts.push('<span class="contract-item" style="color:#7ef2ad">' + T("Nós:") + " <strong>" + state.visibleTeamPoints[myTeam] + "</strong> · " + T("Rivais:") + " <strong>" + state.visibleTeamPoints[oppTeam] + "</strong></span>");
      }
      strip.innerHTML = parts.join("");
      return;
    }
    if (!state.apostador) {
      strip.classList.add("hidden");
      return;
    }
    strip.classList.remove("hidden");

    const parts = [];
    parts.push('<span class="contract-item">' + styledSeat(state, state.apostador, { short: true, compact: true }) + ": <strong style=\"color:var(--gold-bright)\">" + state.aposta + "</strong> (" + state.premio + " pt" + (state.premio > 1 ? "s" : "") + (state.raisedFrom ? T(", subiu de ") + state.raisedFrom : "") + ")</span>");

    const playing = state.phase === "PLAY" || state.phase === "TRICK_END";
    if (state.arcadeMod && state.arcadeMod.id === "NO_TRUMP" && !playing) {
      parts.push('<span class="contract-item">🚫 <strong>' + T("Sem Trunfo (+1 pt)") + "</strong></span>");
    } else if (state.trump && !playing) { // durante as vazas está na carta do trunfo
      const s = E.SUIT_INFO[state.trump];
      parts.push(T('<span class="contract-item">Trunfo: <span class="trump-pill suit-') + state.trump + '">' + L.suitSvg(state.trump) + T(s.name) + "</span></span>");
    }

    if (playing) {
      const dblLast = state.trickNumber === 10 && state.arcadeMod && state.arcadeMod.id === "DOUBLE_LAST_TRICK";
      parts.push('<span class="contract-item"' + (dblLast ? ' style="color:var(--gold-bright);font-weight:700"' : "") + ">" + (dblLast ? "⚡ " : "") + T("Vaza ") + state.trickNumber + "/10" + (dblLast ? " (2×)" : "") + "</span>");
      if (state.visibleTrickPoints !== null) {
        parts.push(T('<span class="contract-item" style="color:#7ef2ad">Pts vazas: <strong>') + state.visibleTrickPoints + "</strong></span>");
      }
    }

    strip.innerHTML = parts.join("");
  }

  function renderEvalBar(state) {
    const wrap = $("eval-bar-wrap");
    if (!wrap) return;
    const ev = state && state.liveEval;
    const allowed = !!ev && (state.isSpectator || (state.mode === "LOCAL" && UI.evalBarOn));
    wrap.classList.toggle("hidden", !allowed);
    if (!allowed) return;
    const pct = Math.max(2, Math.min(98, ev.pct));
    const fill = $("eval-bar-fill");
    const topEl = $("eval-bar-top");
    const botEl = $("eval-bar-bot");
    if (fill) fill.style.height = pct + "%";
    if (topEl) topEl.textContent = pct < 50 ? (100 - pct) + "%" : "";
    if (botEl) botEl.textContent = pct >= 50 ? pct + "%" : "";
    wrap.title = T("Barra de avaliação ao vivo — Apostador: ") + pct + "% (" + T("esperado") + " ~" + ev.expected + " vs " + ev.aposta + ")";
  }

  function renderTrumpWidget(state) {
    const widget = $("trump-widget");
    const isNoTrump = state.arcadeMod && state.arcadeMod.id === "NO_TRUMP";
    const show = (!!state.trump || isNoTrump) && (
      state.phase === "PLAY" ||
      state.phase === "TRICK_END" ||
      (state.arcadeMod && (state.arcadeMod.id === "BLIND_TRUMP" || isNoTrump))
    );
    widget.classList.toggle("hidden", !show);
    const key = isNoTrump ? "NO_TRUMP" : state.trump;
    if (!show || widget.dataset.suit === key) return;
    widget.dataset.suit = key;
    if (isNoTrump) {
      widget.innerHTML =
        '<div class="pcard is-trump no-trump-card" role="img" aria-label="' + T("Sem Trunfo") + '">🚫</div>' +
        '<span class="monte-label">' + T("Sem Trunfo") + "</span>";
      return;
    }
    widget.innerHTML =
      '<div class="pcard is-trump suit-' + state.trump + T('" role="img" aria-label="Trunfo: ') + T(E.SUIT_INFO[state.trump].name) + '">' +
        L.suitSvg(state.trump) + T('</div><span class="monte-label">Trunfo</span>');
  }

  // --- Painel de Leilão ---

  function renderAuctionPanel(state) {
    const panel = $("panel-auction");
    const is5 = !!state.isItaliana5;
    const myTurn = state.currentTurn === state.viewerSeat;
    const iSkipped = !!((state.auctionSkipped && state.auctionSkipped[state.viewerSeat]) || (is5 && state.auctionPassed && state.auctionPassed[state.viewerSeat]));
    const banned = !!(state.auctionBanned && state.auctionBanned[state.viewerSeat]);
    const minBid = state.minBid;
    const curBid = state.currentBid;
    const curLeader = state.currentLeader;
    const prBadge = (b) => is5 ? "×" + E.premioItaliana(b) : E.premio(b) + " pt" + (E.premio(b) > 1 ? "s" : "");

    const trail = state.auctionHistory.slice(-6).map((h) => {
      const name = shortName(state, h.seat).split(" ")[0];
      return h.bid === null
        ? '<span class="trail-pill">' + escapeHtml(name) + T(": Passou</span>")
        : '<span class="trail-pill bid">' + escapeHtml(name) + ": " + h.bid + "</span>";
    }).join("");

    const statusHtml =
      '<div class="auction-status-box">' +
        '<span>' + (curBid ? T("Aposta atual: <strong style=\"color:var(--gold-bright)\">") + curBid + "</strong> (" + styledSeat(state, curLeader, { short: true, compact: true }) + ")" : T("Se ninguém apostar, ") + (state.dealer === state.viewerSeat ? T("<strong>jogas tu</strong>") : T("joga <strong>") + styledSeat(state, state.dealer, { short: true, compact: true }) + "</strong>") + T(" a ") + minBid) + "</span>" +
        '<span class="pill-badge">' + prBadge(curBid || minBid) + "</span>" +
      "</div>";

    if (!myTurn || iSkipped) {
      const skipControlHtml = state.isSpectator
        ? ""
        : banned
        ? T('<div class="skip-active-bar"><span>Faltaste a 4 apostas seguidas: voltas a apostar na próxima ronda</span></div>')
        : is5 && state.auctionPassed && state.auctionPassed[state.viewerSeat]
        ? '<div class="skip-active-bar"><span>' + T("Passaste — fora do leilão desta ronda") + "</span></div>"
        : iSkipped
        ? T('<div class="skip-active-bar"><span>A passar até ao fim do leilão</span><button type="button" class="btn-ghost btn-sm" id="btn-auction-cancel-skip">Voltar</button></div>')
        : T('<button type="button" class="btn-ghost btn-skip-auction" id="btn-auction-pass-all">Passar até ao fim do leilão</button>');

      panel.innerHTML =
        T('<div class="panel-title-row"><h3 class="panel-title">Leilão em curso</h3><span class="pill-badge">Vez de ') + styledSeat(state, state.currentTurn, { short: true, compact: true }) + "</span></div>" +
        statusHtml +
        (trail ? '<div class="auction-trail">' + trail + "</div>" : "") +
        skipControlHtml;

      const passAllBtn = $("btn-auction-pass-all");
      if (passAllBtn) {
        passAllBtn.addEventListener("click", () => {
          sendGuardedAction({ kind: "PASS_ALL" });
        });
      }
      const cancelSkipBtn = $("btn-auction-cancel-skip");
      if (cancelSkipBtn) {
        cancelSkipBtn.addEventListener("click", () => {
          sendGuardedAction({ kind: "CANCEL_PASS_ALL" });
        });
      }
      return;
    }

    const draft = Math.max(minBid, Math.min(E.APOSTA_MAX, UI.draftBid));
    UI.draftBid = draft;
    const draftPremio = is5 ? E.premioItaliana(draft) : E.premio(draft);
    const curPremio = curBid !== null ? (is5 ? E.premioItaliana(curBid) : E.premio(curBid)) : null;
    const crossedTier = curPremio !== null && draftPremio > curPremio;
    const nextTierBid = is5 ? [75, 90, 105].find((x) => x > minBid) : E.LIMIARES.find((x) => x > minBid);

    const quickBtns = [];
    quickBtns.push({ label: T("Mín ") + minBid, val: minBid });
    if (minBid + 2 <= E.APOSTA_MAX) quickBtns.push({ label: "+2 (" + (minBid + 2) + ")", val: minBid + 2 });
    if (minBid + 5 <= E.APOSTA_MAX) quickBtns.push({ label: "+5 (" + (minBid + 5) + ")", val: minBid + 5 });
    if (nextTierBid && nextTierBid !== minBid) {
      quickBtns.push({ label: nextTierBid + " (" + prBadge(nextTierBid) + ")", val: nextTierBid });
    }

    panel.innerHTML =
      '<div class="panel-title-row"><h3 class="panel-title">' + (is5 ? "🎭 " + T("Leilão Italiano (60+)") : T("A tua vez no leilão")) + '</h3><span class="turn-pill">' + T("Licita ou Passa") + "</span></div>" +
      statusHtml +
      (trail ? '<div class="auction-trail">' + trail + "</div>" : "") +
      '<div class="bid-stepper-row">' +
        '<button type="button" class="step-btn" id="btn-bid-minus">−</button>' +
        '<div class="bid-value-display">' +
          '<div class="bid-big-num" id="bid-num-label">' + draft + "</div>" +
          '<div class="bid-tier-sub' + (crossedTier ? " tier-jump" : "") + '" id="bid-tier-label">' +
            (is5 ? T("Multiplicador: ×") + draftPremio + " (+" + (draftPremio * 2) + "/+" + draftPremio + ")" : T("Prémio: ") + draftPremio + " pt" + (draftPremio > 1 ? "s" : "")) + (crossedTier ? T(" · Novo escalão!") : "") +
          "</div>" +
        "</div>" +
        '<button type="button" class="step-btn" id="btn-bid-plus">+</button>' +
      "</div>" +
      '<input type="range" id="bid-slider" min="' + minBid + '" max="' + E.APOSTA_MAX + '" value="' + draft + '" />' +
      '<div class="quick-bids">' +
        quickBtns.map((q) => '<button type="button" class="chip-btn quick-bid-btn" data-val="' + q.val + '">' + q.label + "</button>").join("") +
      "</div>" +
      '<div class="auction-cta-row">' +
        T('<button type="button" class="btn-secondary" id="btn-auction-pass">Passar</button>') +
        T('<button type="button" class="btn-primary" id="btn-auction-bid">Licitar ') + draft + "</button>" +
      "</div>" +
      (is5 ? "" : T('<button type="button" class="btn-ghost btn-skip-auction" id="btn-auction-pass-all">Passar até ao fim do leilão</button>'));

    const syncDraft = (val) => {
      const clamped = Math.max(minBid, Math.min(E.APOSTA_MAX, val));
      UI.draftBid = clamped;
      const pr = is5 ? E.premioItaliana(clamped) : E.premio(clamped);
      const jump = curPremio !== null && pr > curPremio;
      $("bid-num-label").textContent = clamped;
      const tLbl = $("bid-tier-label");
      tLbl.textContent = (is5 ? T("Multiplicador: ×") + pr + " (+" + (pr * 2) + "/+" + pr + ")" : T("Prémio: ") + pr + " pt" + (pr > 1 ? "s" : "")) + (jump ? T(" · Novo escalão!") : "");
      tLbl.className = "bid-tier-sub" + (jump ? " tier-jump" : "");
      $("bid-slider").value = clamped;
      $("btn-auction-bid").textContent = T("Licitar ") + clamped;
    };
    UI.stepAuctionBid = (delta) => {
      if (!UI.state || UI.state.phase !== "AUCTION" || UI.state.currentTurn !== UI.state.viewerSeat) return;
      syncDraft(UI.draftBid + delta);
      SFX.select(delta > 0);
    };

    $("btn-bid-minus").addEventListener("click", () => syncDraft(UI.draftBid - 1));
    $("btn-bid-plus").addEventListener("click", () => syncDraft(UI.draftBid + 1));
    $("bid-slider").addEventListener("input", (e) => syncDraft(parseInt(e.target.value, 10)));
    panel.querySelectorAll(".quick-bid-btn").forEach((b) => {
      b.addEventListener("click", () => syncDraft(parseInt(b.dataset.val, 10)));
    });
    $("btn-auction-pass").addEventListener("click", () => {
      sendGuardedAction({ kind: "PASS" });
    });
    $("btn-auction-bid").addEventListener("click", () => {
      sendGuardedAction({ kind: "BID", bid: UI.draftBid });
    });
    const paBtn = $("btn-auction-pass-all");
    if (paBtn) {
      paBtn.addEventListener("click", () => {
        sendGuardedAction({ kind: "PASS_ALL" });
      });
    }
  }

  // --- Painel de Trunfo + Carta Parceira (Sueca Italiana 5J) ---

  function renderCallPartnerPanel(state) {
    const panel = $("panel-trump");
    const isMine = state.apostador === state.viewerSeat && !state.isSpectator;
    if (!isMine) {
      panel.innerHTML =
        '<div class="panel-title-row"><h3 class="panel-title">🎭 ' + T("Trunfo & Parceiro Secreto") + "</h3></div>" +
        '<p class="pane-intro" style="text-align:center"><strong>' + styledSeat(state, state.apostador) + T("</strong> venceu o leilão a <strong>") + state.aposta + "</strong> " + T("e está a escolher o trunfo e a carta do parceiro...") + "</p>";
      return;
    }

    const handSet = new Set(state.myHand || []);
    const counts = { C: 0, E: 0, O: 0, P: 0 };
    for (const c of state.myHand || []) counts[c[1]] += 1;

    const chosenCard = UI.callCardRank + UI.callCardSuit;
    const isSolo = handSet.has(chosenCard);
    const trumpInfo = E.SUIT_INFO[UI.callSuit];

    panel.innerHTML =
      '<div class="panel-title-row"><h3 class="panel-title">🎭 ' + T("Trunfo & Parceiro Secreto") + '</h3><span class="pill-badge">' + T("Aposta ") + state.aposta + "</span></div>" +
      '<div class="call-section">' +
        '<div class="call-label">1. ' + T("Escolhe o Trunfo") + "</div>" +
        '<div class="call-suit-row">' +
          E.NAIPES.map((n) => {
            const s = E.SUIT_INFO[n];
            return '<button type="button" class="chip-btn suit-' + n + (UI.callSuit === n ? " active" : "") + '" data-call-trump="' + n + '">' + L.suitSvg(n) + " " + counts[n] + "</button>";
          }).join("") +
        "</div>" +
      "</div>" +
      '<div class="call-section">' +
        '<div class="call-label">2. ' + T("Carta do Parceiro (só se revela quando cair na mesa!)") + "</div>" +
        '<div class="call-suit-row">' +
          E.NAIPES.map((n) => {
            return '<button type="button" class="chip-btn suit-' + n + (UI.callCardSuit === n ? " active" : "") + '" data-call-csuit="' + n + '">' + L.suitSvg(n) + " " + T(E.SUIT_INFO[n].name).slice(0, 3) + "</button>";
          }).join("") +
        "</div>" +
        '<div class="call-rank-grid">' +
          E.ORDEM.map((r) => {
            const c = r + UI.callCardSuit;
            const inH = handSet.has(c);
            return '<button type="button" class="chip-btn call-rank-btn' + (UI.callCardRank === r ? " active" : "") + (inH ? " in-hand" : "") + '" data-call-rank="' + r + '"' + (inH ? ' title="' + T("Tens esta carta na mão (1 vs 4)") + '"' : "") + ">" + r + (inH ? "•" : "") + "</button>";
          }).join("") +
        "</div>" +
      "</div>" +
      (isSolo
        ? '<div class="call-solo-warn">🔥 ' + T("Tens esta carta na mão — vais jogar 1 vs 4 sozinho (prémio a dobrar)!") + "</div>"
        : "") +
      '<button type="button" class="btn-primary btn-lg call-confirm-btn" id="btn-confirm-call">' +
        T("Confirmar: Trunfo ") + trumpInfo.symbol + " · " + T("Parceiro ") + E.formatCardText(chosenCard) +
      "</button>";

    panel.querySelectorAll("[data-call-trump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        UI.callSuit = btn.dataset.callTrump;
        UI.callCardSuit = UI.callSuit;
        // Sugere automaticamente a carta mais forte que falta nesse naipe
        const bestMissing = E.ORDEM.find((r) => !handSet.has(r + UI.callCardSuit));
        if (bestMissing) UI.callCardRank = bestMissing;
        renderCallPartnerPanel(state);
      });
    });
    panel.querySelectorAll("[data-call-csuit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        UI.callCardSuit = btn.dataset.callCsuit;
        renderCallPartnerPanel(state);
      });
    });
    panel.querySelectorAll("[data-call-rank]").forEach((btn) => {
      btn.addEventListener("click", () => {
        UI.callCardRank = btn.dataset.callRank;
        renderCallPartnerPanel(state);
      });
    });
    $("btn-confirm-call").addEventListener("click", () => {
      sendGuardedAction({ kind: "CALL_PARTNER", suit: UI.callSuit, card: UI.callCardRank + UI.callCardSuit });
    });
  }

  // --- Painel de Trunfo ---

  function renderTrumpPanel(state) {
    const panel = $("panel-trump");
    const isMine = state.apostador === state.viewerSeat;

    if (!isMine) {
      panel.innerHTML =
        T('<div class="panel-title-row"><h3 class="panel-title">Escolha de Trunfo</h3></div>') +
        '<p class="pane-intro" style="text-align:center"><strong>' + styledSeat(state, state.apostador) + T("</strong> venceu o leilão a <strong>") + state.aposta + T("</strong> e está a anunciar o trunfo...</p>");
      return;
    }

    const counts = { C: 0, E: 0, O: 0, P: 0 };
    for (const c of state.myHand) counts[c[1]] += 1;

    const options = state.raiseOptions || [];
    if (!options.includes(UI.raiseTo)) UI.raiseTo = null;
    const ptsText = (b) => E.premio(b) + " pt" + (E.premio(b) > 1 ? "s" : "");
    const badgeText = () => T("Aposta ") + (UI.raiseTo || state.aposta) + " (" + ptsText(UI.raiseTo || state.aposta) + ")";
    const raiseHtml = options.length === 0 ? "" :
      '<div class="raise-box">' +
        T('<p class="pane-intro"><strong>Ganhaste com ') + state.aposta + T(".</strong> Queres subir?</p>") +
        '<div class="raise-row">' +
          T('<button type="button" class="step-btn" id="btn-raise-down" aria-label="Baixar um escalão">−</button>') +
          '<div class="raise-value" id="raise-value" aria-live="polite"></div>' +
          T('<button type="button" class="step-btn" id="btn-raise-up" aria-label="Subir um escalão">+</button>') +
        "</div>" +
      "</div>";

    panel.innerHTML =
      T('<div class="panel-title-row"><h3 class="panel-title">Escolhe o Trunfo</h3><span class="pill-badge" id="trump-bid-badge"></span></div>') +
      raiseHtml +
      '<p class="pane-intro" style="font-size:0.82rem">' + (raiseHtml ? T("Escolher o trunfo fecha a aposta:") : T("Anuncia o trunfo antes de trocar cartas com o monte:")) + "</p>" +
      '<div class="trump-grid">' +
        E.NAIPES.map((n) => {
          const s = E.SUIT_INFO[n];
          return (
            '<button type="button" class="trump-btn suit-' + n + '" data-suit="' + n + '">' +
              "<span>" + L.suitSvg(n) + T(s.name) + "</span>" +
              '<span class="suit-count">' + counts[n] + T(" cartas</span>") +
            "</button>"
          );
        }).join("") +
      "</div>";

    const syncRaise = () => {
      $("trump-bid-badge").textContent = badgeText();
      if (!raiseHtml) return;
      const bid = UI.raiseTo || state.aposta;
      $("raise-value").innerHTML = "<strong>" + bid + "</strong> " + (UI.raiseTo ? T("vale ") + ptsText(bid) : T("sem subir, ") + ptsText(bid));
      $("raise-value").classList.toggle("raised", !!UI.raiseTo);
      $("btn-raise-down").disabled = !UI.raiseTo;
      $("btn-raise-up").disabled = UI.raiseTo === options[options.length - 1];
    };
    syncRaise();
    if (raiseHtml) {
      const step = (dir) => {
        const i = options.indexOf(UI.raiseTo) + dir; // -1 = ficar com a aposta do leilão
        UI.raiseTo = i < 0 ? null : options[Math.min(i, options.length - 1)];
        syncRaise();
      };
      $("btn-raise-down").addEventListener("click", () => step(-1));
      $("btn-raise-up").addEventListener("click", () => step(1));
    }

    panel.querySelectorAll(".trump-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const action = { kind: "TRUMP", suit: btn.dataset.suit };
        if (UI.raiseTo) action.raiseTo = UI.raiseTo;
        sendGuardedAction(action);
      });
    });
    syncKbSelection();
  }

  // --- Painel de Passe à Direita (Modo Arcade) ---

  function renderPassPanel(state) {
    const panel = $("panel-exchange");
    const me = state.viewerSeat;
    if (state.isSpectator || !E.JOGADORES.includes(me)) {
      panel.innerHTML =
        '<div class="panel-title-row"><h3 class="panel-title">🔄 ' + T("Passe à Direita") + "</h3></div>" +
        '<p class="pane-intro" style="text-align:center">' + T("Os jogadores estão a escolher 2 cartas para passar à direita...") + "</p>";
      return;
    }
    const rightSeat = E.seguinte(me);
    if (state.myPassDone) {
      panel.innerHTML =
        '<div class="panel-title-row"><h3 class="panel-title">🔄 ' + T("Passe à Direita") + '</h3><span class="pill-badge">✅ ' + T("Escolhido") + "</span></div>" +
        '<p class="pane-intro" style="text-align:center">' + T("A aguardar que os outros jogadores escolham as 2 cartas...") + "</p>";
      return;
    }
    const k = UI.selectedDiscards.size;
    panel.innerHTML =
      '<div class="panel-title-row"><h3 class="panel-title">🔄 ' + T("Passe à Direita") + '</h3><span class="pill-badge">' + k + "/2</span></div>" +
      '<p class="pane-intro" style="font-size:0.82rem">' + T("Toca em 2 cartas da tua mão para passar a ") + "<strong>" + styledSeat(state, rightSeat, { short: true, compact: true }) + "</strong>.</p>" +
      '<div class="auction-cta-row">' +
        '<button type="button" class="btn-primary" id="btn-confirm-pass"' + (k !== 2 ? " disabled" : "") + ">" + T("Passar 2 cartas →") + "</button>" +
      "</div>";

    $("btn-confirm-pass").addEventListener("click", () => {
      if (UI.selectedDiscards.size !== 2) return;
      const list = Array.from(UI.selectedDiscards);
      UI.selectedDiscards.clear();
      sendGuardedAction({ kind: "PASS_CARDS", cards: list });
    });
  }

  // --- Painel de Trocas ---

  function renderExchangePanel(state) {
    const panel = $("panel-exchange");
    const isMine = state.apostador === state.viewerSeat;

    if (!isMine) {
      panel.innerHTML =
        T('<div class="panel-title-row"><h3 class="panel-title">Troca com o Monte</h3></div>') +
        '<p class="pane-intro" style="text-align:center"><strong>' + styledSeat(state, state.apostador) + T("</strong> está a decidir quantas cartas trocar (0 a 3)...</p>");
      return;
    }

    const k = UI.selectedDiscards.size;
    panel.innerHTML =
      T('<div class="panel-title-row"><h3 class="panel-title">Trocar com o Monte</h3><span class="pill-badge">') + k + T("/3 selecionadas</span></div>") +
      T('<p class="pane-intro" style="font-size:0.82rem">Toca nas cartas da tua mão que queres descartar (ficam fora do jogo) e compra igual número do topo do monte.</p>') +
      '<div class="auction-cta-row">' +
        T('<button type="button" class="btn-secondary" id="btn-go-hand">Ir de Mão (0)</button>') +
        '<button type="button" class="btn-primary" id="btn-confirm-exchange"' + (k === 0 ? " disabled" : "") + T(">Trocar ") + k + T(" carta") + (k === 1 ? "" : "s") + "</button>" +
      "</div>";

    $("btn-go-hand").addEventListener("click", () => {
      UI.selectedDiscards.clear();
      sendGuardedAction({ kind: "EXCHANGE", discards: [] });
    });
    $("btn-confirm-exchange").addEventListener("click", () => {
      const list = Array.from(UI.selectedDiscards);
      UI.selectedDiscards.clear();
      sendGuardedAction({ kind: "EXCHANGE", discards: list });
    });
  }

  // --- Arena das Vazas ---

  const TRICK_FX_PARTICLES = {
    raio: ["⚡", "⚡", "✨", "⚡"],
    fogo: ["🔥", "🔥", "💥", "🔥"],
    gelo: ["❄️", "❄️", "💎", "❄️"],
    nuggets: ["🍗", "🍗", "✨", "🍗"],
  };

  function renderTrickArena(state, rel) {
    const slots = {
      [rel.left]: $("trick-slot-left"),
      [rel.right]: $("trick-slot-right"),
      [rel.bottom]: $("trick-slot-bottom"),
    };
    if (state.isClassic4 && rel.top && $("trick-slot-top")) {
      slots[rel.top] = $("trick-slot-top");
    }
    if (state.isItaliana5) {
      if (rel.topLeft && $("trick-slot-top-left")) slots[rel.topLeft] = $("trick-slot-top-left");
      if (rel.topRight && $("trick-slot-top-right")) slots[rel.topRight] = $("trick-slot-top-right");
    }
    for (const key in slots) if (slots[key]) slots[key].innerHTML = "";
    const sideOf = { [rel.left]: "left", [rel.right]: "right", [rel.bottom]: "bottom" };
    if (rel.top) sideOf[rel.top] = "left";
    if (rel.topLeft) sideOf[rel.topLeft] = "left";
    if (rel.topRight) sideOf[rel.topRight] = "right";
    const onTable = new Set(state.currentTrick.map((p) => p.card));

    const winnerSeat = state.phase === "TRICK_END" && state.lastTrick ? state.lastTrick.winner : null;
    for (const play of state.currentTrick) {
      const slot = slots[play.seat];
      if (!slot) continue;
      const isWinner = winnerSeat === play.seat;
      let fxHtml = "";
      if (isWinner) {
        const fx = seatStyle(state, play.seat).trickFx;
        if (fx && fx !== "nenhum" && TRICK_FX_PARTICLES[fx]) {
          fxHtml = '<div class="trick-fx-burst fx-' + fx + '" aria-hidden="true">' +
            TRICK_FX_PARTICLES[fx].map((em) => "<span>" + em + "</span>").join("") +
          "</div>";
        }
      }
      slot.innerHTML = buildCardHtml(play.card, {
        isTrump: play.card[1] === state.trump,
        goldenSeven: !!(state.arcadeMod && state.arcadeMod.id === "GOLDEN_SEVEN" && state.trump && play.card === "7" + state.trump),
        trickCard: true,
        enterFrom: UI.shownTrickCards.has(play.card) ? null : sideOf[play.seat],
        winnerGlow: isWinner,
      }) + fxHtml;
    }

    UI.shownTrickCards = onTable;

    const banner = $("trick-banner");
    if (state.phase === "TRICK_END" && winnerSeat) {
      banner.innerHTML = escapeHtml(T("Vaza para ")) + styledSeat(state, winnerSeat, { short: true, compact: true }) + "!";
      banner.classList.remove("hidden");
    } else {
      banner.classList.add("hidden");
    }
  }

  // --- Minha Barra e Mão ---

  function renderMyMeta(state) {
    const is4 = !!state.isClassic4;
    const is5 = !!state.isItaliana5;
    const validSeats = is5 ? E.JOGADORES_5 : is4 ? E.JOGADORES_4 : E.JOGADORES;
    const me = validSeats.includes(state.viewerSeat) ? state.viewerSeat : "A";
    const isTurn = !state.isSpectator && state.currentTurn === me;
    const dealerHtml = state.dealer === me ? T('<span class="dealer-badge" title="Dealer">D</span>') : "";

    let roleHtml = "";
    if (is4) {
      roleHtml = '<span class="role-tag parceiro">🤝 ' + T("Equipa ") + (E.teamOf4(me) === "AC" ? "1" : "2") + "</span>";
    } else if (is5 && state.apostador) {
      if (state.apostador === me) {
        roleHtml = T('<span class="role-tag apostador">Apostador</span>');
      } else if (state.iAmSecretPartner && !state.partnerRevealed) {
        roleHtml = '<span class="role-tag secreto">🤫 ' + T("Parceiro Secreto") + "</span>";
      } else if (state.partnerRevealed && state.revealedPartner === me) {
        roleHtml = '<span class="role-tag parceiro">🤝 ' + T("Parceiro") + "</span>";
      } else {
        roleHtml = T('<span class="role-tag defensor">Defesa</span>');
      }
    } else if (state.apostador) {
      roleHtml = state.apostador === me
        ? T('<span class="role-tag apostador">Apostador</span>')
        : T('<span class="role-tag defensor">Defesa</span>');
    }

    let turnHtml = "";
    if (isTurn) {
      const label =
        state.phase === "AUCTION" ? T("Tua vez no leilão") :
        state.phase === "CALL" ? T("Escolhe trunfo e parceiro") :
        state.phase === "TRUMP" ? T("Escolhe o trunfo") :
        state.phase === "EXCHANGE" ? T("Troca cartas") :
        T("A tua vez de jogar!");
      const clock = clockHtml(state);
      turnHtml = '<span class="turn-pill">' + (clock ? T("A tua vez ") + clock : label) + "</span>";
    }
    if (!state.isSpectator && state.seats[me] && state.seats[me].away) {
      turnHtml = T('<span class="away-pill">O bot está a jogar por ti <button type="button" class="btn-primary btn-sm" data-come-back>Voltar a jogar</button></span>');
    }

    const unitLabel = is4 ? " " + T("jogos") : " pts";
    const discardsHtml =
      !is4 && !state.isSpectator && state.myDiscards && state.myDiscards.length > 0
        ? T('<span class="discards-pill" title="Só tu vês os teus descartes">Descartes: ') + state.myDiscards.map(E.formatCardText).join(" ") + "</span>"
        : '<span style="color:var(--text-muted);font-size:0.78rem">' + (state.isSpectator ? (state.handCounts[me] || 0) + " 🃏 · " : "") + state.tricksWon[me] + T(" vazas · <strong>") + state.scores[me] + "</strong>/" + state.meta + unitLabel + "</span>";

    const emote = UI.activeEmotes[me];
    const emoteHtml = emote ? '<span class="emote-float" style="position:static">' + escapeHtml(emote.text) + "</span>" : "";

    const myStyle = seatStyle(state, me);
    const myRow = $("my-meta-row");
    myRow.className = "player-meta-row" + (!is4 && state.apostador === me ? " is-apostador" : (myStyle.frame ? " frame-" + myStyle.frame : ""));
    myRow.innerHTML =
      '<div class="my-name-group">' + dealerHtml + "<strong>" + styledSeat(state, me) + "</strong>" + titleTagHtml(myStyle.title) + roleHtml + turnHtml + emoteHtml + "</div>" +
      discardsHtml;
  }

  function renderMyHand(state) {
    const tray = $("my-hand");
    if (state.isSpectator) {
      tray.innerHTML = "";
      tray.classList.add("hidden");
      return;
    }
    tray.classList.remove("hidden");
    const handSortMode = (L && L.prefs && L.prefs.handSort) || "alternado";
    const cards = E.sortHand(state.myHand || [], state.trump, handSortMode);
    const isMyPlayTurn = state.phase === "PLAY" && state.currentTurn === state.viewerSeat;
    const isMyExchange = state.phase === "EXCHANGE" && state.apostador === state.viewerSeat;
    const isMyPass = state.phase === "PASS" && !state.isSpectator && !state.myPassDone;
    const isGoldenSevenMod = !!(state.arcadeMod && state.arcadeMod.id === "GOLDEN_SEVEN");
    const legalSet = new Set(state.legalCards || []);
    const drawnSet = new Set(state.myDrawnCards || []);

    // QoL: jogar automaticamente quando só há 1 carta legal na mão (ex.: 10.ª vaza ou única do naipe)
    if (UI.autoSingle && isMyPlayTurn && state.legalCards && state.legalCards.length === 1) {
      const onlyCard = state.legalCards[0];
      const aKey = state.roundNumber + "-" + state.trickNumber + "-" + onlyCard;
      if (UI.autoPlayKey !== aKey) {
        UI.autoPlayKey = aKey;
        clearTimeout(UI.autoPlayTimer);
        UI.autoPlayTimer = setTimeout(() => {
          if (
            UI.state &&
            UI.state.phase === "PLAY" &&
            UI.state.currentTurn === UI.state.viewerSeat &&
            UI.state.legalCards &&
            UI.state.legalCards.length === 1 &&
            UI.state.legalCards[0] === onlyCard
          ) {
            sendGuardedAction({ kind: "PLAY_CARD", card: onlyCard });
          }
        }, 420);
      }
    } else {
      clearTimeout(UI.autoPlayTimer);
      UI.autoPlayKey = "";
    }

    // No telemóvel (<= 520px) com > 6 cartas, usar 2 filas de 5 para toque ergonómico sem erros!
    const w = window.innerWidth;
    const useTwoRows = w <= 520 && cards.length > 6;
    tray.classList.toggle("two-rows", useTwoRows);

    const key = JSON.stringify([
      cards, isMyPlayTurn, isMyExchange, isMyPass, isGoldenSevenMod, state.legalCards, state.myDrawnCards, state.trump,
      Array.from(UI.selectedDiscards), w, state.roundNumber, L && L.prefs && L.prefs.holoStyle, L && L.prefs && L.prefs.holoAll, handSortMode,
    ]);
    if (key === UI.handKey && tray.childElementCount === cards.length) return;
    UI.handKey = key;

    let overlap = -10;
    if (!useTwoRows) {
      if (cards.length >= 8) overlap = w < 640 ? -20 : -14;
      else if (cards.length >= 5) overlap = w < 420 ? -8 : -6;
      else overlap = 6;
    }
    tray.style.setProperty("--overlap", overlap + "px");

    tray.innerHTML = cards.map((card) => {
      const canClick = isMyPass || isMyExchange || (isMyPlayTurn && legalSet.has(card));
      const disabled = isMyPlayTurn && !legalSet.has(card);
      return buildCardHtml(card, {
        isTrump: state.trump && card[1] === state.trump,
        goldenSeven: isGoldenSevenMod && state.trump && card === "7" + state.trump,
        playable: canClick,
        disabled,
        selectedDiscard: (isMyExchange || isMyPass) && UI.selectedDiscards.has(card),
        passTag: isMyPass,
        drawnNew: drawnSet.has(card),
      });
    }).join("");

    // Leque: as cartas das pontas ficam inclinadas e um pouco mais baixas
    const middle = (cards.length - 1) / 2;
    Array.from(tray.children).forEach((el, i) => {
      el.style.setProperty("--i", i);
      if (useTwoRows) return;
      el.style.setProperty("--tilt", ((i - middle) * 1.6).toFixed(1) + "deg");
      el.style.setProperty("--lift", ((i - middle) * (i - middle) * 0.8).toFixed(1) + "px");
    });
    const newDeal = state.phase === "AUCTION" && UI.dealtRound !== state.roundNumber;
    if (newDeal) {
      UI.dealtRound = state.roundNumber;
      tray.classList.add("dealing");
      clearTimeout(UI.dealTimer);
      UI.dealTimer = setTimeout(() => tray.classList.remove("dealing"), 1000);
    }

    tray.querySelectorAll(".pcard.playable").forEach((el) => {
      const card = el.dataset.card;
      const handler = () => {
        if (isMyPass) {
          SFX.select(!UI.selectedDiscards.has(card));
          if (UI.selectedDiscards.has(card)) {
            UI.selectedDiscards.delete(card);
          } else {
            if (UI.selectedDiscards.size >= 2) {
              showToast(T("Escolhe exatamente 2 cartas para passar."), true);
              return;
            }
            UI.selectedDiscards.add(card);
          }
          renderPassPanel(state);
          renderMyHand(state);
        } else if (isMyExchange) {
          SFX.select(!UI.selectedDiscards.has(card));
          if (UI.selectedDiscards.has(card)) {
            UI.selectedDiscards.delete(card);
          } else {
            if (UI.selectedDiscards.size >= 3) {
              showToast(T("Só podes trocar no máximo 3 cartas."), true);
              return;
            }
            UI.selectedDiscards.add(card);
          }
          renderExchangePanel(state);
          renderMyHand(state);
        } else if (isMyPlayTurn && legalSet.has(card)) {
          sendGuardedAction({ kind: "PLAY_CARD", card });
        }
      };
      el.addEventListener("click", handler);
    });
    syncKbSelection();
  }

  // --- Controlos Keyboard-Only (Setas + WASD + Espaço/Enter + Atalhos) ---

  function syncKbSelection() {
    document.querySelectorAll(".kb-selected").forEach((el) => el.classList.remove("kb-selected"));
    if (!UI.kbActive || !UI.state) return;
    const state = UI.state;
    const isMyTurn = !state.isSpectator && (
      (state.phase === "PLAY" && state.currentTurn === state.viewerSeat) ||
      (state.phase === "EXCHANGE" && state.apostador === state.viewerSeat) ||
      (state.phase === "PASS" && !state.myPassDone)
    );
    if (isMyTurn) {
      const cards = Array.from($("my-hand").querySelectorAll(".pcard.playable"));
      if (cards.length > 0) {
        UI.kbCardIdx = ((UI.kbCardIdx % cards.length) + cards.length) % cards.length;
        cards[UI.kbCardIdx].classList.add("kb-selected");
      }
      return;
    }
    if (state.phase === "TRUMP" && state.apostador === state.viewerSeat && !state.isSpectator) {
      const btns = Array.from($("panel-trump").querySelectorAll(".trump-btn"));
      if (btns.length > 0) {
        UI.kbTrumpIdx = ((UI.kbTrumpIdx % btns.length) + btns.length) % btns.length;
        btns[UI.kbTrumpIdx].classList.add("kb-selected");
      }
    }
  }

  function renderKbHint(state) {
    const bar = $("kb-hint-bar");
    if (!bar || !state) return;
    const k = (x) => "<kbd>" + x + "</kbd>";
    const isMine = !state.isSpectator && state.currentTurn === state.viewerSeat;
    if (state.phase === "ROUND_END" || state.phase === "MATCH_END") {
      bar.innerHTML = "⌨️ " + k("Espaço") + "/" + k("Enter") + " " + T("continuar / saltar") + " · " + k("F") + " " + T("folha") + " · " + k("M") + " " + T("som");
    } else if (state.phase === "AUCTION" && isMine && !(state.auctionSkipped && state.auctionSkipped[state.viewerSeat])) {
      bar.innerHTML = "⌨️ " + k("A") + "/" + k("D") + " " + T("ou") + " " + k("←") + "/" + k("→") + " " + T("aposta (±5 c/ Shift)") + " · " + k("Espaço") + " " + T("licitar") + " · " + k("P") + " " + T("passar") + " · " + k("K") + " " + T("saltar leilão");
    } else if (state.phase === "AUCTION") {
      bar.innerHTML = "⌨️ " + k("K") + " " + T("passar até ao fim do leilão") + " · " + k("F") + " " + T("folha") + " · " + k("M") + " " + T("som");
    } else if (state.phase === "CALL" && state.apostador === state.viewerSeat && !state.isSpectator) {
      bar.innerHTML = "⌨️ " + k("Enter") + "/" + k("Espaço") + " " + T("confirmar trunfo e parceiro") + " · " + k("F") + " " + T("folha");
    } else if (state.phase === "TRUMP" && state.apostador === state.viewerSeat && !state.isSpectator) {
      bar.innerHTML = "⌨️ " + k("A") + "/" + k("D") + " " + T("ou") + " " + k("←") + "/" + k("→") + " " + T("trunfo") + " · " + k("W") + "/" + k("S") + " " + T("subir escalão") + " · " + k("Espaço") + " " + T("confirmar");
    } else if (state.phase === "EXCHANGE" && state.apostador === state.viewerSeat && !state.isSpectator) {
      bar.innerHTML = "⌨️ " + k("A") + "/" + k("D") + " " + T("ou") + " " + k("←") + "/" + k("→") + " " + T("navegar") + " · " + k("Espaço") + " " + T("marcar") + " · " + k("Enter") + " " + T("confirmar troca");
    } else if (state.phase === "PASS" && !state.isSpectator && !state.myPassDone) {
      bar.innerHTML = "⌨️ " + k("A") + "/" + k("D") + " " + T("ou") + " " + k("←") + "/" + k("→") + " " + T("navegar") + " · " + k("Espaço") + " " + T("marcar (2)") + " · " + k("Enter") + " " + T("passar");
    } else if (state.phase === "PLAY" && isMine) {
      bar.innerHTML = "⌨️ " + k("A") + "/" + k("D") + " " + T("ou") + " " + k("←") + "/" + k("→") + " " + T("escolher carta") + " · " + k("Espaço") + "/" + k("Enter") + " " + T("jogar") + " · " + k("L") + " " + T("última vaza") + " · " + k("F") + " " + T("folha");
    } else {
      bar.innerHTML = "⌨️ " + k("L") + " " + T("última vaza") + " · " + k("F") + " " + T("folha") + " · " + k("C") + " chat · " + k("M") + " " + T("som") + " · " + k("1–8") + " " + T("falas");
    }
  }

  function handleTableKeydown(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = e.target && e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable)) return;
    if (!$("screen-table").classList.contains("active") || !UI.state) return;

    const code = e.code;
    const key = e.key;

    // Se algum modal de menu/chat estiver aberto, só tratamos toggles L / F
    const blocking = [
      "modal-customize", "modal-falas", "modal-conta", "modal-perfil",
      "modal-passe", "modal-torre", "modal-ranking", "modal-puzzles", "modal-review",
      "modal-rules", "modal-table-chat",
    ];
    for (const id of blocking) {
      if ($(id) && !$(id).classList.contains("hidden")) return;
    }

    // Atalhos rápidos da mesa: L (última vaza), F (folha de jogo), M (som), C (chat online)
    if (code === "KeyL") {
      const m = $("modal-last-trick");
      if (m && !m.classList.contains("hidden")) {
        m.classList.add("hidden");
        e.preventDefault();
      } else if ($("btn-last-trick") && !$("btn-last-trick").classList.contains("hidden")) {
        openLastTrickModal();
        e.preventDefault();
      }
      return;
    }
    if (code === "KeyF") {
      const m = $("modal-sheet");
      if (m && !m.classList.contains("hidden")) m.classList.add("hidden");
      else openSheetModal();
      e.preventDefault();
      return;
    }
    if (code === "KeyM") {
      setMuted(!UI.sfxMuted);
      renderSoundButton();
      showToast(UI.sfxMuted ? "🔇 " + T("Sem som") : "🔊 " + T("Som ligado"));
      e.preventDefault();
      return;
    }
    if (code === "KeyC" && $("btn-table-chat") && !$("btn-table-chat").classList.contains("hidden")) {
      $("btn-table-chat").click();
      e.preventDefault();
      return;
    }

    // Se Folha ou Última Vaza estiverem abertas, não interagir com a mesa por trás
    if (!$("modal-sheet").classList.contains("hidden") || !$("modal-last-trick").classList.contains("hidden")) return;

    // Modal de fim de ronda / partida: Espaço ou Enter salta animação ou avança!
    const roundModal = $("modal-round-end");
    if (roundModal && !roundModal.classList.contains("hidden")) {
      if (key === " " || key === "Enter") {
        e.preventDefault();
        const skip = $("btn-pack-skip");
        if (skip && skip.style.visibility !== "hidden") {
          skip.click();
          return;
        }
        const btn = $("btn-next-round") || $("btn-rematch") || $("btn-rematch-ready");
        if (btn && !btn.disabled) btn.click();
      }
      return;
    }

    const state = UI.state;
    if (state.isSpectator) return;

    const isLeft  = key === "ArrowLeft"  || code === "KeyA";
    const isRight = key === "ArrowRight" || code === "KeyD";
    const isUp    = key === "ArrowUp"    || code === "KeyW";
    const isDown  = key === "ArrowDown"  || code === "KeyS";
    const isSpace = key === " ";
    const isEnter = key === "Enter";

    // 1. LEILÃO
    if (state.phase === "AUCTION") {
      if (code === "KeyK") {
        const b = $("btn-auction-pass-all") || $("btn-auction-cancel-skip");
        if (b) { e.preventDefault(); b.click(); }
        return;
      }
      if (state.currentTurn !== state.viewerSeat || (state.auctionSkipped && state.auctionSkipped[state.viewerSeat])) return;
      const step = e.shiftKey ? 5 : 1;
      if (isLeft || isDown) {
        e.preventDefault();
        if (UI.stepAuctionBid) UI.stepAuctionBid(-step);
      } else if (isRight || isUp) {
        e.preventDefault();
        if (UI.stepAuctionBid) UI.stepAuctionBid(step);
      } else if (isSpace || isEnter) {
        const b = $("btn-auction-bid");
        if (b) { e.preventDefault(); b.click(); }
      } else if (code === "KeyP" || code === "KeyX" || key === "Backspace") {
        const b = $("btn-auction-pass");
        if (b) { e.preventDefault(); b.click(); }
      }
      return;
    }

    // 2. ESCOLHA DE TRUNFO (+ PARCEIRO NA ITALIANA)
    if (state.phase === "CALL" && state.apostador === state.viewerSeat) {
      if (isSpace || isEnter) {
        const b = $("btn-confirm-call");
        if (b) { e.preventDefault(); b.click(); }
      }
      return;
    }
    if (state.phase === "TRUMP" && state.apostador === state.viewerSeat) {
      const btns = Array.from($("panel-trump").querySelectorAll(".trump-btn"));
      if (!btns.length) return;
      if (isLeft || isRight) {
        e.preventDefault();
        if (!UI.kbActive) {
          UI.kbActive = true;
          UI.kbTrumpIdx = 0;
        } else {
          UI.kbTrumpIdx = (UI.kbTrumpIdx + (isRight ? 1 : -1) + btns.length) % btns.length;
        }
        syncKbSelection();
        SFX.select(true);
      } else if (isUp) {
        const up = $("btn-raise-up");
        if (up && !up.disabled) { e.preventDefault(); up.click(); }
      } else if (isDown) {
        const dn = $("btn-raise-down");
        if (dn && !dn.disabled) { e.preventDefault(); dn.click(); }
      } else if (isSpace || isEnter) {
        e.preventDefault();
        if (!UI.kbActive) {
          UI.kbActive = true;
          UI.kbTrumpIdx = 0;
          syncKbSelection();
          SFX.select(true);
          return;
        }
        const pick = btns[UI.kbTrumpIdx];
        if (pick) pick.click();
      }
      return;
    }

    // 3. TROCA COM O MONTE & PASSE À DIREITA
    if ((state.phase === "EXCHANGE" && state.apostador === state.viewerSeat) || (state.phase === "PASS" && !state.myPassDone)) {
      const cards = Array.from($("my-hand").querySelectorAll(".pcard.playable"));
      if (!cards.length) return;
      if (isLeft || isRight) {
        e.preventDefault();
        if (!UI.kbActive) {
          UI.kbActive = true;
          UI.kbCardIdx = 0;
        } else {
          UI.kbCardIdx = (UI.kbCardIdx + (isRight ? 1 : -1) + cards.length) % cards.length;
        }
        syncKbSelection();
        SFX.select(true);
      } else if (isSpace || isUp || isDown) {
        e.preventDefault();
        if (!UI.kbActive) {
          UI.kbActive = true;
          UI.kbCardIdx = 0;
          syncKbSelection();
        }
        const c = cards[UI.kbCardIdx];
        if (c) c.click();
      } else if (isEnter) {
        e.preventDefault();
        if (state.phase === "EXCHANGE") {
          const btn = UI.selectedDiscards.size > 0 ? $("btn-confirm-exchange") : $("btn-go-hand");
          if (btn && !btn.disabled) btn.click();
        } else {
          const btn = $("btn-confirm-pass");
          if (btn && !btn.disabled) btn.click();
        }
      }
      return;
    }

    // 4. JOGAR CARTA (3J e 4J 2v2)
    if (state.phase === "PLAY" && state.currentTurn === state.viewerSeat) {
      const cards = Array.from($("my-hand").querySelectorAll(".pcard.playable"));
      if (!cards.length) return;
      if (isLeft || isRight || isUp || isDown) {
        e.preventDefault();
        const dir = (isRight || isDown) ? 1 : -1;
        if (!UI.kbActive) {
          UI.kbActive = true;
          UI.kbCardIdx = 0;
        } else {
          UI.kbCardIdx = (UI.kbCardIdx + dir + cards.length) % cards.length;
        }
        syncKbSelection();
        SFX.select(true);
      } else if (isSpace || isEnter) {
        e.preventDefault();
        if (!UI.kbActive && cards.length > 1) {
          UI.kbActive = true;
          UI.kbCardIdx = 0;
          syncKbSelection();
          SFX.select(true);
          return;
        }
        UI.kbCardIdx = Math.min(UI.kbCardIdx, cards.length - 1);
        const c = cards[UI.kbCardIdx];
        if (c) c.click();
      }
    }
  }

  // --- Folha de Jogo (rondas anteriores + Gráfico de Probabilidade de Vitória) ---

  function renderSoundButton() {
    $("btn-sheet-sound").textContent = UI.sfxMuted ? T("Sem som") : T("Som ligado");
  }

  function renderAutoPlayButton() {
    const btn = $("btn-sheet-autoplay");
    if (!btn) return;
    btn.textContent = UI.autoSingle ? T("Carta única auto: Ligado") : T("Carta única auto: Desligado");
  }

  function renderEvalBarButton() {
    const btn = $("btn-sheet-evalbar");
    if (!btn) return;
    const show = !!(UI.state && UI.state.mode === "LOCAL" && !UI.state.isClassic4 && !UI.state.isItaliana5);
    btn.classList.toggle("hidden", !show);
    btn.textContent = UI.evalBarOn ? "📊 " + T("Barra Chess.com: Ligada") : "📊 " + T("Barra Chess.com: Desligada");
  }

  function buildWinProbChartHtml(state) {
    const rounds = state.roundHistory || [];
    if (!rounds.length || !B.probabilidadesMarcador) return "";
    const series = { A: [], B: [], C: [] };
    const init = B.probabilidadesMarcador({ A: 0, B: 0, C: 0 }, state.desempate, state.meta);
    for (const s of E.JOGADORES) series[s].push(init[s]);
    for (const r of rounds) {
      const p = B.probabilidadesMarcador(r.depois, state.desempate, state.meta);
      for (const s of E.JOGADORES) series[s].push(p[s]);
    }
    const W = 320, H = 116, padL = 24, padR = 10, padT = 12, padB = 18;
    const nPts = series.A.length;
    const xOf = (i) => padL + ((W - padL - padR) * i) / Math.max(1, nPts - 1);
    const yOf = (v) => padT + (H - padT - padB) * (1 - Math.max(0, Math.min(1, v)));
    const colors = { A: "#ffd15c", B: "#52e58c", C: "#ff6b7b" };

    // Quando 2 ou 3 jogadores têm a mesma probabilidade num ponto, afasta ligeiramente na vertical
    // para que todas as linhas fiquem sempre visíveis lado a lado sem se taparem!
    const yPos = { A: [], B: [], C: [] };
    for (let i = 0; i < nPts; i++) {
      const done = new Set();
      for (const s of E.JOGADORES) {
        if (done.has(s)) continue;
        const v = series[s][i];
        const group = E.JOGADORES.filter((o) => !done.has(o) && Math.abs(series[o][i] - v) < 0.008);
        const offsets = group.length === 3 ? [-3.0, 0, 3.0] : group.length === 2 ? [-2.3, 2.3] : [0];
        const baseY = yOf(v);
        group.forEach((member, idx) => {
          done.add(member);
          yPos[member][i] = Math.max(4, Math.min(H - 6, baseY + offsets[idx]));
        });
      }
    }

    const lines = E.JOGADORES.map((s) => {
      const pts = series[s].map((_, i) => xOf(i).toFixed(1) + "," + yPos[s][i].toFixed(1)).join(" ");
      const dots = series[s].map((_, i) =>
        '<circle cx="' + xOf(i).toFixed(1) + '" cy="' + yPos[s][i].toFixed(1) + '" r="2.4" fill="' + colors[s] + '"/>'
      ).join("");
      return '<polyline fill="none" stroke="' + colors[s] + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="' + pts + '"/>' + dots;
    }).join("");

    const legend = E.JOGADORES.map((s) => {
      const lastPct = Math.round(series[s][nPts - 1] * 100);
      return '<span class="wg-leg"><i style="background:' + colors[s] + '"></i>' + styledSeat(state, s, { text: shortName(state, s).slice(0, 10), compact: true }) + " <b>" + lastPct + "%</b></span>";
    }).join("");

    return (
      '<div class="win-graph-box">' +
        '<div class="win-graph-title">' + T("Hipótese de vitória ao longo da partida") + "</div>" +
        '<svg class="win-graph-svg" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + T("Gráfico de hipótese de vitória") + '">' +
          '<line x1="' + padL + '" y1="' + yOf(0.5).toFixed(1) + '" x2="' + (W - padR) + '" y2="' + yOf(0.5).toFixed(1) + '" stroke="rgba(255,255,255,0.16)" stroke-dasharray="3 3"/>' +
          '<line x1="' + padL + '" y1="' + yOf(1).toFixed(1) + '" x2="' + (W - padR) + '" y2="' + yOf(1).toFixed(1) + '" stroke="rgba(255,255,255,0.08)"/>' +
          '<line x1="' + padL + '" y1="' + yOf(0).toFixed(1) + '" x2="' + (W - padR) + '" y2="' + yOf(0).toFixed(1) + '" stroke="rgba(255,255,255,0.12)"/>' +
          '<text x="2" y="' + (yOf(1) + 4).toFixed(1) + '" fill="#9ab" font-size="9">100%</text>' +
          '<text x="6" y="' + (yOf(0.5) + 3).toFixed(1) + '" fill="#9ab" font-size="9">50%</text>' +
          '<text x="10" y="' + (yOf(0) + 3).toFixed(1) + '" fill="#9ab" font-size="9">0%</text>' +
          lines +
        "</svg>" +
        '<div class="win-graph-legend">' + legend + "</div>" +
      "</div>"
    );
  }

  function openSheetModal() {
    if (!UI.state || !UI.state.scores) return;
    renderSheet(UI.state);
    renderSoundButton();
    renderAutoPlayButton();
    renderEvalBarButton();
    $("modal-sheet").classList.remove("hidden");
  }

  function renderSheet(state) {
    const rounds = state.roundHistory || [];
    if (state.isItaliana5) {
      const head =
        "<tr><th>#</th><th>" + T("Aposta") + "</th>" +
        E.JOGADORES_5.map((s) => "<th>" + styledSeat(state, s, { text: shortName(state, s).slice(0, 6), compact: true }) + "</th>").join("") +
        "</tr>";
      const rows = rounds.map((r) => {
        const trump = r.trunfo ? E.SUIT_INFO[r.trunfo] : null;
        return (
          "<tr><td>" + r.ronda + '</td><td class="sheet-bid"><strong>' +
            styledSeat(state, r.apostador, { text: shortName(state, r.apostador).slice(0, 7), compact: true }) +
            " " + r.aposta + (trump ? " " + trump.symbol : "") + "</strong>" +
            '<small class="' + (r.ganhou ? "win" : "lose") + '">' + (r.partnerCard ? E.formatCardText(r.partnerCard) + " · " : "") + r.attackPoints + " pts</small></td>" +
            E.JOGADORES_5.map((s) => {
              const d = r.deltas ? (r.deltas[s] || 0) : 0;
              return "<td" + (d > 0 ? ' class="gained"' : "") + ">" + (r.depois ? r.depois[s] : 0) + (d > 0 ? "<small>+" + d + "</small>" : "") + "</td>";
            }).join("") +
          "</tr>"
        );
      }).join("");
      $("sheet-body").innerHTML = rounds.length
        ? '<table class="sheet-table"><thead>' + head + "</thead><tbody>" + rows + "</tbody></table>"
        : T('<p class="pane-intro">Ainda não terminou nenhuma ronda. Aqui vais ver as apostas, parceiros e pontos dos 5 jogadores.</p>');
      return;
    }
    if (state.isClassic4) {
      const me = E.JOGADORES_4.includes(state.viewerSeat) ? state.viewerSeat : "A";
      const myTeam = E.teamOf4(me);
      const oppTeam = myTeam === "AC" ? "BD" : "AC";
      const head = "<tr><th>#</th><th>" + T("Trunfo") + "</th><th>" + T("Nós") + "</th><th>" + T("Rivais") + "</th><th>" + T("Jogos") + "</th></tr>";
      const rows = rounds.map((r) => {
        const trump = r.trunfo ? E.SUIT_INFO[r.trunfo] : null;
        const myPts = r.teamPoints ? r.teamPoints[myTeam] : 0;
        const oppPts = r.teamPoints ? r.teamPoints[oppTeam] : 0;
        const wonMe = r.winningTeam === myTeam;
        const label = r.label ? " · " + T(r.label) : "";
        return (
          "<tr><td>" + r.ronda + "</td><td>" + (trump ? trump.symbol : "—") + "</td>" +
          '<td class="' + (wonMe ? "gained" : "") + '">' + myPts + "</td>" +
          '<td class="' + (r.winningTeam === oppTeam ? "gained" : "") + '">' + oppPts + "</td>" +
          "<td><strong>" + (r.teamScoresAfter ? r.teamScoresAfter[myTeam] : 0) + "–" + (r.teamScoresAfter ? r.teamScoresAfter[oppTeam] : 0) + "</strong><small>" + escapeHtml(label) + "</small></td></tr>"
        );
      }).join("");
      $("sheet-body").innerHTML = rounds.length
        ? '<table class="sheet-table"><thead>' + head + "</thead><tbody>" + rows + "</tbody></table>"
        : T('<p class="pane-intro">Ainda não terminou nenhuma ronda. Aqui vais ver os pontos e os jogos de cada equipa.</p>');
      return;
    }
    const head =
      T("<tr><th>#</th><th>Aposta</th>") +
      E.JOGADORES.map((s) => "<th>" + styledSeat(state, s, { text: shortName(state, s).slice(0, 10), compact: true }) + "</th>").join("") +
      "</tr>";
    const rows = rounds.map((r) => {
      const trump = r.trunfo ? E.SUIT_INFO[r.trunfo] : null;
      const outcome = r.ganhou ? T("cumpriu") : T("falhou");
      const calc = r.tipo === "Bullseye" ? r.total : r.total + " → " + r.final;
      return (
        "<tr><td>" + r.ronda + '</td><td class="sheet-bid"><strong>' + styledSeat(state, r.apostador, { text: shortName(state, r.apostador).slice(0, 10), compact: true }) +
          " " + r.aposta + (trump ? " " + trump.symbol : " 🚫") + "</strong>" +
          '<small class="' + (r.ganhou ? "win" : "lose") + '">' + outcome + " (" + calc + ")</small></td>" +
          E.JOGADORES.map((s) => {
            const gained = (s === r.apostador) === r.ganhou;
            return "<td" + (gained ? ' class="gained"' : "") + ">" + r.depois[s] + (gained ? "<small>+" + r.premio + "</small>" : "") + "</td>";
          }).join("") +
        "</tr>"
      );
    }).join("");
    $("sheet-body").innerHTML = rounds.length
      ? buildWinProbChartHtml(state) + '<table class="sheet-table"><thead>' + head + "</thead><tbody>" + rows + "</tbody></table>"
      : T('<p class="pane-intro">Ainda não terminou nenhuma ronda. Aqui vais ver quem apostou, quanto fez e como ficou o marcador.</p>');
  }

  // --- Modal Última Vaza ---

  function openLastTrickModal() {
    const state = UI.state;
    if (!state || !state.lastTrick) return;
    const body = $("last-trick-body");
    body.innerHTML = state.lastTrick.cards.map((p) => {
      const isWin = p.seat === state.lastTrick.winner;
      return (
        '<div class="lt-item">' +
          '<span class="lt-name" title="' + escapeHtml(seatName(state, p.seat)) + '">' + escapeHtml(p.seat === state.viewerSeat ? T("Tu") : shortName(state, p.seat)) + "</span>" +
          buildCardHtml(p.card, { isTrump: p.card[1] === state.trump, winnerGlow: isWin }) +
          '<span class="lt-note">' + (isWin ? T("Ganhou") : "") + "</span>" +
        "</div>"
      );
    }).join("");
    $("modal-last-trick").classList.remove("hidden");
  }

  // --- Modal de Resolução da Ronda (FIFA Pack-Opening Suspense: Bullseye / Lucky / Unlucky) ---

  function stakesCalloutText(res) {
    if (res.tipo === "Bullseye") {
      return T("Acerto exato nas vazas — sem virar carta do monte!");
    }
    const diff = Math.abs(res.aposta - res.total);
    if (res.topo2) {
      if (res.tipo === "Lucky") {
        return diff > 22
          ? T("Monte Duplo (2 cartas): faltam ") + diff + T(" pts — impossível salvar (máx. 22)!")
          : T("Monte Duplo (2 cartas, até +22 pts): faltam ") + diff + T(" pts para salvar!");
      }
      return diff >= 22
        ? T("Monte Duplo (2 cartas): margem de +") + diff + T(" pts — VITÓRIA BLINDADA!")
        : T("Monte Duplo (2 cartas, até −22 pts): margem de +") + diff + T(" pts — tudo em aberto!");
    }
    if (res.tipo === "Lucky") {
      if (diff > 11) return T("Faltam ") + diff + T(" pts — impossível salvar (máx. Ás = 11)!");
      if (diff === 11) return T("Faltam 11 pts — SÓ UM ÁS (+11) SALVA!");
      if (diff >= 5) return T("Faltam ") + diff + T(" pts — precisa de um 7 ou Ás!");
      if (diff === 4) return T("Faltam 4 pts — precisa de Rei, 7 ou Ás!");
      if (diff === 3) return T("Faltam 3 pts — Valete, Rei, 7 ou Ás salva!");
      return T("Falta só ") + diff + " pt" + (diff > 1 ? "s" : "") + T(" — qualquer figura, 7 ou Ás salva!");
    }
    // Unlucky (T > B)
    if (diff >= 11) return T("Margem de +") + diff + T(" pts — VITÓRIA BLINDADA! Nem um Ás derruba!");
    if (diff === 10) return T("Margem de +10 pts — Cuidado! Só um Ás (−11) trai!");
    if (diff >= 4) return T("Margem de +") + diff + T(" pts — Não pode sair 7 nem Ás!");
    if (diff === 3) return T("Margem de +3 pts — Perigo com Rei, 7 ou Ás!");
    if (diff === 2) return T("Margem de +2 pts — Valete, Rei, 7 ou Ás derruba!");
    return T("Margem mínima (+1 pt) — Só uma carta baixa (0) salva!");
  }

  function stakesDiffText(res) {
    const diff = Math.abs(res.aposta - res.total);
    if (diff === 0) return T("Em cheio!");
    if (res.total < res.aposta) return (diff === 1 ? T("Falta ") : T("Faltam ")) + diff;
    return diff + T(" a mais");
  }

  function tierTeaseInfo(v) {
    if (v === 11) return { label: T("⚡ ÁS (11 pts)!!"), high: true };
    if (v === 10) return { label: T("🔥 MANILHA / 7 (10 pts)!!"), high: true };
    if (v >= 2) return { label: T("👑 FIGURA (2–4 pts)"), high: false };
    return { label: T("CARTA BAIXA (0 pts)"), high: false };
  }

  function spawnPackSparks(container, won, isBullseye) {
    if (!container) return;
    container.innerHTML = "";
    const palette = isBullseye
      ? ["#f8dc8c", "#fff5c0", "#e6bf5e", "#ffffff"]
      : won
      ? ["#52e58c", "#f8dc8c", "#a3f7c4", "#ffffff"]
      : ["#ff6b6b", "#f0a83b", "#ff9e9e", "#ffffff"];
    const count = 36;
    for (let i = 0; i < count; i++) {
      const dot = document.createElement("span");
      dot.className = "spark-dot";
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const dist = 140 + Math.random() * 300;
      dot.style.setProperty("--tx", Math.round(Math.cos(angle) * dist) + "px");
      dot.style.setProperty("--ty", Math.round(Math.sin(angle) * dist) + "px");
      dot.style.setProperty("--rot", Math.round((Math.random() - 0.5) * 620) + "deg");
      dot.style.background = palette[i % palette.length];
      const size = 8 + Math.floor(Math.random() * 10);
      dot.style.width = size + "px";
      dot.style.height = size + "px";
      dot.style.animationDelay = (Math.random() * 0.06).toFixed(2) + "s";
      container.appendChild(dot);
    }
  }

  /** Conta de T até ao resultado final, com um "tic" por ponto. */
  function countUpFinal(res) {
    const el = $("res-final-num");
    if (!el) return;
    const steps = Math.abs(res.final - res.total);
    const dir = res.final > res.total ? 1 : -1;
    el.textContent = res.total;
    for (let i = 1; i <= steps; i++) {
      UI.packTimers.push(setTimeout(() => {
        el.textContent = res.total + i * dir;
        SFX.tick(i * dir);
      }, 120 + i * 45));
    }
  }

  function buildHighlightHtml(state, styledPlain) {
    if (!E.computeMatchHighlight) return "";
    const hl = E.computeMatchHighlight(state.roundHistory);
    if (!hl) return "";
    const who = styledPlain(hl.seat, true);
    let text = "";
    if (hl.kind === "bullseye") {
      text = who + escapeHtml(T(" cravou um BULLSEYE em cheio a ")) + "<b>" + hl.aposta + "</b> (+" + hl.premio + " pts)!";
    } else if (hl.kind === "lucky_miracle") {
      const gap = hl.aposta - hl.total;
      text = who + escapeHtml(T(" faltavam ")) + "<b>" + gap + " pts</b>" + escapeHtml(T(" e salvou-se com ")) + "<b>" + escapeHtml(hl.carta || "Lucky") + "</b> (" + hl.total + " → " + hl.final + ")!";
    } else if (hl.kind === "unlucky_tragedy") {
      text = who + escapeHtml(T(" tinha ")) + "<b>" + hl.total + "</b>" + escapeHtml(T(" (aposta ")) + hl.aposta + escapeHtml(T(") e caiu para ")) + "<b>" + hl.final + "</b>" + (hl.carta ? escapeHtml(T(" com ")) + "<b>" + escapeHtml(hl.carta) + "</b>" : "") + escapeHtml(T(" na Unlucky Card!"));
    } else if (hl.kind === "epic_bid") {
      text = who + escapeHtml(T(" cumpriu uma aposta épica de ")) + "<b>" + hl.aposta + "</b> (+" + hl.premio + " pts)!";
    } else if (hl.kind === "epic_defense") {
      text = escapeHtml(T("A Defesa travou a aposta de ")) + "<b>" + hl.aposta + "</b> " + escapeHtml(T("de ")) + who + " (+" + hl.premio + " pts)!";
    } else {
      text = who + (hl.ganhou ? escapeHtml(T(" cumpriu ")) : escapeHtml(T(" falhou "))) + "<b>" + hl.aposta + "</b> (+" + hl.premio + " pts).";
    }
    return (
      '<div class="highlight-box">' +
        '<div class="highlight-head"><span>' + hl.icon + " " + escapeHtml(T(hl.tag)) + '</span><small>' + escapeHtml(T("Ronda ")) + hl.ronda + "</small></div>" +
        '<p class="highlight-text">' + text + "</p>" +
      "</div>"
    );
  }

  function buildEloBoxHtml(state) {
    const K = global.SuecaConta;
    if (!K || !K.lastEloChange) return "";
    const ch = K.lastEloChange(state.matchId);
    if (!ch) return "";
    const sign = ch.delta >= 0 ? "+" : "";
    const baseSign = ch.baseDelta >= 0 ? "+" : "";
    const perfSign = ch.perfAdj >= 0 ? "+" : "";
    const kindLabel = ch.kind === "online" ? "⚡ " + T("ELO Online") : "🤖 " + T("ELO Treino");
    const parts = [T("Resultado ") + baseSign + ch.baseDelta];
    if (ch.perfLabel) parts.push(ch.perfLabel + (ch.perfAdj !== 0 ? " " + perfSign + ch.perfAdj : ""));
    return (
      '<div class="elo-match-box" style="--tier-c:' + ch.tier.color + '">' +
        '<div class="elo-match-top">' +
          '<span class="elo-match-kind">' + kindLabel + ' · <b style="color:' + ch.tier.color + '">' + ch.tier.icon + " " + escapeHtml(T(ch.tier.name)) + "</b></span>" +
          '<span class="elo-match-num"><strong>' + ch.after + '</strong> <em class="elo-delta ' + (ch.delta >= 0 ? "up" : "down") + '">' + sign + ch.delta + "</em></span>" +
        "</div>" +
        '<small class="elo-match-sub">' + escapeHtml(parts.join(" · ")) + "</small>" +
      "</div>"
    );
  }

  function syncRematchReadyUI(state) {
    const box = $("rematch-ready-box");
    if (!box || !state || state.phase !== "MATCH_END" || state.mode === "LOCAL") return;
    const seatList = state.isItaliana5 ? E.JOGADORES_5 : state.isClassic4 ? E.JOGADORES_4 : E.JOGADORES;
    const readyMap = state.rematchReady || {};
    const humans = seatList.filter((s) => state.seats[s] && !state.seats[s].isBot && state.seats[s].connected);
    const readyCount = humans.filter((s) => !!readyMap[s]).length;
    const allReady = humans.length > 0 && readyCount === humans.length;
    const canToggle = !state.isSpectator && seatList.includes(state.viewerSeat);
    const iAmReady = canToggle && !!readyMap[state.viewerSeat];

    const chips = humans.map((s) => {
      const ok = !!readyMap[s];
      return '<span class="ready-chip' + (ok ? " ok" : "") + '">' + (ok ? "✅ " : "⏳ ") + styledSeat(state, s, { short: true, compact: true }) + "</span>";
    }).join("");

    box.className = "rematch-ready-box" + (allReady ? " all-ready" : "");
    box.innerHTML =
      '<div class="ready-top">' +
        '<span class="ready-count">' + (allReady ? "🔥 " + T("Todos prontos!") : "✅ " + readyCount + "/" + humans.length + " " + T("prontos para outra")) + "</span>" +
        (canToggle
          ? '<button type="button" class="' + (iAmReady ? "btn-secondary" : "btn-primary") + ' btn-sm" id="btn-rematch-ready">' +
              (iAmReady ? T("✓ Pronto (cancelar)") : T("✅ Quero outra!")) +
            "</button>"
          : "") +
      "</div>" +
      '<div class="ready-chips">' + chips + "</div>";

    const btn = $("btn-rematch-ready");
    if (btn) {
      btn.addEventListener("click", () => {
        UI.session.setRematchReady(!iAmReady);
      });
    }
    const towerNextBtn = $("btn-tower-next");
    if (towerNextBtn && towerRes && towerRes.nextFloor) {
      towerNextBtn.addEventListener("click", () => {
        clearPackTimers();
        UI.lastResolutionKey = null;
        if (global.SuecaTorre) global.SuecaTorre.startFloor(towerRes.nextFloor.num);
      });
    }
    const rematchBtn = $("btn-rematch");
    if (rematchBtn && state.mode === "ONLINE_HOST") {
      rematchBtn.classList.toggle("all-ready-pulse", allReady);
    }
  }

  function renderClassic4ResolutionModal(state) {
    const modal = $("modal-round-end");
    const box = $("round-end-content");
    const res = state.resolution;
    if (!res) return;

    const key = state.roundNumber + "-" + state.phase;
    const alreadyRendered = UI.lastResolutionKey === key && !modal.classList.contains("hidden");
    if (alreadyRendered) {
      syncRematchReadyUI(state);
      return;
    }
    UI.lastResolutionKey = key;
    clearPackTimers();

    const isMatchEnd = state.phase === "MATCH_END";
    const me = E.JOGADORES_4.includes(state.viewerSeat) ? state.viewerSeat : "A";
    const myTeam = E.teamOf4(me);
    const oppTeam = myTeam === "AC" ? "BD" : "AC";
    const partner = E.parceiro4(me);
    const rivals = E.JOGADORES_4.filter((s) => E.teamOf4(s) === oppTeam);
    const myCardPts = res.teamPoints[myTeam] || 0;
    const oppCardPts = res.teamPoints[oppTeam] || 0;
    const myGamesAfter = res.teamScoresAfter[myTeam] || 0;
    const oppGamesAfter = res.teamScoresAfter[oppTeam] || 0;
    const myDelta = myGamesAfter - (res.teamScoresBefore[myTeam] || 0);
    const oppDelta = oppGamesAfter - (res.teamScoresBefore[oppTeam] || 0);
    const iWonRound = res.winningTeam === myTeam;
    const isDraw = res.winningTeam === null;
    const iWonMatch = (state.winners || []).includes(me);

    box.className = "modal-card resolution-modal reveal-done" + (isMatchEnd ? " is-match-end" : "") + (iWonRound || (isMatchEnd && iWonMatch) ? " theme-lucky" : isDraw ? " theme-bullseye" : " theme-unlucky");

    const plainName = (seat) => {
      const name = seatName(state, seat);
      return state.seats[seat] && state.seats[seat].isBot ? name.replace(/ \([^)]*\)$/, "") : name;
    };
    const styledPlain = (seat) => styledSeat(state, seat, { text: plainName(seat), compact: true });

    let badgeText = "🤝 " + T("Sueca Clássica (2v2)");
    if (res.gamesAwarded === 4) badgeText = "🚩 " + T("BANDEIRA! (+4 jogos)");
    else if (res.gamesAwarded === 2) badgeText = "🔥 " + T("RISCA! (+2 jogos)");
    else if (isDraw) badgeText = "⚖️ " + T("EMPATE 60–60");

    let headline = isDraw
      ? T("EMPATE A 60 PONTOS!")
      : iWonRound
      ? (res.gamesAwarded === 4 ? T("BANDEIRA! VITÓRIA TOTAL!") : res.gamesAwarded === 2 ? T("RISCA! +2 JOGOS PARA NÓS!") : T("VITÓRIA DA NOSSA EQUIPA!"))
      : (res.gamesAwarded === 4 ? T("OS RIVAIS FIZERAM BANDEIRA!") : res.gamesAwarded === 2 ? T("OS RIVAIS FIZERAM RISCA!") : T("RONDA PARA OS RIVAIS"));
    if (isMatchEnd) {
      headline = iWonMatch ? "🏆 " + T("VITÓRIA NA SUECA CLÁSSICA!") : T("OS RIVAIS VENCERAM A PARTIDA!");
    }

    const canAdvance = state.mode === "LOCAL" || state.mode === "ONLINE_HOST";
    const talkHtml = T('<button type="button" class="btn-ghost" id="btn-res-talk">Mandar uma fala</button>');
    const readyBoxHtml = isMatchEnd && state.mode !== "LOCAL" ? '<div class="rematch-ready-box" id="rematch-ready-box"></div>' : "";
    const postGameChatHtml = isMatchEnd && state.mode !== "LOCAL"
      ? '<div class="postgame-chat" id="postgame-chat">' +
          '<div class="postgame-chat-head"><span>💬 ' + T("Chat Pós-Jogo") + '</span><small>' + T("Combinem se jogam outra!") + "</small></div>" +
          '<ul id="postgame-chat-log" class="chat-log postgame-chat-log" aria-live="polite"></ul>' +
          '<div class="postgame-quick-row">' +
            '<button type="button" class="chip-btn postgame-quick-btn" data-quick-chat="' + T("Bora outra! 🔥") + '">' + T("🔥 Bora outra!") + "</button>" +
            '<button type="button" class="chip-btn postgame-quick-btn" data-quick-chat="' + T("Só mais uma!") + '">' + T("✋ Só mais uma") + "</button>" +
            '<button type="button" class="chip-btn postgame-quick-btn" data-quick-chat="' + T("Tenho de ir, bom jogo! 👋") + '">' + T("👋 Tenho de ir") + "</button>" +
          "</div>" +
          '<form id="postgame-chat-form" class="chat-form">' +
            '<input id="postgame-chat-input" type="text" maxlength="200" autocomplete="off" placeholder="' + T("Escreve uma mensagem") + '" aria-label="' + T("Mensagem") + '" />' +
            '<button id="postgame-chat-send" class="btn-primary" type="submit">' + T("Enviar") + "</button>" +
          "</form>" +
        "</div>"
      : "";

    const actionsHtml = isMatchEnd
      ? '<div class="res-actions">' +
          (canAdvance ? '<button type="button" class="btn-primary btn-lg" id="btn-rematch">' + T("Jogar Nova Partida") + "</button>" : T('<p class="pane-intro">A aguardar nova partida do anfitrião...</p>')) +
          T('<button type="button" class="btn-ghost" id="btn-res-home">Voltar ao Menu</button>') +
          talkHtml +
        "</div>"
      : '<div class="res-actions">' +
          (canAdvance ? T('<button type="button" class="btn-primary btn-lg" id="btn-next-round">Próxima Ronda →</button>') : T('<p class="pane-intro">A aguardar que o anfitrião inicie a próxima ronda...</p>')) +
          talkHtml +
        "</div>";

    box.innerHTML =
      '<div class="pack-topbar">' +
        '<span></span>' +
        '<span class="res-badge ' + (iWonRound ? "lucky" : isDraw ? "bullseye" : "unlucky") + '">' + badgeText + "</span>" +
        '<span></span>' +
      "</div>" +
      '<div class="res-reveal-details">' +
        '<h3 class="res-title ' + (isMatchEnd ? "champion" : iWonRound ? "win" : isDraw ? "" : "lose") + '">' + escapeHtml(headline) + "</h3>" +
        '<p class="res-sub">' + T("Ronda ") + state.roundNumber + " · " + T("Pontos nas vazas: ") + "<strong>" + myCardPts + "</strong> — <strong>" + oppCardPts + "</strong></p>" +
        '<div class="res-scores-grid" style="grid-template-columns:1fr 1fr">' +
          '<div class="res-score-box' + (myDelta > 0 ? " gained" : "") + '">' +
            '<div class="rs-name">🤝 ' + styledPlain(me) + " &amp; " + styledPlain(partner) + "</div>" +
            '<div class="rs-pts">' + myGamesAfter + "<small>/" + state.meta + "</small></div>" +
            '<div class="rs-delta">' + (myDelta > 0 ? "+" + myDelta + " " + (myDelta === 1 ? T("jogo") : T("jogos")) : myCardPts + " pts") + "</div>" +
          "</div>" +
          '<div class="res-score-box' + (oppDelta > 0 ? " gained" : "") + '">' +
            '<div class="rs-name">⚔️ ' + styledPlain(rivals[0]) + " &amp; " + styledPlain(rivals[1]) + "</div>" +
            '<div class="rs-pts">' + oppGamesAfter + "<small>/" + state.meta + "</small></div>" +
            '<div class="rs-delta">' + (oppDelta > 0 ? "+" + oppDelta + " " + (oppDelta === 1 ? T("jogo") : T("jogos")) : oppCardPts + " pts") + "</div>" +
          "</div>" +
        "</div>" +
        readyBoxHtml +
        actionsHtml +
        postGameChatHtml +
      "</div>";

    modal.classList.remove("hidden");
    if (readyBoxHtml) syncRematchReadyUI(state);
    if (postGameChatHtml && global.SuecaChat && global.SuecaChat.mountPostGame) {
      global.SuecaChat.mountPostGame(state);
    }
    SFX.verdict(iWonRound, res.gamesAwarded >= 2 && iWonRound, !iWonRound && !isDraw);
    if (isMatchEnd) UI.packTimers.push(setTimeout(() => SFX.matchEnd(iWonMatch), 900));
    global.SuecaConta.announce();

    const nextBtn = $("btn-next-round");
    if (nextBtn) nextBtn.addEventListener("click", () => UI.session.sendAction({ kind: "NEXT_ROUND" }));
    const towerNextBtn = $("btn-tower-next");
    if (towerNextBtn && towerRes && towerRes.nextFloor) {
      towerNextBtn.addEventListener("click", () => {
        clearPackTimers();
        UI.lastResolutionKey = null;
        if (global.SuecaTorre) global.SuecaTorre.startFloor(towerRes.nextFloor.num);
      });
    }
    const rematchBtn = $("btn-rematch");
    if (rematchBtn) {
      rematchBtn.addEventListener("click", () => {
        UI.lastResolutionKey = null;
        UI.session.sendAction({ kind: "REMATCH" });
      });
    }
    const homeBtn = $("btn-res-home");
    if (homeBtn) homeBtn.addEventListener("click", leaveToHome);
  }

  function renderItaliana5ResolutionModal(state) {
    const modal = $("modal-round-end");
    const box = $("round-end-content");
    const res = state.resolution;
    if (!res) return;

    const key = state.roundNumber + "-" + state.phase;
    const alreadyRendered = UI.lastResolutionKey === key && !modal.classList.contains("hidden");
    if (alreadyRendered) {
      syncRematchReadyUI(state);
      return;
    }
    UI.lastResolutionKey = key;
    clearPackTimers();

    const isMatchEnd = state.phase === "MATCH_END";
    const me = E.JOGADORES_5.includes(state.viewerSeat) ? state.viewerSeat : "A";
    const myDelta = res.deltas ? (res.deltas[me] || 0) : 0;
    const iWonRound = myDelta > 0;
    const iWonMatch = (state.winners || []).includes(me);

    box.className = "modal-card resolution-modal reveal-done" + (isMatchEnd ? " is-match-end" : "") + (iWonRound || (isMatchEnd && iWonMatch) ? " theme-lucky" : " theme-unlucky");

    const plainName = (seat) => {
      const name = seatName(state, seat);
      return state.seats[seat] && state.seats[seat].isBot ? name.replace(/ \([^)]*\)$/, "") : name;
    };
    const styledPlain = (seat) => styledSeat(state, seat, { text: plainName(seat), compact: true });

    const duoHtml = res.solo
      ? styledPlain(res.apostador) + " (🔥 1 vs 4)"
      : styledPlain(res.apostador) + " &amp; " + styledPlain(res.partner);

    let headline = res.ganhou
      ? (res.solo ? "🔥 " + T("VITÓRIA A SOLO (1 vs 4)!") : "🎭 " + T("A DUPLA CUMPRIU A APOSTA!"))
      : "🛡️ " + T("A DEFESA (3J) TRAVOU A APOSTA!");
    if (isMatchEnd) {
      const wNames = (state.winners || []).map((s) => plainName(s)).join(" & ");
      headline = "🏆 " + wNames + T(" venceu a Sueca Italiana!");
    }

    const canAdvance = state.mode === "LOCAL" || state.mode === "ONLINE_HOST";
    const talkHtml = T('<button type="button" class="btn-ghost" id="btn-res-talk">Mandar uma fala</button>');
    const readyBoxHtml = isMatchEnd && state.mode !== "LOCAL" ? '<div class="rematch-ready-box" id="rematch-ready-box"></div>' : "";
    const postGameChatHtml = isMatchEnd && state.mode !== "LOCAL"
      ? '<div class="postgame-chat" id="postgame-chat">' +
          '<div class="postgame-chat-head"><span>💬 ' + T("Chat Pós-Jogo") + '</span><small>' + T("Combinem se jogam outra!") + "</small></div>" +
          '<ul id="postgame-chat-log" class="chat-log postgame-chat-log" aria-live="polite"></ul>' +
          '<div class="postgame-quick-row">' +
            '<button type="button" class="chip-btn postgame-quick-btn" data-quick-chat="' + T("Bora outra! 🔥") + '">' + T("🔥 Bora outra!") + "</button>" +
            '<button type="button" class="chip-btn postgame-quick-btn" data-quick-chat="' + T("Só mais uma!") + '">' + T("✋ Só mais uma") + "</button>" +
            '<button type="button" class="chip-btn postgame-quick-btn" data-quick-chat="' + T("Tenho de ir, bom jogo! 👋") + '">' + T("👋 Tenho de ir") + "</button>" +
          "</div>" +
          '<form id="postgame-chat-form" class="chat-form">' +
            '<input id="postgame-chat-input" type="text" maxlength="200" autocomplete="off" placeholder="' + T("Escreve uma mensagem") + '" aria-label="' + T("Mensagem") + '" />' +
            '<button id="postgame-chat-send" class="btn-primary" type="submit">' + T("Enviar") + "</button>" +
          "</form>" +
        "</div>"
      : "";

    const actionsHtml = isMatchEnd
      ? '<div class="res-actions">' +
          (canAdvance ? '<button type="button" class="btn-primary btn-lg" id="btn-rematch">' + T("Jogar Nova Partida") + "</button>" : T('<p class="pane-intro">A aguardar nova partida do anfitrião...</p>')) +
          T('<button type="button" class="btn-ghost" id="btn-res-home">Voltar ao Menu</button>') +
          talkHtml +
        "</div>"
      : '<div class="res-actions">' +
          (canAdvance ? T('<button type="button" class="btn-primary btn-lg" id="btn-next-round">Próxima Ronda →</button>') : T('<p class="pane-intro">A aguardar que o anfitrião inicie a próxima ronda...</p>')) +
          talkHtml +
        "</div>";

    const scoresGridHtml =
      '<div class="res-scores-grid five-cols">' +
        E.JOGADORES_5.map((s) => {
          const d = res.deltas ? (res.deltas[s] || 0) : 0;
          const tag = s === res.apostador ? "🔨" : s === res.partner ? "🤝" : "🛡️";
          return (
            '<div class="res-score-box' + (d > 0 ? " gained" : "") + '">' +
              '<div class="rs-name">' + tag + " " + styledPlain(s) + "</div>" +
              '<div class="rs-pts">' + res.scoresAfter[s] + "</div>" +
              '<div class="rs-delta">' + (d > 0 ? "+" + d + " pt" + (d > 1 ? "s" : "") : "—") + "</div>" +
            "</div>"
          );
        }).join("") +
      "</div>";

    box.innerHTML =
      '<div class="pack-topbar">' +
        "<span></span>" +
        '<span class="res-badge ' + (res.ganhou ? "lucky" : "unlucky") + '">🎭 ' + T("Sueca Italiana") + " · " + E.formatCardText(res.partnerCard) + "</span>" +
        "<span></span>" +
      "</div>" +
      '<div class="res-reveal-details">' +
        '<h3 class="res-title ' + (isMatchEnd ? "champion" : res.ganhou ? "win" : "lose") + '">' + escapeHtml(headline) + "</h3>" +
        '<p class="res-sub">' + duoHtml + " · " + T("Fizeram") + " <strong>" + res.attackPoints + "</strong> / " + res.aposta + " pts (" + T("Defesa:") + " " + res.defensePoints + ")</p>" +
        scoresGridHtml +
        readyBoxHtml +
        actionsHtml +
        postGameChatHtml +
      "</div>";

    modal.classList.remove("hidden");
    if (readyBoxHtml) syncRematchReadyUI(state);
    if (postGameChatHtml && global.SuecaChat && global.SuecaChat.mountPostGame) {
      global.SuecaChat.mountPostGame(state);
    }
    SFX.verdict(iWonRound, res.solo && res.ganhou, !iWonRound);
    if (isMatchEnd) UI.packTimers.push(setTimeout(() => SFX.matchEnd(iWonMatch), 900));
    global.SuecaConta.announce();

    const nextBtn = $("btn-next-round");
    if (nextBtn) nextBtn.addEventListener("click", () => UI.session.sendAction({ kind: "NEXT_ROUND" }));
    const towerNextBtn = $("btn-tower-next");
    if (towerNextBtn && towerRes && towerRes.nextFloor) {
      towerNextBtn.addEventListener("click", () => {
        clearPackTimers();
        UI.lastResolutionKey = null;
        if (global.SuecaTorre) global.SuecaTorre.startFloor(towerRes.nextFloor.num);
      });
    }
    const rematchBtn = $("btn-rematch");
    if (rematchBtn) {
      rematchBtn.addEventListener("click", () => {
        UI.lastResolutionKey = null;
        UI.session.sendAction({ kind: "REMATCH" });
      });
    }
    const homeBtn = $("btn-res-home");
    if (homeBtn) homeBtn.addEventListener("click", leaveToHome);
  }

  function renderResolutionModal(state) {
    if (state.isItaliana5) {
      renderItaliana5ResolutionModal(state);
      return;
    }
    if (state.isClassic4) {
      renderClassic4ResolutionModal(state);
      return;
    }
    const modal = $("modal-round-end");
    const box = $("round-end-content");
    const res = state.resolution;
    if (!res) return;

    const key = state.roundNumber + "-" + state.phase;
    const alreadyRendered = UI.lastResolutionKey === key && !modal.classList.contains("hidden");
    if (alreadyRendered) {
      syncRematchReadyUI(state);
      return;
    }
    UI.lastResolutionKey = key;
    clearPackTimers();

    const isMatchEnd = state.phase === "MATCH_END";
    const isBullseye = res.tipo === "Bullseye";
    const isLucky = res.tipo === "Lucky";
    const iAmBettor = res.apostador === state.viewerSeat;

    box.className = "modal-card resolution-modal" + (isMatchEnd ? " is-match-end" : ""); // a cor do tema só entra depois dos números

    const badgeCls = isBullseye ? "bullseye" : isLucky ? "lucky" : "unlucky";
    const badgeText = isBullseye
      ? T("Bullseye: acerto exato!")
      : isLucky
      ? "Lucky Card"
      : "Unlucky Card";

    // Sem o estilo do bot, para o nome caber em grande
    const plainName = (seat) => {
      const name = seatName(state, seat);
      return state.seats[seat].isBot ? name.replace(/ \([^)]*\)$/, "") : name;
    };
    const styledPlain = (seat, compact) => styledSeat(state, seat, { text: plainName(seat), compact: !!compact });
    const ptsWon = " +" + res.premio + " pt" + (res.premio > 1 ? "s" : "") +
      (res.bonus ? " (" + (res.premio - res.bonus) + " + " + res.bonus + T(" do Bullseye)") : "");
    let headlineHtml = escapeHtml(
      isBullseye
        ? "BULLSEYE!"
        : isLucky
        ? (res.ganhou ? T("SALVO PELA LUCKY CARD!") : T("A LUCKY CARD NÃO CHEGOU!"))
        : (res.ganhou ? T("SOBREVIVEU À UNLUCKY CARD!") : T("TRAÍDO PELA UNLUCKY CARD!"))
    );
    let sublineHtml = (res.ganhou ? styledPlain(res.apostador, true) : escapeHtml(T("Defesa"))) + escapeHtml(ptsWon);
    if (isMatchEnd) {
      const wStyled = state.winners.map((s) => styledPlain(s, false));
      sublineHtml = headlineHtml + " " + sublineHtml;
      headlineHtml = wStyled.length === 1
        ? wStyled[0] + escapeHtml(T(" venceu a partida!"))
        : escapeHtml(T("Empate na vitória: ")) + wStyled.join(" &amp; ") + "!";
    }

    const topoLabel = res.topo2
      ? E.formatCardText(res.topo) + " + " + E.formatCardText(res.topo2)
      : E.formatCardText(res.topo);

    const mathHtml = isBullseye
      ? '<div class="res-math-row">' +
          T('<div class="math-box"><span>Vazas (T)</span><strong>') + res.total + "</strong></div>" +
          '<div class="math-op">=</div>' +
          T('<div class="math-box"><span>Aposta (B)</span><strong>') + res.aposta + "</strong></div>" +
        "</div>"
      : '<div class="res-math-row">' +
          T('<div class="math-box"><span>Vazas (T)</span><strong>') + res.total + "</strong></div>" +
          '<div class="math-op">' + (isLucky ? "+" : "−") + "</div>" +
          T('<div class="math-box"><span>Topo (') + topoLabel + ')</span><strong>' + res.v + "</strong></div>" +
          '<div class="math-op">=</div>' +
          T('<div class="math-box"><span>Final (F)</span><strong id="res-final-num">') + res.total + "</strong></div>" +
        "</div>";

    const scoresHtml =
      '<div class="res-scores-grid">' +
        E.JOGADORES.map((s) => {
          const delta = res.scoresAfter[s] - res.scoresBefore[s];
          return (
            '<div class="res-score-box' + (delta > 0 ? " gained" : "") + '">' +
              '<div class="rs-name">' + styledPlain(s, true) + "</div>" +
              '<div class="rs-pts">' + res.scoresAfter[s] + "</div>" +
              '<div class="rs-delta">' + (delta > 0 ? "+" + delta + " pt" + (delta > 1 ? "s" : "") : "—") + "</div>" +
            "</div>"
          );
        }).join("") +
      "</div>";

    const canAdvance = state.mode === "LOCAL" || state.mode === "ONLINE_HOST";
    const reviewOn = state.mode === "LOCAL" && !!state.reviewEnabled && !!global.SuecaReview;
    let matchReview = null;
    if (reviewOn) {
      try { matchReview = global.SuecaReview.analyzeMatch(UI.session.getRoundLogs(), "A"); } catch (_) { matchReview = null; }
    }
    const latestReview = matchReview && matchReview.latest ? matchReview.latest : null;

    let reviewStripHtml = "";
    if (latestReview) {
      const c = latestReview.counts;
      const errCount = c.inaccuracy + c.mistake + c.blunder;
      const tallyParts = [];
      if (c.brilliant > 0) tallyParts.push('<span class="rv-chip g-brilliant">💎 ' + c.brilliant + "</span>");
      if (c.best > 0) tallyParts.push('<span class="rv-chip g-best">✅ ' + c.best + "</span>");
      if (c.good > 0) tallyParts.push('<span class="rv-chip g-good">👍 ' + c.good + "</span>");
      if (c.inaccuracy > 0) tallyParts.push('<span class="rv-chip g-inaccuracy">⁉️ ' + c.inaccuracy + "</span>");
      if (c.mistake > 0) tallyParts.push('<span class="rv-chip g-mistake">⚠️ ' + c.mistake + "</span>");
      if (c.blunder > 0) tallyParts.push('<span class="rv-chip g-blunder">❌ ' + c.blunder + "</span>");

      reviewStripHtml =
        '<div class="review-strip">' +
          '<div class="review-strip-top">' +
            '<div class="review-strip-score ' + latestReview.perfBadge.cls + '">' +
              "<span>" + T("Performance") + "</span>" +
              "<strong>" + latestReview.performanceScore + "<small>/100</small></strong>" +
            "</div>" +
            '<div class="review-strip-meta">' +
              "<div><strong>" + T(latestReview.handProfile.tier) + "</strong> (" + T("força") + " " + latestReview.handProfile.note + ") · " + T("Precisão") + " <b>" + latestReview.decisionAccuracy + "%</b></div>" +
              '<div class="review-strip-avg">' + T("Média na partida:") + " <strong>" + matchReview.avgPerformance + "/100</strong>" +
                (errCount > 0 ? " · " + errCount + " " + (errCount === 1 ? T("ponto a melhorar") : T("pontos a melhorar")) : " · " + T("Sem erros graves!")) +
              "</div>" +
            "</div>" +
          "</div>" +
          (tallyParts.length ? '<div class="review-strip-tally">' + tallyParts.join("") + "</div>" : "") +
        "</div>";
    }

    const reviewBtnHtml = latestReview
      ? '<button type="button" class="btn-secondary" id="btn-open-review">' + (isMatchEnd ? T("Rever Partida e Jogadas") : T("Rever Ronda")) + "</button>"
      : "";
    const talkHtml = T('<button type="button" class="btn-ghost" id="btn-res-talk">Mandar uma fala</button>');

    // Prémios engraçados de fim de partida (estilo Mario Party)
    let awardsHtml = "";
    if (isMatchEnd && E.computeMatchAwards) {
      const awards = E.computeMatchAwards(state.roundHistory);
      if (awards.length > 0) {
        awardsHtml =
          '<div class="awards-box">' +
            '<div class="awards-title">🎖️ ' + T("Prémios da Partida") + "</div>" +
            '<div class="awards-grid">' +
              awards.map((aw) =>
                '<div class="award-card">' +
                  '<span class="award-icon">' + aw.icon + "</span>" +
                  '<div class="award-body">' +
                    "<strong>" + T(aw.title) + " · " + styledPlain(aw.seat, true) + "</strong>" +
                    "<small>" + T(aw.descKey).replace("{v}", aw.val) + "</small>" +
                  "</div>" +
                "</div>"
              ).join("") +
            "</div>" +
          "</div>";
      }
    }

    // Tabela de Campeonato "Noite de Sueca" (Série de 3 ou 5 partidas)
    let seriesHtml = "";
    const ser = state.series;
    if (isMatchEnd && ser) {
      const isSeriesDone = ser.finishedMatches >= ser.total;
      const ordered = E.JOGADORES.slice().sort((a, b) =>
        (ser.wins[b] - ser.wins[a]) || (ser.totalPts[b] - ser.totalPts[a])
      );
      const champHtml = (ser.champion || []).map((s) => styledPlain(s, true)).join(" &amp; ");
      seriesHtml =
        '<div class="series-box">' +
          '<div class="series-head">' +
            "<strong>🏆 " + T("Noite de Sueca") + " (" + ser.finishedMatches + "/" + ser.total + ")</strong>" +
            (isSeriesDone && champHtml ? '<span class="series-champ">👑 ' + T("Campeão:") + " " + champHtml + "</span>" : "") +
          "</div>" +
          '<div class="series-standings">' +
            ordered.map((s, idx) =>
              '<div class="series-row' + (idx === 0 ? " lead" : "") + '">' +
                "<span>" + (idx === 0 ? "👑 " : "#" + (idx + 1) + " ") + styledPlain(s, true) + "</span>" +
                "<span><b>" + ser.wins[s] + "</b> " + (ser.wins[s] === 1 ? T("vitória") : T("vitórias")) + " · " + ser.totalPts[s] + " pts</span>" +
              "</div>"
            ).join("") +
          "</div>" +
        "</div>";
    }

    // Resultado da Torre dos Bosses (se estivermos num andar da Torre)
    let towerRes = null;
    let towerHtml = "";
    if (isMatchEnd && state.towerFloor && global.SuecaTorre && global.SuecaTorre.onMatchEnd) {
      towerRes = global.SuecaTorre.onMatchEnd(state);
      if (towerRes) {
        if (towerRes.won) {
          const xpStr = towerRes.xp > 0 ? " +" + towerRes.xp + " XP " + T("no Nugger Pass!") : " (" + T("já concluído") + ")";
          const titStr = towerRes.title ? " 🏅 " + T("Título desbloqueado: ") + "«" + T(towerRes.title) + "»!" : "";
          towerHtml =
            '<div class="torre-res-banner won">' +
              "<strong>🐉 " + T("BOSS DERROTADO!") + " " + towerRes.floor.icon + " " + T("Andar ") + towerRes.floor.num + "/5</strong>" +
              "<small>" + escapeHtml(T(towerRes.floor.name)) + " —" + escapeHtml(xpStr + titStr) + "</small>" +
            "</div>";
        } else {
          towerHtml =
            '<div class="torre-res-banner">' +
              "<strong>💀 " + T("DERROTA NA TORRE") + " (" + T("Andar ") + towerRes.floor.num + "/5)</strong>" +
              "<small>" + T("Os Bosses levaram a melhor desta vez. Tenta novamente!") + "</small>" +
            "</div>";
        }
      }
    }

    let rematchLabel =
      state.mode === "ONLINE_HOST" && state.spectators && state.spectators.length > 0
        ? T("Nova Partida (Rei da Mesa: entra ") + escapeHtml(state.spectators[0]) + ")"
        : state.towerFloor
        ? T("Tentar Andar ") + state.towerFloor.num + T(" Novamente")
        : T("Jogar Nova Partida");
    if (ser) {
      if (ser.finishedMatches < ser.total) {
        rematchLabel = T("Próxima Partida da Série (") + (ser.finishedMatches + 1) + "/" + ser.total + ") →";
      } else {
        rematchLabel = T("Nova Noite de Sueca (") + ser.total + T(" partidas)");
      }
    }
    const nextFloorBtnHtml = towerRes && towerRes.won && towerRes.nextFloor
      ? '<button type="button" class="btn-primary btn-lg" id="btn-tower-next">🐉 ' + T("Próximo Andar: ") + towerRes.nextFloor.num + " — " + escapeHtml(T(towerRes.nextFloor.name)) + " →</button>"
      : "";
    let actionsHtml = "";
    if (isMatchEnd) {
      actionsHtml =
        '<div class="res-actions">' +
          nextFloorBtnHtml +
          (canAdvance ? '<button type="button" class="' + (nextFloorBtnHtml ? "btn-secondary" : "btn-primary btn-lg") + '" id="btn-rematch">' + rematchLabel + "</button>" : T('<p class="pane-intro">A aguardar nova partida do anfitrião...</p>')) +
          reviewBtnHtml +
          (canAdvance && !state.towerFloor ? T('<button type="button" class="btn-secondary" id="btn-download-jsonl">Guardar Registo (.jsonl)</button>') : "") +
          T('<button type="button" class="btn-ghost" id="btn-res-home">Voltar ao Menu</button>') +
          talkHtml +
        "</div>";
    } else {
      actionsHtml =
        '<div class="res-actions">' +
          (canAdvance
            ? T('<button type="button" class="btn-primary btn-lg" id="btn-next-round">Próxima Ronda →</button>')
            : T('<p class="pane-intro">A aguardar que o anfitrião inicie a próxima ronda...</p>')) +
          reviewBtnHtml +
          talkHtml +
        "</div>";
    }

    const buildFlipSlot = (card, suffix) =>
      '<div class="flip-stage levitate" id="pack-flip-stage' + suffix + '">' +
        '<div class="flip-inner" id="res-flip-inner' + suffix + '">' +
          '<div class="flip-face flip-back"><span>?</span></div>' +
          '<div class="flip-face flip-front">' + buildCardHtml(card, { isTrump: card[1] === state.trump }) + "</div>" +
        "</div>" +
      "</div>";

    const stageCenterHtml = isBullseye || !res.topo
      ? '<div class="bullseye-emblem">' + L.nuggetSvg() + "</div>"
      : res.topo2
      ? '<div class="fifa-overlay" id="fifa-overlay"></div>' +
        '<div class="dual-flip-row">' +
          buildFlipSlot(res.topo, "") +
          '<span class="dual-flip-plus">+</span>' +
          buildFlipSlot(res.topo2, "-2") +
        "</div>"
      : '<div class="fifa-overlay" id="fifa-overlay"></div>' + buildFlipSlot(res.topo, "");

    const postGameChatHtml = isMatchEnd && state.mode !== "LOCAL"
      ? '<div class="postgame-chat" id="postgame-chat">' +
          '<div class="postgame-chat-head"><span>💬 ' + T("Chat Pós-Jogo") + '</span><small>' + T("Combinem se jogam outra!") + "</small></div>" +
          '<ul id="postgame-chat-log" class="chat-log postgame-chat-log" aria-live="polite"></ul>' +
          '<div class="postgame-quick-row">' +
            '<button type="button" class="chip-btn postgame-quick-btn" data-quick-chat="' + T("Bora outra! 🔥") + '">' + T("🔥 Bora outra!") + "</button>" +
            '<button type="button" class="chip-btn postgame-quick-btn" data-quick-chat="' + T("Só mais uma!") + '">' + T("✋ Só mais uma") + "</button>" +
            '<button type="button" class="chip-btn postgame-quick-btn" data-quick-chat="' + T("Tenho de ir, bom jogo! 👋") + '">' + T("👋 Tenho de ir") + "</button>" +
          "</div>" +
          '<form id="postgame-chat-form" class="chat-form">' +
            '<input id="postgame-chat-input" type="text" maxlength="200" autocomplete="off" placeholder="' + T("Escreve uma mensagem") + '" aria-label="' + T("Mensagem") + '" />' +
            '<button id="postgame-chat-send" class="btn-primary" type="submit">' + T("Enviar") + "</button>" +
          "</form>" +
        "</div>"
      : "";

    const eloBoxHtml = isMatchEnd ? buildEloBoxHtml(state) : "";
    const highlightHtml = isMatchEnd ? buildHighlightHtml(state, styledPlain) : "";
    const readyBoxHtml = isMatchEnd && state.mode !== "LOCAL" ? '<div class="rematch-ready-box" id="rematch-ready-box"></div>' : "";

    box.innerHTML =
      '<div class="pack-topbar">' +
        '<button type="button" class="pack-util-btn" id="btn-pack-mute">' + (UI.sfxMuted ? T("Sem som") : T("Som")) + "</button>" +
        '<span class="res-badge pending ' + badgeCls + '" id="res-badge">' + badgeText + "</span>" +
        T('<button type="button" class="pack-util-btn" id="btn-pack-skip">Saltar</button>') +
      "</div>" +
      '<div class="pack-stakes pending" id="pack-stakes">' +
        '<div class="pack-stakes-nums">' +
          T("<span>Apostador: <strong>") + styledPlain(res.apostador, true) + "</strong></span>" +
          T("<span>Vazas (T): <strong>") + res.total + "</strong></span>" +
          T("<span>Aposta (B): <strong>") + res.aposta + "</strong></span>" +
        "</div>" +
        '<div class="pack-stakes-callout">' + escapeHtml(stakesCalloutText(res)) + "</div>" +
      "</div>" +
      '<div class="pack-stage intro-active" id="pack-stage">' +
        '<div class="pack-rays"></div>' +
        '<div class="pack-shockwave" id="pack-shockwave"></div>' +
        '<div class="pack-flash" id="pack-flash"></div>' +
        '<div class="pack-sparks" id="pack-sparks"></div>' +
        stageCenterHtml +
        // Antes da carta: quanto fez e quanto apostou, em grande
        '<div class="stakes-intro" id="stakes-intro">' +
          '<div class="stakes-duel">' +
            '<div class="stakes-side" id="stakes-made"><span>' + (iAmBettor ? T("Fizeste") : styledPlain(res.apostador, true) + T(" fez")) + '</span><strong id="stakes-made-num">0</strong></div>' +
            '<div class="stakes-side bid" id="stakes-bid"><span>' + (iAmBettor ? T("Apostaste") : T("Apostou")) + '</span><strong>' + res.aposta + "</strong></div>" +
          "</div>" +
          '<div class="stakes-diff ' + (res.total < res.aposta ? "short" : "ahead") + '" id="stakes-diff">' + stakesDiffText(res) + "</div>" +
        "</div>" +
      "</div>" +
      '<div class="res-reveal-details pending" id="res-reveal-details">' +
        '<h3 class="res-title ' + (isMatchEnd ? "champion" : res.ganhou ? "win" : "lose") + '">' + headlineHtml + "</h3>" +
        '<p class="res-sub">' + sublineHtml + "</p>" +
        towerHtml +
        eloBoxHtml +
        mathHtml +
        scoresHtml +
        (isMatchEnd ? readyBoxHtml + actionsHtml + postGameChatHtml + highlightHtml + seriesHtml + awardsHtml + buildWinProbChartHtml(state) + reviewStripHtml : reviewStripHtml + actionsHtml) +
      "</div>";

    modal.classList.remove("hidden");
    if (readyBoxHtml) syncRematchReadyUI(state);
    if (postGameChatHtml && global.SuecaChat && global.SuecaChat.mountPostGame) {
      global.SuecaChat.mountPostGame(state);
    }

    const stageEl = $("pack-stage");
    const shockEl = $("pack-shockwave");
    const flashEl = $("pack-flash");
    const sparksEl = $("pack-sparks");
    const overlayEl = $("fifa-overlay");
    const flipStage = $("pack-flip-stage");
    const flipInner = $("res-flip-inner");
    const flipStage2 = $("pack-flip-stage-2");
    const flipInner2 = $("res-flip-inner-2");
    const detailsEl = $("res-reveal-details");
    const skipBtn = $("btn-pack-skip");
    const muteBtn = $("btn-pack-mute");

    const showStakes = () => {
      $("res-badge").classList.remove("pending");
      $("pack-stakes").classList.remove("pending");
      box.classList.add(isBullseye ? "theme-bullseye" : isLucky ? "theme-lucky" : "theme-unlucky");
    };
    const endIntro = () => {
      showStakes();
      $("stakes-intro").classList.add("done");
      if (stageEl) stageEl.classList.remove("intro-active");
    };

    let revealedDone = false;
    const finishReveal = () => {
      if (revealedDone) return;
      revealedDone = true;
      box.classList.add("reveal-done");
      UI.revealedKey = key;
      if (UI.state && UI.state.resolution) renderTable(UI.state);
      clearPackTimers();
      endIntro();
      if (skipBtn) skipBtn.style.visibility = "hidden";
      if (overlayEl) overlayEl.innerHTML = "";
      if (stageEl) {
        stageEl.classList.remove("charging", "dim-card");
        stageEl.classList.add("walkout");
      }
      if (shockEl) {
        shockEl.classList.remove("explode");
        void shockEl.offsetWidth;
        shockEl.classList.add("explode");
      }
      if (flashEl) {
        flashEl.classList.remove("burst");
        void flashEl.offsetWidth;
        flashEl.classList.add("burst");
      }
      box.classList.remove("modal-impact");
      void box.offsetWidth;
      box.classList.add("modal-impact");

      if (flipStage) {
        flipStage.classList.remove("levitate", "shaking");
        flipStage.classList.add("walkout-pop");
      }
      if (flipInner) flipInner.classList.add("revealed");
      if (flipStage2) {
        flipStage2.classList.remove("levitate", "shaking");
        flipStage2.classList.add("walkout-pop");
      }
      if (flipInner2) flipInner2.classList.add("revealed");
      spawnPackSparks(sparksEl, res.ganhou, isBullseye);
      A.setMood("normal"); // também corta os sons de suspense, se a pessoa saltou
      SFX.slam();
      document.body.classList.remove("quake");
      void document.body.offsetWidth;
      document.body.classList.add("quake");
      countUpFinal(res);
      const iWon = state.winners.includes(state.viewerSeat);
      const isUnluckyFail = res.tipo === "Unlucky" && !res.ganhou;
      UI.packTimers.push(setTimeout(() => SFX.verdict(res.ganhou, isBullseye, isUnluckyFail), 650));
      if (isMatchEnd) UI.packTimers.push(setTimeout(() => SFX.matchEnd(iWon), 2700));
      if (detailsEl) detailsEl.classList.remove("pending");
      global.SuecaConta.announce();
    };

    if (muteBtn) {
      muteBtn.addEventListener("click", () => {
        setMuted(!UI.sfxMuted);
        muteBtn.textContent = UI.sfxMuted ? T("Sem som") : T("Som");
      });
    }
    if (skipBtn) {
      skipBtn.addEventListener("click", () => finishReveal());
    }

    // Abertura: pontos feitos a contar, depois a aposta, depois a diferença
    A.setMood("tension");
    const later = (ms, fn) => UI.packTimers.push(setTimeout(fn, ms));
    later(350, () => $("stakes-made").classList.add("in"));
    const countSteps = Math.min(16, res.total);
    for (let i = 1; i <= countSteps; i++) {
      later(400 + i * 60, () => {
        $("stakes-made-num").textContent = Math.round((res.total * i) / countSteps);
        SFX.tick(i - 12);
      });
    }
    later(1750, () => {
      $("stakes-bid").classList.add("in");
      SFX.bid(res.premio);
    });
    later(2650, () => {
      $("stakes-diff").classList.add("in");
      SFX.tease(1, false);
    });

    const INTRO_MS = 4100;
    const rankMeta = (card) => {
      const r = card[0];
      const name =
        r === "A" ? T("ÁS · 11 PTS") :
        r === "7" ? T("MANILHA · 10 PTS") :
        r === "K" ? T("REI · 4 PTS") :
        r === "J" ? T("VALETE · 3 PTS") :
        r === "Q" ? T("DAMA · 2 PTS") :
        T("0 PONTOS");
      return { rank: r, name, high: r === "A" || r === "7", suit: E.SUIT_INFO[card[1]] };
    };
    const showSuitBeat = (card, tag) => {
      const m = rankMeta(card);
      if (stageEl) stageEl.classList.add("dim-card");
      if (overlayEl) {
        overlayEl.innerHTML = "";
        void overlayEl.offsetWidth;
        overlayEl.innerHTML =
          '<div class="fifa-beat">' +
            '<div class="fifa-beat-symbol ' + (m.suit.color === "red" ? "suit-red" : "suit-black") + '">' + L.suitSvg(card[1]) + "</div>" +
            '<div class="fifa-beat-sub">' + (tag ? tag + " · " : "") + T(m.suit.name) + "</div>" +
          "</div>";
      }
      SFX.tease(1, false);
    };
    const showRankBeat = (card, tag) => {
      const m = rankMeta(card);
      if (overlayEl) {
        overlayEl.innerHTML = "";
        void overlayEl.offsetWidth;
        overlayEl.innerHTML =
          '<div class="fifa-beat">' +
            '<div class="fifa-beat-symbol' + (m.high ? " rank-high" : "") + '">' + m.rank + "</div>" +
            '<div class="fifa-beat-sub">' + (tag ? tag + " · " : "") + m.name + "</div>" +
          "</div>";
      }
      SFX.tease(2, m.high);
    };

    if (isBullseye || !res.topo) {
      later(INTRO_MS, finishReveal);
    } else if (res.topo2) {
      // Monte Duplo: revela as 2 cartas em sequência com suspense FIFA para cada uma!
      later(INTRO_MS, endIntro);
      later(INTRO_MS + 450, () => {
        if (stageEl) stageEl.classList.add("charging");
        if (flipStage) { flipStage.classList.remove("levitate"); flipStage.classList.add("shaking"); }
        if (flipStage2) { flipStage2.classList.remove("levitate"); flipStage2.classList.add("shaking"); }
        A.setMood("tension");
        SFX.charge();
      });
      // Carta 1/2
      later(INTRO_MS + 900, () => showSuitBeat(res.topo, "1/2"));
      later(INTRO_MS + 1750, () => showRankBeat(res.topo, "1/2"));
      later(INTRO_MS + 2550, () => {
        if (stageEl) stageEl.classList.remove("dim-card");
        if (overlayEl) overlayEl.innerHTML = "";
        if (flipStage) { flipStage.classList.remove("shaking"); flipStage.classList.add("walkout-pop"); }
        if (flipInner) flipInner.classList.add("revealed");
        SFX.slam();
      });
      // Carta 2/2
      later(INTRO_MS + 3250, () => showSuitBeat(res.topo2, "2/2"));
      later(INTRO_MS + 4100, () => showRankBeat(res.topo2, "2/2"));
      later(INTRO_MS + 4950, () => finishReveal());
    } else {
      later(INTRO_MS, endIntro);

      // Passo 1 (0.55s): Carga + abanão + batida de suspense
      later(INTRO_MS + 550, () => {
        if (stageEl) stageEl.classList.add("charging");
        if (flipStage) {
          flipStage.classList.remove("levitate");
          flipStage.classList.add("shaking");
        }
        A.setMood("tension");
        SFX.charge();
      });

      // Passo 2 (1.05s): SÍMBOLO DO NAIPE aparece grande por cima da carta (estilo FIFA!)
      later(INTRO_MS + 1050, () => showSuitBeat(res.topo, ""));

      // Passo 3 (2.00s): NÚMERO / FIGURA aparece grande por cima da carta!
      later(INTRO_MS + 2000, () => showRankBeat(res.topo, ""));

      // Passo 4 (2.92s): EXPLOSÃO + ONDA DE CHOQUE + FLASH + CARTA REVELADA!
      later(INTRO_MS + 2920, () => finishReveal());
    }

    const nextBtn = $("btn-next-round");
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        clearPackTimers();
        UI.session.sendAction({ kind: "NEXT_ROUND" });
      });
    }
    const towerNextBtn = $("btn-tower-next");
    if (towerNextBtn && towerRes && towerRes.nextFloor) {
      towerNextBtn.addEventListener("click", () => {
        clearPackTimers();
        UI.lastResolutionKey = null;
        if (global.SuecaTorre) global.SuecaTorre.startFloor(towerRes.nextFloor.num);
      });
    }
    const rematchBtn = $("btn-rematch");
    if (rematchBtn) {
      rematchBtn.addEventListener("click", () => {
        clearPackTimers();
        UI.lastResolutionKey = null;
        UI.session.sendAction({ kind: "REMATCH" });
      });
    }
    const homeBtn = $("btn-res-home");
    if (homeBtn) homeBtn.addEventListener("click", leaveToHome);

    const reviewBtn = $("btn-open-review");
    if (reviewBtn && matchReview) {
      reviewBtn.addEventListener("click", () => {
        openReviewModal(matchReview, matchReview.rounds.length - 1);
      });
    }

    const dlBtn = $("btn-download-jsonl");
    if (dlBtn) {
      dlBtn.addEventListener("click", () => {
        const data = UI.session.exportJSONL();
        const blob = new Blob([data], { type: "application/x-ndjson" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "sueca_nuggers_partida_" + Date.now() + ".jsonl";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast(T("Registo .jsonl descarregado!"));
      });
    }
  }

  // --- Modal de Revisão da Ronda (estilo Chess.com — Modo Treino) ---

  function openReviewModal(matchRev, roundIdx) {
    const modal = $("modal-review");
    if (!modal || !matchRev || !matchRev.rounds.length) return;
    let activeIdx = Math.max(0, Math.min(matchRev.rounds.length - 1, roundIdx || 0));
    let onlyKey = false;

    const render = () => {
      const r = matchRev.rounds[activeIdx];
      $("review-modal-title").textContent = T("Revisão — Ronda ") + r.roundNumber;

      // Separadores por ronda (com a nota de performance de cada uma)
      const tabsEl = $("review-round-tabs");
      if (matchRev.rounds.length > 1) {
        tabsEl.classList.remove("hidden");
        tabsEl.innerHTML = matchRev.rounds.map((item, idx) =>
          '<button type="button" class="chip-btn review-rtab' + (idx === activeIdx ? " active" : "") + '" data-ridx="' + idx + '">' +
            "R" + item.roundNumber + " · " + item.performanceScore +
          "</button>"
        ).join("");
        tabsEl.querySelectorAll(".review-rtab").forEach((btn) => {
          btn.addEventListener("click", () => {
            activeIdx = Number(btn.dataset.ridx);
            render();
          });
        });
      } else {
        tabsEl.classList.add("hidden");
        tabsEl.innerHTML = "";
      }

      const hp = r.handProfile;
      const handCardsHtml = hp.hand.map((c) => {
        const s = E.SUIT_INFO[c[1]];
        const cls = "rv-card-tag suit-" + c[1] + (c[1] === hp.bestSuit ? " best-suit" : "");
        return '<span class="' + cls + '">' + c[0] + s.symbol + "</span>";
      }).join("");

      const gradeOrder = ["brilliant", "best", "good", "inaccuracy", "mistake", "blunder"];
      const gradeBarHtml = gradeOrder.map((gid) => {
        const g = global.SuecaReview.GRADES[gid];
        return (
          '<div class="rv-grade-stat ' + g.cls + (r.counts[gid] === 0 ? " zero" : "") + '">' +
            "<span>" + g.icon + " " + g.label + "</span>" +
            "<strong>" + r.counts[gid] + "</strong>" +
          "</div>"
        );
      }).join("");

      const filtered = onlyKey ? r.decisions.filter((d) => d.isKey) : r.decisions;
      const listHtml = filtered.length > 0
        ? filtered.map((d) =>
            '<article class="rv-move ' + d.grade.cls + '">' +
              '<div class="rv-move-head">' +
                '<span class="rv-phase">' + escapeHtml(d.phaseLabel) + "</span>" +
                '<span class="rv-grade-pill ' + d.grade.cls + '">' + d.grade.icon + " " + d.grade.label + "</span>" +
                '<span class="rv-loss">' + escapeHtml(d.lossLabel) + "</span>" +
              "</div>" +
              '<div class="rv-move-compare">' +
                "<span>" + T("Jogaste:") + " <strong>" + escapeHtml(d.played) + "</strong></span>" +
                (d.played !== d.best ? '<span class="rv-best">' + T("Melhor:") + " <strong>" + escapeHtml(d.best) + "</strong></span>" : "") +
              "</div>" +
              '<p class="rv-move-why">' + escapeHtml(d.explanation) + "</p>" +
            "</article>"
          ).join("")
        : '<p class="conta-note" style="text-align:center">' + T("Sem erros ou momentos críticos nesta ronda — jogaste limpíssimo!") + "</p>";

      const adjSign = r.handAdjBonus > 0 ? "+" + r.handAdjBonus : String(r.handAdjBonus);

      $("review-body").innerHTML =
        '<div class="rv-hero">' +
          '<div class="rv-kpi-grid">' +
            '<div class="rv-kpi main ' + r.perfBadge.cls + '">' +
              "<span>" + T("Performance") + "</span>" +
              "<strong>" + r.performanceScore + "<small>/100</small></strong>" +
              "<em>" + T(r.perfBadge.label) + "</em>" +
            "</div>" +
            '<div class="rv-kpi">' +
              "<span>" + T("Média Partida") + "</span>" +
              "<strong>" + matchRev.avgPerformance + "<small>/100</small></strong>" +
              "<em>" + matchRev.rounds.length + " " + (matchRev.rounds.length === 1 ? T("ronda") : T("rondas")) + "</em>" +
            "</div>" +
            '<div class="rv-kpi">' +
              "<span>" + T("Precisão") + "</span>" +
              "<strong>" + r.decisionAccuracy + "%</strong>" +
              "<em>" + T("Bónus da mão:") + " " + adjSign + "</em>" +
            "</div>" +
          "</div>" +
          '<div class="rv-hand-box">' +
            '<div class="rv-hand-top">' +
              '<span class="rv-hand-tier ' + hp.tierCls + '">' + T(hp.tier) + " (" + T("força") + " " + hp.note + ")</span>" +
              '<span class="rv-hand-exp">' + T("Esperado nas vazas:") + " ~" + hp.expectedPts + " pts</span>" +
            "</div>" +
            '<div class="rv-hand-cards">' + handCardsHtml + "</div>" +
            '<div class="rv-hand-tags">' + hp.tags.map((x) => "<span>" + escapeHtml(x) + "</span>").join("") + "</div>" +
            '<p class="rv-hand-note">' + escapeHtml(r.handDeltaNote) + "</p>" +
          "</div>" +
          '<div class="rv-grade-bar">' + gradeBarHtml + "</div>" +
        "</div>" +
        '<div class="rv-filter-row">' +
          '<button type="button" class="chip-btn' + (!onlyKey ? " active" : "") + '" id="rv-filter-all">' + T("Todas as jogadas") + " (" + r.decisions.length + ")</button>" +
          '<button type="button" class="chip-btn' + (onlyKey ? " active" : "") + '" id="rv-filter-key">' + T("Erros e destaques") + " (" + r.decisions.filter((d) => d.isKey).length + ")</button>" +
        "</div>" +
        '<div class="rv-moves-list">' + listHtml + "</div>";

      $("rv-filter-all").addEventListener("click", () => { onlyKey = false; render(); });
      $("rv-filter-key").addEventListener("click", () => { onlyKey = true; render(); });
    };

    render();
    modal.classList.remove("hidden");
  }

  // --- Emotes ---

  function onEmote(seat, text) {
    if (seat === "SPEC") {
      SFX.emote(text);
      showToast("👀 " + text);
      return;
    }
    if (isMuted(seat)) return;
    SFX.emote(text);
    text = T(text); // na rede viaja em português
    // Com o resultado aberto a mesa fica tapada: a fala aparece por cima
    if (UI.state && !$("modal-round-end").classList.contains("hidden")) {
      showToast(shortName(UI.state, seat) + ": " + text);
    }
    if (UI.activeEmotes[seat]) clearTimeout(UI.activeEmotes[seat].timer);
    UI.activeEmotes[seat] = {
      text,
      timer: setTimeout(() => {
        delete UI.activeEmotes[seat];
        if (UI.state && UI.state.phase !== "LOBBY") renderTable(UI.state);
      }, 2800),
    };
    if (UI.state && UI.state.phase !== "LOBBY") renderTable(UI.state);
  }

  function onConnecting(busy, label) {
    const btnCreate = $("btn-create-room");
    const btnJoin = $("btn-join-room");
    if (btnCreate) {
      btnCreate.disabled = busy;
      btnCreate.textContent = busy && UI.session && UI.session.mode === "ONLINE_HOST" ? (label || T("A abrir sala...")) : T("Criar Mesa Online");
    }
    if (btnJoin) {
      btnJoin.disabled = busy;
      btnJoin.textContent = busy && UI.session && UI.session.mode === "ONLINE_GUEST" ? (label || T("A ligar...")) : T("Entrar na Mesa");
    }
    syncPublicList();
  }

  global.SuecaUI = {
    buildCardHtml,
    showToast,
    escapeHtml,
    copyText,
    /** Sala onde ainda dá para convidar alguém: só o anfitrião, antes de começar e com cadeira livre. */
    openRoom: () => {
      const s = UI.state;
      if (!s || s.phase !== "LOBBY" || s.mode !== "ONLINE_HOST") return "";
      const list = s.isItaliana5 ? E.JOGADORES_5 : s.isClassic4 ? E.JOGADORES_4 : E.JOGADORES;
      return list.some((seat) => s.seats[seat] && !s.seats[seat].isBot && !s.seats[seat].connected) ? s.roomCode : "";
    },
    /** Aceitar um convite: um treino a meio fica guardado para continuar depois. */
    joinRoom: (room) => {
      const name = $("input-player-name").value.trim() || T("Amigo");
      leaveToHome();
      UI.session.joinOnlineRoom(room, name);
    },
    // O que os amigos veem ao lado do nome
    activity: () =>
      !UI.state ? "No menu"
        : UI.state.phase === "LOBBY" ? "Numa sala online"
        : UI.state.mode === "LOCAL" ? "A treinar contra bots" : "A jogar online",
    atTable: () => !!UI.state && UI.state.phase !== "LOBBY",
    sendEmote: (text) => UI.session.sendEmote(text),
    sendChat: (text, meta) => UI.session.sendChat(text, meta),
    chatReady: () => UI.session.chatReady(),
    state: () => UI.state,
    roundLogs: () => (UI.session ? UI.session.getRoundLogs() : []),
    profileOf: (seat) => UI.session.profiles[seat] || null,
    profiles: () => (UI.session ? UI.session.profiles : {}),
    shareProfile: () => { if (UI.session) UI.session.shareProfile(); },
    sendFriend: (seat, body) => UI.session.sendFriend(seat, body),
    removePlayer: (seat) => UI.session.removePlayer(seat),
    seatStyle,
    renderStyledName,
    styledSeat,
    titleTagHtml,
    refreshHomeNamePreview,
    refreshActiveView: () => {
      refreshHomeNamePreview();
      if (!UI.state) return;
      if (UI.state.phase === "LOBBY") renderLobby(UI.state);
      else renderTable(UI.state);
    },
    isMuted,
    setMuted: (seat, on) => {
      if (on) UI.muted[seat] = UI.state.seats[seat].name;
      else delete UI.muted[seat];
      if (UI.state.phase === "LOBBY") renderLobby(UI.state);
      else renderTable(UI.state);
    },
    redrawCards: () => {
      UI.handKey = null;
      if (UI.state && UI.state.phase !== "LOBBY") renderTable(UI.state);
    },
    startBossFloor: (floor) => {
      const name = $("input-player-name").value.trim() || T("Tu");
      saveName(name);
      UI.lastResolutionKey = null;
      const revSel = $("select-practice-review");
      UI.session.startBossMatch({
        playerName: name,
        floor,
        review: revSel ? revSel.value === "on" : false,
      });
    },
  };

  // --- Boot ---

  document.addEventListener("DOMContentLoaded", () => {
    UI.session = new N.SessionManager({
      onState: onStateUpdate,
      onStatus: (msg, isErr) => showToast(msg, isErr),
      onEmote,
      onConnecting,
      onChat: (seat, text, name, style) => global.SuecaChat.add(UI.state, seat, text, name, style),
      onChatReady: () => global.SuecaChat.render(UI.state),
      getProfile: (room) => global.SuecaConta.getProfile(room),
      onProfiles: () => {
        global.SuecaPerfil.refresh();
        if (UI.state) {
          if (UI.state.phase === "LOBBY") renderLobby(UI.state);
          else renderTable(UI.state);
        }
      },
      onFriend: (seat, body) => global.SuecaPerfil.onFriend(seat, body),
      onCanReturn: (room) => {
        setLastRoom(room);
        renderResumePanel();
      },
    });
    initHome();
    setInterval(tickClock, 200);
    window.addEventListener("resize", () => {
      if (UI.state && UI.state.phase !== "LOBBY") renderTable(UI.state);
    });
  });
})(window);
