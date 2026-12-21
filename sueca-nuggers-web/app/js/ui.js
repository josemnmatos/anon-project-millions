/* Sueca Nuggers — Controlador de Interface (Mobile-first & Desktop) */
(function (global) {
  "use strict";

  const E = global.SuecaEngine;
  const B = global.SuecaBots;
  const N = global.SuecaNet;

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
  };

  function sendGuardedAction(action) {
    if (UI.actionLocked) return;
    UI.actionLocked = true;
    UI.session.sendAction(action);
    setTimeout(() => { UI.actionLocked = false; }, 650);
  }

  // --- Utilitários de UI ---

  function showToast(msg, isError) {
    const container = $("toast-container");
    const el = document.createElement("div");
    el.className = "toast" + (isError ? " error" : "");
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s";
      setTimeout(() => el.remove(), 260);
    }, 3200);
  }

  function showScreen(name) {
    for (const id of ["screen-home", "screen-lobby", "screen-table"]) {
      $(id).classList.toggle("active", id === "screen-" + name);
    }
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function seatName(state, seat) {
    if (!state || !state.seats || !state.seats[seat]) return seat;
    return state.seats[seat].name;
  }

  function relativeSeats(mySeat) {
    // Ordem anti-horária: Eu (baixo) -> Direita (seguinte) -> Esquerda (anterior)
    const me = mySeat || "A";
    return {
      bottom: me,
      right: E.seguinte(me),
      left: E.anterior(me),
    };
  }

  function buildCardHtml(card, opts) {
    opts = opts || {};
    const rank = card[0];
    const suitCode = card[1];
    const suit = E.SUIT_INFO[suitCode];
    const pts = E.VALOR[rank];
    const classes = ["pcard"];
    if (suit.color === "red") classes.push("red");
    if (opts.isTrump) classes.push("is-trump");
    if (opts.playable) classes.push("playable");
    if (opts.disabled) classes.push("disabled-card");
    if (opts.selectedDiscard) classes.push("selected-discard");
    if (opts.trickCard) classes.push("trick-card");
    if (opts.winnerGlow) classes.push("winner-glow");

    let tagHtml = "";
    if (opts.selectedDiscard) {
      tagHtml = '<span class="pcard-tag discard">Descartar</span>';
    } else if (opts.drawnNew) {
      tagHtml = '<span class="pcard-tag drawn">Nova</span>';
    }

    const ptsBadge = pts > 0 ? '<span class="pcard-pts-dot">' + pts + "</span>" : "";

    return (
      '<div class="' + classes.join(" ") + '" data-card="' + card + '" role="button" tabindex="0" aria-label="' + rank + " de " + suit.name + '">' +
        tagHtml +
        ptsBadge +
        '<div class="pcard-corner tl"><span class="pcard-rank">' + rank + '</span><span class="pcard-suit-sm">' + suit.symbol + "</span></div>" +
        '<div class="pcard-center">' + suit.symbol + "</div>" +
        '<div class="pcard-corner br"><span class="pcard-rank">' + rank + '</span><span class="pcard-suit-sm">' + suit.symbol + "</span></div>" +
      "</div>"
    );
  }

  function populateBotSelect(selectEl, defaultId) {
    selectEl.innerHTML = "";
    for (const bot of B.BOT_CATALOG) {
      const opt = document.createElement("option");
      opt.value = bot.id;
      opt.textContent = bot.label;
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

  // --- Inicialização de Eventos do Menu ---

  function initHome() {
    $("input-player-name").value = getSavedName();
    populateBotSelect($("select-bot-b"), "HA-P2-DAG");
    populateBotSelect($("select-bot-c"), "HA-B");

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
          ? "Vence a maior pontuação (Regra v2)"
          : "Partilha de vitória com ≥ 10 pts (Regra v1)";
    });

    // Iniciar Practice Mode
    $("btn-start-practice").addEventListener("click", () => {
      const name = $("input-player-name").value.trim() || "Tu";
      saveName(name);
      UI.lastResolutionKey = null;
      UI.session.startPractice({
        playerName: name,
        botB: $("select-bot-b").value,
        botC: $("select-bot-c").value,
        desempate: $("select-practice-rule").value,
        showPoints: $("select-practice-points").value === "visible",
      });
    });

    // Criar Mesa Online
    $("btn-create-room").addEventListener("click", () => {
      const name = $("input-player-name").value.trim() || "Anfitrião";
      saveName(name);
      UI.lastResolutionKey = null;
      UI.session.createOnlineRoom({
        playerName: name,
        desempate: $("select-online-rule").value,
        showPoints: $("select-online-points").value === "visible",
      });
    });

    // Entrar numa Mesa Online
    const triggerJoin = () => {
      const name = $("input-player-name").value.trim() || "Amigo";
      const code = N.parseRoomCode($("input-room-code").value);
      $("input-room-code").value = code;
      if (code.length < 4) {
        showToast("Escreve o código da sala (5 letras/números) ou cola o link de convite.", true);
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
      copyText(UI.state.roomCode, "Código copiado: " + UI.state.roomCode);
    });
    $("btn-copy-link").addEventListener("click", () => {
      if (!UI.state || !UI.state.roomCode) return;
      if (window.location.protocol === "file:") {
        copyText(
          UI.state.roomCode,
          "Código copiado (" + UI.state.roomCode + ")! Para link direto no WhatsApp, abre a versão publicada online (Vercel/Netlify)."
        );
        return;
      }
      const base = window.location.origin + window.location.pathname;
      const url = base + "?sala=" + encodeURIComponent(UI.state.roomCode);
      copyText(url, "Link de convite copiado! Cola no WhatsApp.");
    });

    // Mesa buttons
    $("btn-table-menu").addEventListener("click", () => {
      if (confirm("Queres sair da partida atual e voltar ao menu?")) {
        leaveToHome();
      }
    });

    $("btn-home-rules").addEventListener("click", () => $("modal-rules").classList.remove("hidden"));
    $("btn-table-rules").addEventListener("click", () => $("modal-rules").classList.remove("hidden"));
    $("btn-close-rules").addEventListener("click", () => $("modal-rules").classList.add("hidden"));
    $("modal-rules").addEventListener("click", (e) => {
      if (e.target === $("modal-rules")) $("modal-rules").classList.add("hidden");
    });

    $("btn-last-trick").addEventListener("click", openLastTrickModal);
    $("btn-close-last-trick").addEventListener("click", () => $("modal-last-trick").classList.add("hidden"));
    $("modal-last-trick").addEventListener("click", (e) => {
      if (e.target === $("modal-last-trick")) $("modal-last-trick").classList.add("hidden");
    });

    $("btn-emote-toggle").addEventListener("click", () => {
      $("emote-bar").classList.toggle("hidden");
    });
    document.querySelectorAll(".emote-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        UI.session.sendEmote(btn.dataset.emote);
        $("emote-bar").classList.add("hidden");
      });
    });

    // Verificar parâmetro ?sala=XXXXX no link de convite
    const params = new URLSearchParams(window.location.search);
    const salaParam = params.get("sala");
    if (salaParam) {
      $("input-room-code").value = salaParam.toUpperCase().slice(0, 6);
      const joinTab = document.querySelector('.mode-tab[data-tab="join"]');
      if (joinTab) joinTab.click();
      showToast("Código de sala detetado! Escreve o teu nome e carrega em Entrar.");
    }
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
      showToast("Copia manualmente: " + text);
    }
    ta.remove();
  }

  function leaveToHome() {
    UI.session.destroy();
    UI.state = null;
    UI.selectedDiscards.clear();
    UI.lastResolutionKey = null;
    $("modal-round-end").classList.add("hidden");
    $("modal-last-trick").classList.add("hidden");
    showScreen("home");
  }

  // --- Renderização Principal ---

  function onStateUpdate(state) {
    UI.actionLocked = false;
    const prev = UI.state;
    UI.state = state;

    if (!state) {
      UI.selectedDiscards.clear();
      UI.lastResolutionKey = null;
      $("modal-round-end").classList.add("hidden");
      $("modal-last-trick").classList.add("hidden");
      showScreen("home");
      return;
    }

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
        UI.draftBid = state.minBid || 45;
        if (state.roundNumber === 1) UI.lastResolutionKey = null;
      }
    } else if (state.phase === "AUCTION") {
      const minB = state.minBid || 45;
      if (UI.draftBid < minB) UI.draftBid = minB;
    }

    // Toasts de eventos importantes (ex.: Todos Passam -> Sorteio 45)
    if (state.bannerEvent && state.bannerEvent.type === "FORCED_45") {
      const bKey = state.roundNumber + "-FORCED_45";
      if (UI.lastBannerKey !== bKey) {
        UI.lastBannerKey = bKey;
        showToast("Todos passaram! Sorteio: " + seatName(state, state.bannerEvent.seat) + " fica com 45.");
      }
    }

    showScreen("table");
    renderTable(state);
  }

  // --- Render Lobby ---

  function renderLobby(state) {
    $("lobby-room-code").textContent = state.roomCode || "-----";
    $("lobby-rule-pill").textContent =
      "Regra: " + (state.desempate === "maior" ? "Maior (v2)" : "Todos (v1)") +
      (state.showPoints ? " · Pts visíveis" : " · Original");

    const isHost = state.mode === "ONLINE_HOST";
    $("lobby-host-controls").classList.toggle("hidden", !isHost);
    $("lobby-guest-wait").classList.toggle("hidden", isHost);

    const list = $("lobby-seats-list");
    list.innerHTML = "";
    for (const seat of E.JOGADORES) {
      const cfg = state.seats[seat];
      const row = document.createElement("div");
      row.className = "lobby-seat-row";

      const dotCls = cfg.isBot ? "bot" : cfg.connected ? "online" : "";
      const roleDesc = seat === "A" ? "Anfitrião" : cfg.isBot ? "Bot" : cfg.connected ? "Ligado" : "Vaga livre";

      let controlsHtml = "";
      if (isHost && seat !== "A") {
        const botOptions = B.BOT_CATALOG.map(
          (b) => '<option value="' + b.id + '"' + (cfg.botType === b.id ? " selected" : "") + ">" + b.short + " (" + b.id + ")</option>"
        ).join("");
        controlsHtml =
          '<div class="lobby-seat-controls">' +
            (cfg.isBot
              ? '<select class="compact-select seat-bot-select" data-seat="' + seat + '" style="min-width:110px">' + botOptions + "</select>" +
                '<button class="btn-ghost btn-sm seat-toggle-human" data-seat="' + seat + '" type="button">Abrir p/ Amigo</button>'
              : '<button class="btn-secondary btn-sm seat-toggle-bot" data-seat="' + seat + '" type="button">+ Por Bot</button>') +
          "</div>";
      } else {
        controlsHtml = '<span class="pill-badge">' + roleDesc + "</span>";
      }

      row.innerHTML =
        '<div class="lobby-seat-info">' +
          '<span class="seat-dot ' + dotCls + '"></span>' +
          '<div><strong>' + escapeHtml(cfg.name) + '</strong><div style="font-size:0.75rem;color:var(--text-muted)">Cadeira ' + seat + " · " + roleDesc + "</div></div>" +
        "</div>" +
        controlsHtml;

      list.appendChild(row);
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
  }

  // --- Render Mesa de Jogo ---

  function renderTable(state) {
    const rel = relativeSeats(state.viewerSeat);

    // 1. Topbar
    $("hud-round").textContent = "Ronda " + state.roundNumber;
    const roomTag = $("hud-room-tag");
    if (state.roomCode) {
      roomTag.textContent = "Sala " + state.roomCode;
      roomTag.classList.remove("hidden");
    } else {
      roomTag.classList.add("hidden");
    }

    // Scoreboard (nomes curtos no mobile para caberem os 3 sem cortar)
    const sb = $("hud-scoreboard");
    const isNarrow = window.innerWidth <= 480;
    sb.innerHTML = E.JOGADORES.map((seat) => {
      const pts = state.scores[seat];
      const isMe = seat === state.viewerSeat;
      const cls = "score-pill" + (isMe ? " me" : "") + (pts >= 8 ? " danger-near" : "");
      let rawName = seatName(state, seat);
      if (isNarrow) {
        rawName = rawName.replace(/^Bot\s+/i, "").slice(0, 5);
      } else {
        rawName = rawName.slice(0, 10);
      }
      return '<div class="' + cls + '"><span>' + escapeHtml(rawName) + '</span><span class="sc-val">' + pts + "</span></div>";
    }).join("");

    // Botão Última Vaza
    $("btn-last-trick").classList.toggle("hidden", !state.lastTrick || state.phase === "AUCTION");

    // 2. Adversários
    renderOpponent($("opp-left"), state, rel.left);
    renderOpponent($("opp-right"), state, rel.right);

    // 3. Faixa de Contrato / Trunfo
    renderContractStrip(state);

    // 4. Monte
    const showMonte = state.phase !== "LOBBY";
    $("monte-widget").classList.toggle("hidden", !showMonte);
    $("monte-count").textContent = "Monte: " + state.monteRemaining;

    // 5. Painel Central (Auction / Trump / Exchange / Trick)
    $("panel-auction").classList.toggle("hidden", state.phase !== "AUCTION");
    $("panel-trump").classList.toggle("hidden", state.phase !== "TRUMP");
    $("panel-exchange").classList.toggle("hidden", state.phase !== "EXCHANGE");
    const isTrickPhase = state.phase === "PLAY" || state.phase === "TRICK_END";
    $("panel-trick").classList.toggle("hidden", !isTrickPhase);

    if (state.phase === "AUCTION") renderAuctionPanel(state);
    else if (state.phase === "TRUMP") renderTrumpPanel(state);
    else if (state.phase === "EXCHANGE") renderExchangePanel(state);
    else if (isTrickPhase) renderTrickArena(state, rel);

    // 6. Minha zona e mão
    renderMyMeta(state);
    renderMyHand(state);

    // 7. Modal de fim de ronda / partida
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
    const isTurn = state.currentTurn === seat;
    container.className = "opponent-card" + (isTurn ? " active-turn" : "");

    const dealerHtml = state.dealer === seat ? '<span class="dealer-badge" title="Distribuidor">D</span>' : "";
    let roleHtml = "";
    if (state.apostador) {
      roleHtml = state.apostador === seat
        ? '<span class="role-tag apostador">👑 Apostador</span>'
        : '<span class="role-tag defensor">🛡️ Defesa</span>';
    }

    const lastAct = lastAuctionActionFor(state, seat);
    let bubbleHtml = "";
    if (lastAct) {
      bubbleHtml = lastAct.bid === null
        ? '<div class="bid-bubble pass">Passou</div>'
        : '<div class="bid-bubble">Licitou ' + lastAct.bid + " (" + E.premio(lastAct.bid) + " pt" + (E.premio(lastAct.bid) > 1 ? "s" : "") + ")</div>";
    }

    const emote = UI.activeEmotes[seat];
    const emoteHtml = emote ? '<div class="emote-float">' + escapeHtml(emote.text) + "</div>" : "";

    let reconnectHtml = "";
    if (state.mode === "ONLINE_HOST" && !cfg.isBot && !cfg.connected) {
      reconnectHtml = '<button class="btn-danger btn-sm btn-replace-bot" data-seat="' + seat + '" type="button" style="margin-top:4px;font-size:0.7rem;padding:3px 7px">Desligado · Por Bot</button>';
    }

    container.innerHTML =
      emoteHtml +
      '<div class="opp-top">' +
        '<div class="opp-name-wrap">' + dealerHtml + '<span class="opp-name">' + escapeHtml(cfg.name) + "</span></div>" +
        roleHtml +
      "</div>" +
      '<div class="opp-bottom">' +
        '<span><strong style="color:var(--gold-bright)">' + state.scores[seat] + "</strong>/10 pts</span>" +
        '<span class="opp-cards-mini">🃏 ' + state.handCounts[seat] + " · " + state.tricksWon[seat] + " vz</span>" +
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
    if (!state.apostador) {
      strip.classList.add("hidden");
      return;
    }
    strip.classList.remove("hidden");

    const parts = [];
    parts.push('<span class="contract-item">👑 ' + escapeHtml(seatName(state, state.apostador)) + ": <strong style=\"color:var(--gold-bright)\">" + state.aposta + "</strong> (" + state.premio + " pt" + (state.premio > 1 ? "s" : "") + ")</span>");

    if (state.trump) {
      const s = E.SUIT_INFO[state.trump];
      parts.push('<span class="contract-item">Trunfo: <span class="trump-pill ' + (s.color === "red" ? "red" : "") + '">' + s.symbol + " " + s.name + "</span></span>");
    }

    if (state.phase === "PLAY" || state.phase === "TRICK_END") {
      parts.push('<span class="contract-item">Trocou: ' + state.exchangeCount + "</span>");
      parts.push('<span class="contract-item">Vaza ' + state.trickNumber + "/10</span>");
      if (state.visibleTrickPoints !== null) {
        parts.push('<span class="contract-item" style="color:#7ef2ad">Pts vazas: <strong>' + state.visibleTrickPoints + "</strong></span>");
      } else {
        parts.push('<span class="contract-item" style="color:var(--text-muted)">🔒 Pts ocultos</span>');
      }
    }

    strip.innerHTML = parts.join("");
  }

  // --- Painel de Leilão ---

  function renderAuctionPanel(state) {
    const panel = $("panel-auction");
    const myTurn = state.currentTurn === state.viewerSeat;
    const minBid = state.minBid;
    const curBid = state.currentBid;
    const curLeader = state.currentLeader;

    const trail = state.auctionHistory.slice(-6).map((h) => {
      const name = seatName(state, h.seat).split(" ")[0];
      return h.bid === null
        ? '<span class="trail-pill">' + escapeHtml(name) + ": Passou</span>"
        : '<span class="trail-pill bid">' + escapeHtml(name) + ": " + h.bid + "</span>";
    }).join("");

    const statusHtml =
      '<div class="auction-status-box">' +
        '<span>' + (curBid ? "Aposta atual: <strong style=\"color:var(--gold-bright)\">" + curBid + "</strong> (" + escapeHtml(seatName(state, curLeader)) + ")" : "Sem apostas ainda (mín. 45)") + "</span>" +
        '<span class="pill-badge">' + (curBid ? E.premio(curBid) + " pt" + (E.premio(curBid) > 1 ? "s" : "") : "1 pt") + "</span>" +
      "</div>";

    if (!myTurn) {
      panel.innerHTML =
        '<div class="panel-title-row"><h3 class="panel-title">Leilão em curso</h3><span class="pill-badge">Vez de ' + escapeHtml(seatName(state, state.currentTurn)) + "</span></div>" +
        statusHtml +
        (trail ? '<div class="auction-trail">' + trail + "</div>" : "");
      return;
    }

    const draft = Math.max(minBid, Math.min(115, UI.draftBid));
    UI.draftBid = draft;
    const draftPremio = E.premio(draft);
    const minPremio = E.premio(minBid);
    const crossedTier = curBid !== null && draftPremio > E.premio(curBid);
    const nextTierBid = E.LIMIARES.find((x) => x > minBid && x <= 115);

    const quickBtns = [];
    quickBtns.push({ label: "Mín " + minBid, val: minBid });
    if (minBid + 2 <= 115) quickBtns.push({ label: "+2 (" + (minBid + 2) + ")", val: minBid + 2 });
    if (minBid + 5 <= 115) quickBtns.push({ label: "+5 (" + (minBid + 5) + ")", val: minBid + 5 });
    if (nextTierBid && nextTierBid !== minBid) {
      quickBtns.push({ label: nextTierBid + " (" + E.premio(nextTierBid) + " pts)", val: nextTierBid });
    }

    panel.innerHTML =
      '<div class="panel-title-row"><h3 class="panel-title">A tua vez no leilão</h3><span class="turn-pill">Licita ou Passa</span></div>' +
      statusHtml +
      (trail ? '<div class="auction-trail">' + trail + "</div>" : "") +
      '<div class="bid-stepper-row">' +
        '<button type="button" class="step-btn" id="btn-bid-minus">−</button>' +
        '<div class="bid-value-display">' +
          '<div class="bid-big-num" id="bid-num-label">' + draft + "</div>" +
          '<div class="bid-tier-sub' + (crossedTier ? " tier-jump" : "") + '" id="bid-tier-label">' +
            "Prémio: " + draftPremio + " pt" + (draftPremio > 1 ? "s" : "") + (crossedTier ? " ⚠ Novo escalão!" : "") +
          "</div>" +
        "</div>" +
        '<button type="button" class="step-btn" id="btn-bid-plus">+</button>' +
      "</div>" +
      '<input type="range" id="bid-slider" min="' + minBid + '" max="115" value="' + draft + '" />' +
      '<div class="quick-bids">' +
        quickBtns.map((q) => '<button type="button" class="chip-btn quick-bid-btn" data-val="' + q.val + '">' + q.label + "</button>").join("") +
      "</div>" +
      '<div class="auction-cta-row">' +
        '<button type="button" class="btn-secondary" id="btn-auction-pass">Passar</button>' +
        '<button type="button" class="btn-primary" id="btn-auction-bid">Licitar ' + draft + "</button>" +
      "</div>";

    const syncDraft = (val) => {
      const clamped = Math.max(minBid, Math.min(115, val));
      UI.draftBid = clamped;
      const pr = E.premio(clamped);
      const jump = curBid !== null && pr > E.premio(curBid);
      $("bid-num-label").textContent = clamped;
      const tLbl = $("bid-tier-label");
      tLbl.textContent = "Prémio: " + pr + " pt" + (pr > 1 ? "s" : "") + (jump ? " ⚠ Novo escalão!" : "");
      tLbl.className = "bid-tier-sub" + (jump ? " tier-jump" : "");
      $("bid-slider").value = clamped;
      $("btn-auction-bid").textContent = "Licitar " + clamped;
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
  }

  // --- Painel de Trunfo ---

  function renderTrumpPanel(state) {
    const panel = $("panel-trump");
    const isMine = state.apostador === state.viewerSeat;

    if (!isMine) {
      panel.innerHTML =
        '<div class="panel-title-row"><h3 class="panel-title">Escolha de Trunfo</h3></div>' +
        '<p class="pane-intro" style="text-align:center"><strong>' + escapeHtml(seatName(state, state.apostador)) + "</strong> venceu o leilão a <strong>" + state.aposta + "</strong> e está a anunciar o trunfo...</p>";
      return;
    }

    const counts = { C: 0, E: 0, O: 0, P: 0 };
    for (const c of state.myHand) counts[c[1]] += 1;

    panel.innerHTML =
      '<div class="panel-title-row"><h3 class="panel-title">Escolhe o Trunfo</h3><span class="pill-badge">Aposta ' + state.aposta + " (" + state.premio + " pt" + (state.premio > 1 ? "s" : "") + ")</span></div>" +
      '<p class="pane-intro" style="font-size:0.82rem">Anuncia o trunfo antes de trocar cartas com o monte:</p>' +
      '<div class="trump-grid">' +
        E.NAIPES.map((n) => {
          const s = E.SUIT_INFO[n];
          return (
            '<button type="button" class="trump-btn ' + (s.color === "red" ? "red" : "") + '" data-suit="' + n + '">' +
              '<span><span class="suit-icon">' + s.symbol + "</span> " + s.name + "</span>" +
              '<span class="suit-count">' + counts[n] + " cartas</span>" +
            "</button>"
          );
        }).join("") +
      "</div>";

    panel.querySelectorAll(".trump-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        sendGuardedAction({ kind: "TRUMP", suit: btn.dataset.suit });
      });
    });
  }

  // --- Painel de Trocas ---

  function renderExchangePanel(state) {
    const panel = $("panel-exchange");
    const isMine = state.apostador === state.viewerSeat;

    if (!isMine) {
      panel.innerHTML =
        '<div class="panel-title-row"><h3 class="panel-title">Troca com o Monte</h3></div>' +
        '<p class="pane-intro" style="text-align:center"><strong>' + escapeHtml(seatName(state, state.apostador)) + "</strong> está a decidir quantas cartas trocar (0 a 3)...</p>";
      return;
    }

    const k = UI.selectedDiscards.size;
    panel.innerHTML =
      '<div class="panel-title-row"><h3 class="panel-title">Trocar com o Monte</h3><span class="pill-badge">' + k + "/3 selecionadas</span></div>" +
      '<p class="pane-intro" style="font-size:0.82rem">Toca nas cartas da tua mão que queres descartar (ficam fora do jogo) e compra igual número do topo do monte.</p>' +
      '<div class="auction-cta-row">' +
        '<button type="button" class="btn-secondary" id="btn-go-hand">Ir de Mão (0)</button>' +
        '<button type="button" class="btn-primary" id="btn-confirm-exchange"' + (k === 0 ? " disabled" : "") + ">Trocar " + k + " carta" + (k === 1 ? "" : "s") + "</button>" +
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

  function renderTrickArena(state, rel) {
    const slots = {
      [rel.left]: $("trick-slot-left"),
      [rel.right]: $("trick-slot-right"),
      [rel.bottom]: $("trick-slot-bottom"),
    };
    for (const key in slots) slots[key].innerHTML = "";

    const winnerSeat = state.phase === "TRICK_END" && state.lastTrick ? state.lastTrick.winner : null;
    for (const play of state.currentTrick) {
      const slot = slots[play.seat];
      if (!slot) continue;
      slot.innerHTML = buildCardHtml(play.card, {
        isTrump: play.card[1] === state.trump,
        trickCard: true,
        winnerGlow: winnerSeat === play.seat,
      });
    }

    const banner = $("trick-banner");
    if (state.phase === "TRICK_END" && winnerSeat) {
      banner.textContent = "Vaza para " + seatName(state, winnerSeat) + "!";
      banner.classList.remove("hidden");
    } else {
      banner.classList.add("hidden");
    }
  }

  // --- Minha Barra e Mão ---

  function renderMyMeta(state) {
    const me = state.viewerSeat;
    const isTurn = state.currentTurn === me;
    const dealerHtml = state.dealer === me ? '<span class="dealer-badge" title="Distribuidor">D</span>' : "";

    let roleHtml = "";
    if (state.apostador) {
      roleHtml = state.apostador === me
        ? '<span class="role-tag apostador">👑 Apostador</span>'
        : '<span class="role-tag defensor">🛡️ Defesa</span>';
    }

    let turnHtml = "";
    if (isTurn) {
      const label =
        state.phase === "AUCTION" ? "Tua vez no leilão" :
        state.phase === "TRUMP" ? "Escolhe o trunfo" :
        state.phase === "EXCHANGE" ? "Troca cartas" :
        "A tua vez de jogar!";
      turnHtml = '<span class="turn-pill">' + label + "</span>";
    }

    const discardsHtml =
      state.myDiscards && state.myDiscards.length > 0
        ? '<span class="discards-pill" title="Só tu vês os teus descartes">Descartes: ' + state.myDiscards.map(E.formatCardText).join(" ") + "</span>"
        : '<span style="color:var(--text-muted);font-size:0.78rem">' + state.tricksWon[me] + " vazas · <strong>" + state.scores[me] + "</strong>/10 pts</span>";

    const emote = UI.activeEmotes[me];
    const emoteHtml = emote ? '<span class="emote-float" style="position:static">' + escapeHtml(emote.text) + "</span>" : "";

    $("my-meta-row").innerHTML =
      '<div class="my-name-group">' + dealerHtml + "<strong>" + escapeHtml(seatName(state, me)) + "</strong>" + roleHtml + turnHtml + emoteHtml + "</div>" +
      discardsHtml;
  }

  function renderMyHand(state) {
    const tray = $("my-hand");
    const cards = state.myHand || [];
    const isMyPlayTurn = state.phase === "PLAY" && state.currentTurn === state.viewerSeat;
    const isMyExchange = state.phase === "EXCHANGE" && state.apostador === state.viewerSeat;
    const legalSet = new Set(state.legalCards || []);
    const drawnSet = new Set(state.myDrawnCards || []);

    // No telemóvel (<= 520px) com > 6 cartas, usar 2 filas de 5 para toque ergonómico sem erros!
    const w = window.innerWidth;
    const useTwoRows = w <= 520 && cards.length > 6;
    tray.classList.toggle("two-rows", useTwoRows);

    let overlap = -10;
    if (!useTwoRows) {
      if (cards.length >= 8) overlap = w < 640 ? -20 : -14;
      else if (cards.length >= 5) overlap = w < 420 ? -8 : -6;
      else overlap = 6;
    }
    tray.style.setProperty("--overlap", overlap + "px");

    tray.innerHTML = cards.map((card) => {
      const canClick = isMyExchange || (isMyPlayTurn && legalSet.has(card));
      const disabled = isMyPlayTurn && !legalSet.has(card);
      return buildCardHtml(card, {
        isTrump: state.trump && card[1] === state.trump,
        playable: canClick,
        disabled,
        selectedDiscard: isMyExchange && UI.selectedDiscards.has(card),
        drawnNew: drawnSet.has(card),
      });
    }).join("");

    tray.querySelectorAll(".pcard.playable").forEach((el) => {
      const card = el.dataset.card;
      const handler = () => {
        if (isMyExchange) {
          if (UI.selectedDiscards.has(card)) {
            UI.selectedDiscards.delete(card);
          } else {
            if (UI.selectedDiscards.size >= 3) {
              showToast("Só podes trocar no máximo 3 cartas.", true);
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
          "<span>" + escapeHtml(seatName(state, p.seat)) + (isWin ? " ★" : "") + "</span>" +
          buildCardHtml(p.card, { isTrump: p.card[1] === state.trump, winnerGlow: isWin }) +
        "</div>"
      );
    }).join("");
    $("modal-last-trick").classList.remove("hidden");
  }

  // --- Modal de Resolução da Ronda (Bullseye / Lucky / Unlucky) e Fim de Partida ---

  function renderResolutionModal(state) {
    const modal = $("modal-round-end");
    const box = $("round-end-content");
    const res = state.resolution;
    if (!res) return;

    const key = state.roundNumber + "-" + state.phase;
    const alreadyRendered = UI.lastResolutionKey === key && !modal.classList.contains("hidden");
    if (alreadyRendered) return;
    UI.lastResolutionKey = key;

    const isMatchEnd = state.phase === "MATCH_END";
    const apName = seatName(state, res.apostador);

    let badgeCls = "bullseye";
    let badgeText = "🎯 Bullseye — Acerto Exato!";
    let flipHtml = "";
    let mathHtml = "";

    if (res.tipo === "Bullseye") {
      mathHtml =
        '<div class="res-math-row">' +
          '<div class="math-box"><span>Vazas (T)</span><strong>' + res.total + "</strong></div>" +
          '<div class="math-op">=</div>' +
          '<div class="math-box"><span>Aposta (B)</span><strong>' + res.aposta + "</strong></div>" +
        "</div>" +
        '<p class="pane-intro" style="font-size:0.84rem">Sem virar carta do monte — vitória direta!</p>';
    } else {
      const isLucky = res.tipo === "Lucky";
      badgeCls = isLucky ? "lucky" : "unlucky";
      badgeText = isLucky ? "🍀 Lucky Card (Carta da Sorte)" : "💀 Unlucky Card (Carta do Azar)";
      const op = isLucky ? "+" : "−";

      flipHtml =
        '<div class="flip-stage">' +
          '<div class="flip-inner" id="res-flip-inner">' +
            '<div class="flip-face flip-back">?</div>' +
            '<div class="flip-face flip-front">' + buildCardHtml(res.topo, { isTrump: res.topo[1] === state.trump }) + "</div>" +
          "</div>" +
        "</div>";

      mathHtml =
        '<div class="res-math-row">' +
          '<div class="math-box"><span>Vazas (T)</span><strong>' + res.total + "</strong></div>" +
          '<div class="math-op">' + op + "</div>" +
          '<div class="math-box"><span>Topo (' + E.formatCardText(res.topo) + ')</span><strong>' + res.v + "</strong></div>" +
          '<div class="math-op">=</div>' +
          '<div class="math-box"><span>Final (F)</span><strong>' + res.final + "</strong></div>" +
        "</div>";
    }

    const outcomeTitle = res.ganhou
      ? apName + " cumpriu " + res.aposta + "! (+" + res.premio + " pt" + (res.premio > 1 ? "s" : "") + ")"
      : apName + " falhou " + res.aposta + "! Defesa ganha +" + res.premio + " pt" + (res.premio > 1 ? "s" : "");

    let matchWinnerHtml = "";
    if (isMatchEnd) {
      const wNames = state.winners.map((s) => seatName(state, s));
      const bannerTitle = wNames.length === 1
        ? "🏆 " + escapeHtml(wNames[0]) + " venceu a partida!"
        : "🤝 Empate na vitória: " + escapeHtml(wNames.join(" & ")) + "!";
      matchWinnerHtml =
        '<div style="background:rgba(230,191,94,0.18);border:1.5px solid var(--gold-bright);border-radius:14px;padding:12px">' +
          '<div style="font-family:var(--font-display);font-size:1.35rem;color:var(--gold-bright);font-weight:700">' + bannerTitle + "</div>" +
          '<div style="font-size:0.8rem;color:var(--text-muted);margin-top:4px">Partida terminada em ' + state.roundNumber + " rondas (Regra " + state.desempate + ")</div>" +
        "</div>";
    }

    const scoresHtml =
      '<div class="res-scores-grid">' +
        E.JOGADORES.map((s) => {
          const delta = res.scoresAfter[s] - res.scoresBefore[s];
          return (
            '<div class="res-score-box' + (delta > 0 ? " gained" : "") + '">' +
              '<div class="rs-name">' + escapeHtml(seatName(state, s)) + "</div>" +
              '<div class="rs-pts">' + res.scoresAfter[s] + "</div>" +
              '<div class="rs-delta">' + (delta > 0 ? "+" + delta + " pt" + (delta > 1 ? "s" : "") : "—") + "</div>" +
            "</div>"
          );
        }).join("") +
      "</div>";

    const canAdvance = state.mode === "LOCAL" || state.mode === "ONLINE_HOST";
    let actionsHtml = "";
    if (isMatchEnd) {
      actionsHtml =
        '<div class="res-actions">' +
          (canAdvance ? '<button type="button" class="btn-primary btn-lg" id="btn-rematch">Jogar Nova Partida</button>' : '<p class="pane-intro">A aguardar nova partida do anfitrião...</p>') +
          (canAdvance ? '<button type="button" class="btn-secondary" id="btn-download-jsonl">📥 Guardar Registo (.jsonl)</button>' : "") +
          '<button type="button" class="btn-ghost" id="btn-res-home">Voltar ao Menu</button>' +
        "</div>";
    } else {
      actionsHtml =
        '<div class="res-actions">' +
          (canAdvance
            ? '<button type="button" class="btn-primary btn-lg" id="btn-next-round">Próxima Ronda →</button>'
            : '<p class="pane-intro">A aguardar que o anfitrião inicie a próxima ronda...</p>') +
        "</div>";
    }

    box.innerHTML =
      matchWinnerHtml +
      '<span class="res-badge ' + badgeCls + '">' + badgeText + "</span>" +
      flipHtml +
      '<h3 class="res-title ' + (res.ganhou ? "win" : "lose") + '">' + escapeHtml(outcomeTitle) + "</h3>" +
      mathHtml +
      scoresHtml +
      actionsHtml;

    modal.classList.remove("hidden");

    // Animar virar da carta do topo (3D flip)
    const flipEl = $("res-flip-inner");
    if (flipEl) {
      setTimeout(() => flipEl.classList.add("revealed"), 260);
    }

    const nextBtn = $("btn-next-round");
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        UI.session.sendAction({ kind: "NEXT_ROUND" });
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
        showToast("Registo .jsonl descarregado!");
      });
    }
  }

  // --- Emotes ---

  function onEmote(seat, text) {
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
      btnCreate.textContent = busy && UI.session && UI.session.mode === "ONLINE_HOST" ? (label || "A abrir sala...") : "Criar Mesa Online";
    }
    if (btnJoin) {
      btnJoin.disabled = busy;
      btnJoin.textContent = busy && UI.session && UI.session.mode === "ONLINE_GUEST" ? (label || "A ligar...") : "Entrar na Mesa";
    }
  }

  // --- Boot ---

  document.addEventListener("DOMContentLoaded", () => {
    UI.session = new N.SessionManager({
      onState: onStateUpdate,
      onStatus: (msg, isErr) => showToast(msg, isErr),
      onEmote,
      onConnecting,
    });
    initHome();
    window.addEventListener("resize", () => {
      if (UI.state && UI.state.phase !== "LOBBY") renderTable(UI.state);
    });
  });
})(window);
