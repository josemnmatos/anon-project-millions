/* Sueca Nuggers — Gestor de Sessão (Practice Local + Online WebRTC PeerJS Host-Authoritativo) */
(function (global) {
  "use strict";

  const E = global.SuecaEngine;
  const B = global.SuecaBots;

  const PEER_PREFIX = "sueca-nuggers-v1-";
  const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

  const PEER_CONFIG = {
    debug: 0,
    config: {
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
        { urls: "stun:stun2.l.google.com:19302" },
        { urls: "stun:stun.cloudflare.com:3478" },
      ],
    },
  };

  function generateRoomCode() {
    let code = "";
    for (let i = 0; i < 5; i++) {
      const idx = Math.floor(Math.random() * CODE_ALPHABET.length);
      code += CODE_ALPHABET[idx];
    }
    return code;
  }

  function getOrCreateClientId() {
    try {
      let id = localStorage.getItem("sueca_nuggers_client_id");
      if (!id) {
        id = "p_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
        localStorage.setItem("sueca_nuggers_client_id", id);
      }
      return id;
    } catch (_) {
      return "p_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
    }
  }

  function defaultBotName(botType, slot) {
    const info = B.BOT_CATALOG.find((x) => x.id === botType);
    const base = info ? info.label.split(" (")[0] : botType;
    return "Bot " + base + (slot === "C" ? " II" : "");
  }

  class SessionManager {
    constructor(callbacks) {
      this.cb = callbacks || {};
      this.clientId = getOrCreateClientId();
      this.mode = "IDLE"; // IDLE | LOCAL | ONLINE_HOST | ONLINE_GUEST
      this.roomCode = null;
      this.mySeat = null;
      this.peer = null;
      this.hostConn = null;
      this.guestConns = {}; // seat -> { conn, clientId, name }
      this.match = null;
      this._timers = [];
      this.lobbySeats = null;
      this.lobbyConfig = { desempate: "maior", showPoints: false };
    }

    _clearTimers() {
      for (const t of this._timers) clearTimeout(t);
      this._timers = [];
    }

    _after(ms, fn) {
      const t = setTimeout(() => {
        this._timers = this._timers.filter((x) => x !== t);
        fn();
      }, ms);
      this._timers.push(t);
      return t;
    }

    _emitState() {
      if (this.mode === "LOCAL" || this.mode === "ONLINE_HOST") {
        const hostView = this._buildHostOrLocalView("A");
        if (this.cb.onState) this.cb.onState(hostView);
        if (this.mode === "ONLINE_HOST") {
          for (const seat of ["B", "C"]) {
            const g = this.guestConns[seat];
            if (g && g.conn && g.conn.open) {
              try {
                g.conn.send({ type: "STATE", state: this._buildHostOrLocalView(seat) });
              } catch (_) {}
            }
          }
        }
      }
    }

    _buildHostOrLocalView(viewerSeat) {
      if (!this.match) {
        return {
          mode: this.mode,
          roomCode: this.roomCode,
          viewerSeat,
          phase: "LOBBY",
          desempate: this.lobbyConfig.desempate,
          showPoints: this.lobbyConfig.showPoints,
          seats: this.lobbySeats,
          canStart: this._canStartLobby(),
        };
      }
      const view = this.match.getSanitizedView(viewerSeat);
      view.mode = this.mode;
      view.roomCode = this.roomCode;
      view.canStart = true;
      return view;
    }

    _canStartLobby() {
      if (!this.lobbySeats) return false;
      for (const seat of E.JOGADORES) {
        const s = this.lobbySeats[seat];
        if (!s.isBot && !s.connected) return false;
      }
      return true;
    }

    _emitStatus(msg, isError) {
      if (this.cb.onStatus) this.cb.onStatus(msg, !!isError);
    }

    _emitEmote(seat, text) {
      if (this.cb.onEmote) this.cb.onEmote(seat, text);
    }

    destroy() {
      this._clearTimers();
      if (this.hostConn) {
        try { this.hostConn.close(); } catch (_) {}
        this.hostConn = null;
      }
      for (const seat of Object.keys(this.guestConns)) {
        try { this.guestConns[seat].conn.close(); } catch (_) {}
      }
      this.guestConns = {};
      if (this.peer) {
        try { this.peer.destroy(); } catch (_) {}
        this.peer = null;
      }
      this.match = null;
      this.mode = "IDLE";
      this.roomCode = null;
      this.mySeat = null;
    }

    // --- 1. PRACTICE MODE LOCAL (Offline / Instantâneo) ---

    startPractice(opts) {
      this.destroy();
      this.mode = "LOCAL";
      this.mySeat = "A";
      const playerName = (opts.playerName || "Tu").trim() || "Tu";
      const botB = opts.botB || "HA-P2-DAG";
      const botC = opts.botC || "HA-B";

      this.lobbyConfig = {
        desempate: opts.desempate || "maior",
        showPoints: !!opts.showPoints,
      };
      this.lobbySeats = {
        A: { name: playerName, isBot: false, botType: null, connected: true },
        B: { name: defaultBotName(botB, "B"), isBot: true, botType: botB, connected: true },
        C: { name: defaultBotName(botC, "C"), isBot: true, botType: botC, connected: true },
      };

      this.match = new E.MatchController({
        desempate: this.lobbyConfig.desempate,
        showPoints: this.lobbyConfig.showPoints,
        seats: this.lobbySeats,
      });
      this.match.startMatch();
      this._emitState();
      this._driveBotsIfNeeded();
    }

    // --- 2. ONLINE HOST (PeerJS WebRTC) ---

    createOnlineRoom(opts) {
      this.destroy();
      if (typeof global.Peer === "undefined") {
        this._emitStatus("Sem ligação à rede online (PeerJS indisponível). Usa o Modo Treino offline ou verifica a internet.", true);
        return;
      }
      this.mode = "ONLINE_HOST";
      this.mySeat = "A";
      this.roomCode = generateRoomCode();
      const playerName = (opts.playerName || "Anfitrião").trim() || "Anfitrião";

      this.lobbyConfig = {
        desempate: opts.desempate || "maior",
        showPoints: !!opts.showPoints,
      };
      this.lobbySeats = {
        A: { name: playerName, isBot: false, botType: null, connected: true, clientId: this.clientId },
        B: { name: "À espera...", isBot: false, botType: null, connected: false, clientId: null },
        C: { name: "À espera...", isBot: false, botType: null, connected: false, clientId: null },
      };
      this.match = null;

      this._emitStatus("A abrir sala online...", false);
      const peerId = PEER_PREFIX + this.roomCode;
      this.peer = new global.Peer(peerId, PEER_CONFIG);

      this.peer.on("open", () => {
        this._emitStatus("Sala pronta! Partilha o código ou o link com os teus amigos.", false);
        this._emitState();
      });

      this.peer.on("connection", (conn) => {
        this._handleIncomingGuest(conn);
      });

      this.peer.on("error", (err) => {
        if (err && err.type === "unavailable-id") {
          // Código em uso, gerar outro automaticamente
          this.createOnlineRoom(opts);
          return;
        }
        this._emitStatus("Erro na ligação online: " + (err.message || err.type || "desconhecido"), true);
      });
    }

    _handleIncomingGuest(conn) {
      conn.on("data", (msg) => {
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "JOIN") {
          this._assignGuestSeat(conn, msg.name, msg.clientId);
          return;
        }
        const seat = this._seatForConn(conn);
        if (!seat) return;
        if (msg.type === "ACTION") {
          this._handleAction(seat, msg.action);
        } else if (msg.type === "EMOTE") {
          this._broadcastEmote(seat, msg.text);
        }
      });

      conn.on("close", () => {
        const seat = this._seatForConn(conn);
        if (seat && this.guestConns[seat] && this.guestConns[seat].conn === conn) {
          delete this.guestConns[seat];
          if (this.lobbySeats && this.lobbySeats[seat] && !this.lobbySeats[seat].isBot) {
            this.lobbySeats[seat].connected = false;
            if (!this.match) {
              this.lobbySeats[seat].name = "À espera...";
              this.lobbySeats[seat].clientId = null;
            }
          }
          this._emitStatus("Jogador na cadeira " + seat + " desligou-se.", false);
          this._emitState();
        }
      });
    }

    _seatForConn(conn) {
      for (const seat of ["B", "C"]) {
        if (this.guestConns[seat] && this.guestConns[seat].conn === conn) return seat;
      }
      return null;
    }

    _assignGuestSeat(conn, rawName, guestClientId) {
      const name = String(rawName || "Amigo").trim().slice(0, 18) || "Amigo";
      let assigned = null;

      // 1. Reconexão se o mesmo clientId já tinha cadeira
      for (const seat of ["B", "C"]) {
        const s = this.lobbySeats[seat];
        if (!s.isBot && s.clientId && s.clientId === guestClientId) {
          assigned = seat;
          break;
        }
      }
      // 2. Cadeira livre humana (se ainda no lobby ou desconectada)
      if (!assigned) {
        for (const seat of ["B", "C"]) {
          const s = this.lobbySeats[seat];
          if (!s.isBot && !s.connected) {
            assigned = seat;
            break;
          }
        }
      }

      if (!assigned) {
        try {
          conn.send({ type: "ERROR", message: "A mesa já está cheia (3 jogadores)." });
        } catch (_) {}
        return;
      }

      // Substituir ligação anterior se existir
      if (this.guestConns[assigned] && this.guestConns[assigned].conn !== conn) {
        try { this.guestConns[assigned].conn.close(); } catch (_) {}
      }

      this.guestConns[assigned] = { conn, clientId: guestClientId, name };
      this.lobbySeats[assigned] = {
        name,
        isBot: false,
        botType: null,
        connected: true,
        clientId: guestClientId,
      };
      if (this.match) {
        this.match.config.seats = this.lobbySeats;
      }

      try {
        conn.send({
          type: "WELCOME",
          seat: assigned,
          roomCode: this.roomCode,
        });
      } catch (_) {}

      this._emitStatus(name + " sentou-se na mesa!", false);
      this._emitState();
    }

    configureLobbySeat(seat, isBot, botType) {
      if (this.mode !== "ONLINE_HOST" || (seat !== "B" && seat !== "C")) return;
      if (isBot) {
        if (this.guestConns[seat]) {
          try {
            this.guestConns[seat].conn.send({ type: "ERROR", message: "A cadeira foi ocupada por um bot." });
            this.guestConns[seat].conn.close();
          } catch (_) {}
          delete this.guestConns[seat];
        }
        const bt = botType || "HA-P2-DAG";
        this.lobbySeats[seat] = {
          name: defaultBotName(bt, seat),
          isBot: true,
          botType: bt,
          connected: true,
          clientId: null,
        };
      } else {
        this.lobbySeats[seat] = {
          name: "À espera...",
          isBot: false,
          botType: null,
          connected: false,
          clientId: null,
        };
      }
      if (this.match) {
        this.match.config.seats = this.lobbySeats;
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
        this._emitStatus("Faltam jogadores! Convida amigos ou coloca um Bot nas cadeiras livres.", true);
        return;
      }
      this.match = new E.MatchController({
        desempate: this.lobbyConfig.desempate,
        showPoints: this.lobbyConfig.showPoints,
        seats: this.lobbySeats,
      });
      this.match.startMatch();
      this._emitState();
      this._driveBotsIfNeeded();
    }

    // --- 3. ONLINE GUEST ---

    joinOnlineRoom(code, playerName) {
      this.destroy();
      if (typeof global.Peer === "undefined") {
        this._emitStatus("Sem ligação à rede online (PeerJS indisponível).", true);
        return;
      }
      const cleanCode = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (cleanCode.length < 4) {
        this._emitStatus("Código de sala inválido.", true);
        return;
      }
      this.mode = "ONLINE_GUEST";
      this.roomCode = cleanCode;
      const name = String(playerName || "Amigo").trim().slice(0, 18) || "Amigo";

      this._emitStatus("A ligar à sala " + cleanCode + "...", false);
      this.peer = new global.Peer(undefined, PEER_CONFIG);

      this.peer.on("open", () => {
        const conn = this.peer.connect(PEER_PREFIX + cleanCode, { reliable: true });
        this.hostConn = conn;

        conn.on("open", () => {
          conn.send({ type: "JOIN", name, clientId: this.clientId });
        });

        conn.on("data", (msg) => {
          if (!msg || typeof msg !== "object") return;
          if (msg.type === "WELCOME") {
            this.mySeat = msg.seat;
            this._emitStatus("Ligado à mesa! És o jogador " + msg.seat + ".", false);
          } else if (msg.type === "STATE") {
            if (this.cb.onState) this.cb.onState(msg.state);
          } else if (msg.type === "EMOTE") {
            this._emitEmote(msg.seat, msg.text);
          } else if (msg.type === "ERROR") {
            this._emitStatus(msg.message || "Erro na sala.", true);
          }
        });

        conn.on("close", () => {
          this._emitStatus("Ligação à sala perdida. Podes tentar voltar a entrar com o mesmo código.", true);
        });

        conn.on("error", (err) => {
          this._emitStatus("Não foi possível ligar à sala " + cleanCode + ".", true);
        });
      });

      this.peer.on("error", (err) => {
        const hint =
          err && err.type === "peer-unavailable"
            ? "Sala " + cleanCode + " não encontrada. Verifica o código."
            : "Erro de ligação: " + (err.message || err.type || "desconhecido");
        this._emitStatus(hint, true);
      });
    }

    // --- AÇÕES DO JOGADOR ---

    sendAction(action) {
      if (this.mode === "ONLINE_GUEST") {
        if (this.hostConn && this.hostConn.open) {
          this.hostConn.send({ type: "ACTION", action });
        }
        return;
      }
      if (this.mode === "LOCAL" || this.mode === "ONLINE_HOST") {
        this._handleAction(this.mySeat, action);
      }
    }

    sendEmote(text) {
      if (this.mode === "ONLINE_GUEST") {
        if (this.hostConn && this.hostConn.open) {
          this.hostConn.send({ type: "EMOTE", text });
        }
        return;
      }
      if (this.mode === "LOCAL" || this.mode === "ONLINE_HOST") {
        this._broadcastEmote(this.mySeat, text);
      }
    }

    _broadcastEmote(seat, text) {
      const clean = String(text || "").slice(0, 24);
      this._emitEmote(seat, clean);
      if (this.mode === "ONLINE_HOST") {
        for (const s of ["B", "C"]) {
          const g = this.guestConns[s];
          if (g && g.conn && g.conn.open) {
            try { g.conn.send({ type: "EMOTE", seat, text: clean }); } catch (_) {}
          }
        }
      }
    }

    _handleAction(seat, action) {
      if (!this.match || !action) return;
      try {
        if (action.kind === "BID") {
          this.match.applyBid(seat, action.bid);
        } else if (action.kind === "PASS") {
          this.match.applyBid(seat, null);
        } else if (action.kind === "TRUMP") {
          this.match.applyTrump(seat, action.suit);
        } else if (action.kind === "EXCHANGE") {
          this.match.applyExchange(seat, action.discards || []);
        } else if (action.kind === "PLAY_CARD") {
          const res = this.match.applyPlay(seat, action.card);
          this._emitState();
          if (res && res.trickComplete) {
            const delay = this.match.trickNumber === 10 ? 1500 : 1200;
            this._after(delay, () => {
              if (!this.match) return;
              this.match.advanceAfterTrick();
              this._emitState();
              this._driveBotsIfNeeded();
            });
            return;
          }
        } else if (action.kind === "NEXT_ROUND") {
          if (this.match.phase === "ROUND_END") {
            this.match.nextRound();
          }
        } else if (action.kind === "REMATCH") {
          if (this.match.phase === "MATCH_END" && seat === "A") {
            this.match.startMatch();
          }
        }
        this._emitState();
        this._driveBotsIfNeeded();
      } catch (err) {
        if (seat === this.mySeat) {
          this._emitStatus(err.message, true);
        } else if (this.guestConns[seat] && this.guestConns[seat].conn.open) {
          try {
            this.guestConns[seat].conn.send({ type: "ERROR", message: err.message });
          } catch (_) {}
        }
      }
    }

    _driveBotsIfNeeded() {
      if (!this.match) return;
      const phase = this.match.phase;
      if (phase !== "AUCTION" && phase !== "TRUMP" && phase !== "EXCHANGE" && phase !== "PLAY") {
        return;
      }
      const turnSeat = this.match.currentTurn;
      if (!turnSeat) return;
      const seatCfg = this.match.config.seats[turnSeat];
      if (!seatCfg || !seatCfg.isBot) return;

      const botType = seatCfg.botType || "HA-B";
      const delay = phase === "PLAY" ? 650 : phase === "AUCTION" ? 700 : 850;

      this._after(delay, () => {
        if (!this.match || this.match.phase !== phase || this.match.currentTurn !== turnSeat) {
          return;
        }
        if (phase === "AUCTION") {
          const vista = this.match.getBotAuctionVista(turnSeat);
          const bid = B.decideBid(botType, vista, this.match.config.desempate);
          this._handleAction(turnSeat, bid === null ? { kind: "PASS" } : { kind: "BID", bid });
        } else if (phase === "TRUMP") {
          const suit = B.decideTrump(botType, this.match.hands[turnSeat]);
          this._handleAction(turnSeat, { kind: "TRUMP", suit });
        } else if (phase === "EXCHANGE") {
          const discards = B.decideExchange(botType, this.match.hands[turnSeat], this.match.trump);
          this._handleAction(turnSeat, { kind: "EXCHANGE", discards });
        } else if (phase === "PLAY") {
          const vista = this.match.getBotPlayVista(turnSeat);
          const card = B.decidePlay(botType, vista);
          this._handleAction(turnSeat, { kind: "PLAY_CARD", card });
        }
      });
    }

    exportJSONL() {
      return this.match ? this.match.exportJSONL() : "";
    }
  }

  global.SuecaNet = {
    SessionManager,
    defaultBotName,
  };
})(window);
