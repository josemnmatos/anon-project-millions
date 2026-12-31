/* Sueca Nuggers — Motor de Jogo (port fiel de motor/sueca_ha.py + regulamento v1.0/v2) */
(function (global) {
  "use strict";

  const NAIPES = ["C", "E", "O", "P"];
  const SUIT_INFO = {
    C: { code: "C", name: "Copas", symbol: "♥", color: "red" },
    E: { code: "E", name: "Espadas", symbol: "♠", color: "black" },
    O: { code: "O", name: "Ouros", symbol: "♦", color: "red" },
    P: { code: "P", name: "Paus", symbol: "♣", color: "black" },
  };
  const ORDEM = ["2", "3", "4", "5", "6", "Q", "J", "K", "7", "A"];
  const VALOR = {
    "2": 0, "3": 0, "4": 0, "5": 0, "6": 0,
    Q: 2, J: 3, K: 4, "7": 10, A: 11,
  };
  const RANK_LABEL = {
    A: "A", "7": "7", K: "K", J: "J", Q: "Q",
    "6": "6", "5": "5", "4": "4", "3": "3", "2": "2",
  };
  const BARALHO = [];
  const PESO = {};
  for (const n of NAIPES) {
    for (let i = 0; i < ORDEM.length; i++) {
      const c = ORDEM[i] + n;
      BARALHO.push(c);
      PESO[c] = i;
    }
  }
  const JOGADORES = ["A", "B", "C"];
  const JOGADORES_4 = ["A", "B", "C", "D"];
  const LIMIARES = [45, 55, 65, 75, 85, 95, 105, 115];
  const APOSTA_MAX = 120; // todos os pontos do baralho; acima de 115 o prémio continua a ser 8
  const BONUS_BULLSEYE = 1; // só no acerto direto (T = B), nunca quando é a última carta a acertar
  const DESEMPATES = ["maior", "todos"];
  const META = 10; // pontos para ganhar a partida (o modo rápido usa 5)

  const ARCADE_MODS = [
    { id: "BLIND_TRUMP",       icon: "🎴", name: "Trunfo Revelado",        desc: "O trunfo é sorteado antes do leilão — todos já sabem qual é!" },
    { id: "NO_EXCHANGE",       icon: "🔒", name: "Mão Fechada",            desc: "0 trocas no monte nesta ronda — jogas com as 10 cartas iniciais!" },
    { id: "DOUBLE_PRIZE",      icon: "💥", name: "Dobro ou Nada (2×)",     desc: "Os pontos de partida desta ronda valem o dobro no marcador!" },
    { id: "DOUBLE_MONTE",      icon: "🍀", name: "Monte Duplo (2 Cartas)", desc: "Sem Bullseye, viram-se 2 cartas do monte em vez de 1!" },
    { id: "BULLSEYE_HUNT",     icon: "🎯", name: "Caça ao Bullseye (+3)",  desc: "Acertar em cheio (T = B) dá +3 pontos extra no marcador!" },
    { id: "HIGH_STAKES",       icon: "🔥", name: "Aposta Mínima 55",       desc: "Ninguém pode abrir abaixo de 55 (mínimo 2 pontos em jogo)!" },
    { id: "NO_TRUMP",          icon: "🚫", name: "Sem Trunfo (+1 pt)",     desc: "Não há trunfo — só manda o naipe de saída! Cumprir dá +1 pt extra." },
    { id: "PASS_RIGHT",        icon: "🔄", name: "Passe à Direita",        desc: "Antes do leilão, cada jogador passa 2 cartas da mão para quem está à sua direita!" },
    { id: "GOLDEN_SEVEN",      icon: "🪙", name: "Bisca Dourada (20 pts)", desc: "O 7 de trunfo vale 20 pontos em vez de 10 (nas vazas e no monte)!" },
    { id: "DOUBLE_LAST_TRICK", icon: "⚡", name: "Última Vaza a Dobrar",   desc: "Os pontos da 10.ª e última vaza contam a dobrar!" },
  ];

  function cardPoints(card, trump, arcadeMod) {
    if (!card) return 0;
    if (arcadeMod && arcadeMod.id === "GOLDEN_SEVEN" && trump && card === "7" + trump) return 20;
    return VALOR[card[0]] || 0;
  }

  /** Escolha inteligente de 2 cartas para um bot passar à direita no modificador Passe à Direita. */
  function pickBotPassCards(hand) {
    const suitCount = { C: 0, E: 0, O: 0, P: 0 };
    for (const c of hand) suitCount[c[1]] += 1;
    return hand
      .slice()
      .sort((a, b) => {
        const va = VALOR[a[0]];
        const vb = VALOR[b[0]];
        if (va !== vb) return va - vb; // passar cartas de menor valor primeiro
        if (suitCount[a[1]] !== suitCount[b[1]]) return suitCount[a[1]] - suitCount[b[1]]; // encurtar naipes curtos
        return PESO[a] - PESO[b];
      })
      .slice(0, 2);
  }

  function seguinte(j) {
    return j === "A" ? "B" : j === "B" ? "C" : "A";
  }

  function anterior(j) {
    return j === "A" ? "C" : j === "B" ? "A" : "B";
  }

  function seguinte4(j) {
    return j === "A" ? "B" : j === "B" ? "C" : j === "C" ? "D" : "A";
  }

  function anterior4(j) {
    return j === "A" ? "D" : j === "B" ? "A" : j === "C" ? "B" : "C";
  }

  function parceiro4(j) {
    return j === "A" ? "C" : j === "C" ? "A" : j === "B" ? "D" : "B";
  }

  function teamOf4(j) {
    return j === "A" || j === "C" ? "AC" : "BD";
  }

  function premio(b) {
    if (!Number.isInteger(b) || b < 45 || b > APOSTA_MAX) {
      throw new Error("Aposta inválida: " + b);
    }
    return 1 + Math.floor((b - 45) / 10);
  }

  function resolver(b, t, topo) {
    if (t === b) {
      return { tipo: "Bullseye", final: t, ganhou: true, v: 0 };
    }
    const v = VALOR[topo[0]];
    const f = t < b ? t + v : t - v;
    return {
      tipo: t < b ? "Lucky" : "Unlucky",
      final: f,
      ganhou: f >= b,
      v,
    };
  }

  function legais(mao, mesa) {
    if (!mesa || mesa.length === 0) {
      return mao.slice();
    }
    const leadSuit = mesa[0].card[1];
    const matching = mao.filter((c) => c[1] === leadSuit);
    return matching.length > 0 ? matching : mao.slice();
  }

  function ganhar(mesa, tr) {
    const leadSuit = mesa[0].card[1];
    let best = mesa[0];
    let bestKey = [
      best.card[1] === tr ? 1 : 0,
      best.card[1] === leadSuit ? 1 : 0,
      PESO[best.card],
    ];
    for (let i = 1; i < mesa.length; i++) {
      const cur = mesa[i];
      const key = [
        cur.card[1] === tr ? 1 : 0,
        cur.card[1] === leadSuit ? 1 : 0,
        PESO[cur.card],
      ];
      if (
        key[0] > bestKey[0] ||
        (key[0] === bestKey[0] && key[1] > bestKey[1]) ||
        (key[0] === bestKey[0] && key[1] === bestKey[1] && key[2] > bestKey[2])
      ) {
        best = cur;
        bestKey = key;
      }
    }
    return best.seat;
  }

  function marcar(pontos, apostador, b, venceu, bonus) {
    const p = premio(b) + (bonus || 0);
    const out = {};
    for (const j of JOGADORES) {
      out[j] = pontos[j] + ((j === apostador) === venceu ? p : 0);
    }
    return out;
  }

  function vencedoresPartida(pontos, desempate, meta) {
    const alvo = meta || META;
    const rule = desempate || "maior";
    if (!DESEMPATES.includes(rule)) {
      throw new Error("Regra de desempate inválida: " + rule);
    }
    const topo = Math.max(pontos.A, pontos.B, pontos.C);
    if (topo < alvo) return [];
    if (rule === "maior") {
      return JOGADORES.filter((j) => pontos[j] === topo);
    }
    return JOGADORES.filter((j) => pontos[j] >= alvo);
  }

  function secureRandomInt(maxExclusive) {
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
      const arr = new Uint32Array(1);
      let x;
      do {
        crypto.getRandomValues(arr);
        x = arr[0];
      } while (x >= limit);
      return x % maxExclusive;
    }
    return Math.floor(Math.random() * maxExclusive);
  }

  function shuffleDeck() {
    const deck = BARALHO.slice();
    for (let i = deck.length - 1; i > 0; i--) {
      const j = secureRandomInt(i + 1);
      const tmp = deck[i];
      deck[i] = deck[j];
      deck[j] = tmp;
    }
    return deck;
  }

  function sortHand(cards, trump, mode) {
    const m = mode || "alternado";
    if (m === "valor") {
      return cards.slice().sort((a, b) => {
        const ta = trump && a[1] === trump ? 1 : 0;
        const tb = trump && b[1] === trump ? 1 : 0;
        if (ta !== tb) return tb - ta;
        if (PESO[b] !== PESO[a]) return PESO[b] - PESO[a];
        return NAIPES.indexOf(a[1]) - NAIPES.indexOf(b[1]);
      });
    }

    let order;
    if (m === "fixo") {
      order = trump ? [trump].concat(NAIPES.filter((n) => n !== trump)) : NAIPES.slice();
    } else {
      // "alternado" (predefinido): intercala Vermelho/Preto considerando apenas os naipes presentes na mão
      // para evitar dois naipes da mesma cor juntos mesmo quando há falhas!
      const present = new Set(cards.map((c) => c[1]));
      const reds = ["C", "O"].filter((s) => present.has(s));
      const blacks = ["E", "P"].filter((s) => present.has(s));
      order = [];
      let wantRed;
      if (trump && present.has(trump)) {
        order.push(trump);
        const isTrRed = SUIT_INFO[trump].color === "red";
        if (isTrRed) reds.splice(reds.indexOf(trump), 1);
        else blacks.splice(blacks.indexOf(trump), 1);
        wantRed = !isTrRed;
      } else {
        // Começa pela cor com mais naipes presentes (ex.: 2 vermelhos + 1 preto -> V, P, V)
        wantRed = reds.length >= blacks.length;
      }
      while (reds.length || blacks.length) {
        if (wantRed && reds.length) order.push(reds.shift());
        else if (!wantRed && blacks.length) order.push(blacks.shift());
        else if (reds.length) order.push(reds.shift());
        else if (blacks.length) order.push(blacks.shift());
        wantRed = !wantRed;
      }
      for (const s of NAIPES) if (!order.includes(s)) order.push(s);
    }

    return cards.slice().sort((a, b) => {
      const sa = order.indexOf(a[1]);
      const sb = order.indexOf(b[1]);
      if (sa !== sb) return sa - sb;
      return PESO[b] - PESO[a]; // mais forte à esquerda (A, 7, K, J, Q, 6..2)
    });
  }

  function formatCardText(card) {
    if (!card) return "";
    return card[0] + SUIT_INFO[card[1]].symbol;
  }

  /**
   * Máquina de estados autoritativa de uma partida de Sueca Nuggers.
   * Mantém privacidade estrita: cada jogador recebe apenas a sua própria Vista.
   */
  class MatchController {
    constructor(config) {
      this.config = Object.assign(
        {
          desempate: "maior",
          meta: META,
          showPoints: false, // false = como na original (pontos das vazas ocultos até ao fim)
          arcade: false,
          seats: {
            A: { name: "Jogador A", isBot: false, botType: null },
            B: { name: "Bot Equilíbrio", isBot: true, botType: "HA-P2-DAG" },
            C: { name: "Bot Estratégico", isBot: true, botType: "HA-DAG" },
          },
        },
        config || {}
      );
      this.reset();
    }

    reset() {
      this.matchId = Date.now().toString(36) + "-" + secureRandomInt(9999);
      this.scores = { A: 0, B: 0, C: 0 };
      this.roundNumber = 0;
      this.dealer = JOGADORES[secureRandomInt(3)];
      this.phase = "LOBBY"; // AUCTION | TRUMP | EXCHANGE | PLAY | TRICK_END | ROUND_END | MATCH_END
      this.winners = [];
      this.roundLogs = [];
      this._clearRoundState();
    }

    _clearRoundState() {
      this.deck = [];
      this.monte = [];
      this.hands = { A: [], B: [], C: [] };
      this.initialHands = { A: [], B: [], C: [] };
      this.opener = null;
      this.currentTurn = null;
      this.auctionHistory = []; // [{ seat, bid: int|null }]
      this.currentBid = null;
      this.currentLeader = null;
      this.consecutivePasses = 0;
      this.auctionSkipped = { A: false, B: false, C: false };
      this.auctionBanned = { A: false, B: false, C: false }; // faltou demasiadas vezes: não aposta mais nesta ronda
      this.forcedAuction = false;
      this.apostador = null;
      this.aposta = null;
      this.raisedFrom = null; // aposta com que ganhou o leilão, se depois a subiu
      this.trump = null;
      this.discards = [];
      this.drawnCards = [];
      this.exchangeCount = 0;
      this.trickNumber = 0; // 1..10
      this.currentTrick = []; // [{ seat, card }]
      this.playedTricks = []; // [{ trickNumber, cards, winner, value }]
      this.allPlaysFlat = []; // [{ seat, card }]
      this.tricksWon = { A: 0, B: 0, C: 0 };
      this.apostadorPoints = 0;
      this.lastTrick = null;
      this.resolution = null;
      this.scoresBeforeRound = null;
      this.arcadeMod = null;
      this.passSelections = { A: null, B: null, C: null };
      this.passReceived = { A: [], B: [], C: [] };
      this.bannerEvent = null;
    }

    startMatch() {
      // Cada partida (incluindo desforras) tem o seu id, para os registos .jsonl não se misturarem
      this.matchId = Date.now().toString(36) + "-" + secureRandomInt(9999);
      const init = this.config.initialScores || null;
      this.scores = {
        A: init && Number.isFinite(init.A) ? init.A : 0,
        B: init && Number.isFinite(init.B) ? init.B : 0,
        C: init && Number.isFinite(init.C) ? init.C : 0,
      };
      this.roundNumber = 0;
      this.winners = [];
      this.roundLogs = [];
      this.dealer = JOGADORES[secureRandomInt(3)];
      this.startRound();
    }

    startRound() {
      this._clearRoundState();
      this.roundNumber += 1;
      this.scoresBeforeRound = Object.assign({}, this.scores);
      this.deck = shuffleDeck();

      // Distribuir 10 cartas a cada jogador começando no seguinte ao distribuidor
      let seat = seguinte(this.dealer);
      for (let i = 0; i < 30; i++) {
        this.hands[seat].push(this.deck[i]);
        seat = seguinte(seat);
      }
      for (const j of JOGADORES) {
        this.initialHands[j] = this.hands[j].slice();
      }
      this.monte = this.deck.slice(30); // 10 cartas, índice 0 = topo

      // Modo Arcade (ou modificador fixo de um andar da Torre dos Bosses)
      if (this.config.fixedArcadeMod) {
        this.arcadeMod = ARCADE_MODS.find((m) => m.id === this.config.fixedArcadeMod) || null;
        if (this.arcadeMod && this.arcadeMod.id === "BLIND_TRUMP") {
          this.trump = NAIPES[secureRandomInt(NAIPES.length)];
        }
      } else if (this.config.arcade) {
        this.arcadeMod = ARCADE_MODS[secureRandomInt(ARCADE_MODS.length)];
        if (this.arcadeMod.id === "BLIND_TRUMP") {
          this.trump = NAIPES[secureRandomInt(NAIPES.length)];
        }
      } else {
        this.arcadeMod = null;
      }

      // O distribuidor abre o leilão; no modificador Passe à Direita há primeiro a fase de passar 2 cartas
      this.opener = this.dealer;
      if (this.arcadeMod && this.arcadeMod.id === "PASS_RIGHT") {
        this.phase = "PASS";
        this.currentTurn = null;
      } else {
        this.currentTurn = this.opener;
        this.phase = "AUCTION";
      }
      this.bannerEvent = {
        type: "ROUND_START",
        round: this.roundNumber,
        dealer: this.dealer,
        opener: this.opener,
        arcadeMod: this.arcadeMod,
      };
    }

    applyPass(seat, cards) {
      if (this.phase !== "PASS") throw new Error("Não estamos na fase de passar cartas.");
      if (!JOGADORES.includes(seat)) throw new Error("Cadeira inválida.");
      if (this.passSelections[seat]) return;
      const list = Array.isArray(cards) ? cards.slice() : [];
      if (list.length !== 2 || list[0] === list[1]) {
        throw new Error("Escolhe exatamente 2 cartas diferentes para passar.");
      }
      const hand = this.hands[seat];
      for (const c of list) {
        if (!hand.includes(c)) throw new Error("Carta inválida para passar: " + c);
      }
      this.passSelections[seat] = list;

      if (JOGADORES.every((s) => Array.isArray(this.passSelections[s]))) {
        for (const s of JOGADORES) {
          const out = new Set(this.passSelections[s]);
          this.hands[s] = this.hands[s].filter((c) => !out.has(c));
        }
        for (const s of JOGADORES) {
          const to = seguinte(s);
          this.hands[to].push(...this.passSelections[s]);
          this.passReceived[to] = this.passSelections[s].slice();
        }
        for (const s of JOGADORES) {
          this.initialHands[s] = this.hands[s].slice();
        }
        this.phase = "AUCTION";
        this.currentTurn = this.opener;
      }
    }

    getOpeningMinBid() {
      return this.arcadeMod && this.arcadeMod.id === "HIGH_STAKES" ? 55 : 45;
    }

    getAuctionMinBid() {
      return this.currentBid === null ? this.getOpeningMinBid() : this.currentBid + 1;
    }

    getPositionInAuction(seat) {
      if (seat === this.opener) return 0;
      if (seat === seguinte(this.opener)) return 1;
      return 2;
    }

    applyBid(seat, bid) {
      if (this.phase !== "AUCTION") {
        throw new Error("Não estamos na fase de leilão.");
      }
      if (seat !== this.currentTurn) {
        throw new Error("Não é a vez de " + seat + " licitar.");
      }
      const minBid = this.getAuctionMinBid();

      if (bid === null || bid === undefined) {
        this.auctionHistory.push({ seat, bid: null });
        this.consecutivePasses += 1;
        this.bannerEvent = { type: "PASS", seat };

        if (this.currentBid === null && this.consecutivePasses === 3) {
          // Todos passaram -> o distribuidor, que abriu o leilão, joga no mínimo da ronda
          const drawn = this.dealer;
          this.apostador = drawn;
          this.aposta = this.getOpeningMinBid();
          this.forcedAuction = true;
          this.currentTurn = drawn;
          const skipTrump = !!this.trump || (this.arcadeMod && this.arcadeMod.id === "NO_TRUMP");
          this.phase = skipTrump ? "EXCHANGE" : "TRUMP";
          this.bannerEvent = { type: "FORCED_45", seat: drawn, bid: this.aposta };
          return;
        }
        if (this.currentBid !== null && this.consecutivePasses === 2) {
          this.apostador = this.currentLeader;
          this.aposta = this.currentBid;
          this.forcedAuction = false;
          this.currentTurn = this.apostador;
          const skipTrump = !!this.trump || (this.arcadeMod && this.arcadeMod.id === "NO_TRUMP");
          this.phase = skipTrump ? "EXCHANGE" : "TRUMP";
          this.bannerEvent = {
            type: "AUCTION_WON",
            seat: this.apostador,
            bid: this.aposta,
            premio: premio(this.aposta),
          };
          return;
        }
        this.currentTurn = seguinte(seat);
        return;
      }

      if (!Number.isInteger(bid) || bid < minBid || bid > APOSTA_MAX) {
        throw new Error("Aposta ilegal: " + bid + " (mínimo " + minBid + ")");
      }
      if (this.auctionBanned[seat]) throw new Error("Já não podes apostar nesta ronda.");
      this.auctionSkipped[seat] = false;
      this.auctionHistory.push({ seat, bid });
      this.currentBid = bid;
      this.currentLeader = seat;
      this.consecutivePasses = 0;
      this.bannerEvent = { type: "BID", seat, bid, premio: premio(bid) };

      if (bid === APOSTA_MAX) {
        this.apostador = seat;
        this.aposta = bid;
        this.forcedAuction = false;
        this.currentTurn = seat;
        const skipTrump = !!this.trump || (this.arcadeMod && this.arcadeMod.id === "NO_TRUMP");
        this.phase = skipTrump ? "EXCHANGE" : "TRUMP";
        this.bannerEvent = {
          type: "AUCTION_WON",
          seat: this.apostador,
          bid,
          premio: premio(bid),
        };
        return;
      }
      this.currentTurn = seguinte(seat);
    }

    setAuctionSkip(seat, skip) {
      if (this.phase !== "AUCTION") return;
      if (!JOGADORES.includes(seat) || this.auctionBanned[seat]) return;
      this.auctionSkipped[seat] = !!skip;
      if (this.auctionSkipped[seat] && this.currentTurn === seat) {
        this.applyBid(seat, null);
      }
    }

    /** Tira alguém do leilão até ao fim da ronda. Se todos passarem, o dealer joga a 45 na mesma. */
    banFromAuction(seat) {
      if (this.phase !== "AUCTION") return;
      this.auctionSkipped[seat] = true;
      this.auctionBanned[seat] = true;
    }

    /** Escalões para onde o vencedor do leilão ainda pode subir (vazio nos 45 obrigatórios). */
    getRaiseOptions() {
      if (this.phase !== "TRUMP" || this.forcedAuction) return [];
      return LIMIARES.filter((x) => x > this.aposta);
    }

    /** raiseTo (opcional): subir a própria aposta para um escalão acima, antes de ver o monte. */
    applyTrump(seat, suit, raiseTo) {
      if (this.phase !== "TRUMP") {
        throw new Error("Não estamos na fase de escolha de trunfo.");
      }
      if (seat !== this.apostador) {
        throw new Error("Só o apostador pode escolher o trunfo.");
      }
      if (!NAIPES.includes(suit)) {
        throw new Error("Naipe de trunfo inválido: " + suit);
      }
      if (raiseTo !== undefined && raiseTo !== null && raiseTo !== this.aposta) {
        if (!this.getRaiseOptions().includes(raiseTo)) {
          throw new Error("Subida de aposta ilegal: " + raiseTo);
        }
        this.raisedFrom = this.aposta;
        this.aposta = raiseTo;
      }
      this.trump = suit;
      if (this.arcadeMod && this.arcadeMod.id === "NO_EXCHANGE") {
        // Modo Arcade "Mão Fechada": salta as trocas e arranca logo as 10 vazas
        this.discards = [];
        this.drawnCards = [];
        this.exchangeCount = 0;
        this.phase = "PLAY";
        this.trickNumber = 1;
        this.currentTrick = [];
        this.currentTurn = this.apostador;
        this.bannerEvent = { type: "TRUMP", seat, suit };
        return;
      }
      this.phase = "EXCHANGE";
      this.currentTurn = this.apostador;
      this.bannerEvent = { type: "TRUMP", seat, suit };
    }

    applyExchange(seat, discards) {
      if (this.phase !== "EXCHANGE") {
        throw new Error("Não estamos na fase de troca.");
      }
      if (seat !== this.apostador) {
        throw new Error("Só o apostador pode trocar cartas.");
      }
      const list = Array.isArray(discards) ? discards : [];
      if (list.length > 3) {
        throw new Error("Máximo de 3 cartas para trocar.");
      }
      const seen = new Set();
      const hand = this.hands[seat];
      for (const c of list) {
        if (seen.has(c) || !hand.includes(c)) {
          throw new Error("Carta de descarte inválida: " + c);
        }
        seen.add(c);
      }

      // Remover descartes da mão e comprar k do topo do monte
      for (const c of list) {
        const idx = hand.indexOf(c);
        hand.splice(idx, 1);
      }
      const k = list.length;
      const drawn = this.monte.slice(0, k);
      for (const c of drawn) {
        hand.push(c);
      }
      this.discards = list.slice();
      this.drawnCards = drawn.slice();
      this.exchangeCount = k;

      // Iniciar jogo das 10 vazas — apostador sai na 1.ª vaza
      this.phase = "PLAY";
      this.trickNumber = 1;
      this.currentTrick = [];
      this.currentTurn = this.apostador;
      this.bannerEvent = { type: "EXCHANGE", seat, count: k };
    }

    applyPlay(seat, card) {
      if (this.phase !== "PLAY") {
        throw new Error("Não estamos na fase de jogo de vazas.");
      }
      if (seat !== this.currentTurn) {
        throw new Error("Não é a vez de " + seat + " jogar.");
      }
      const hand = this.hands[seat];
      const legal = legais(hand, this.currentTrick);
      if (!legal.includes(card)) {
        throw new Error("Jogada ilegal (" + card + "): tem de assistir ao naipe.");
      }
      const idx = hand.indexOf(card);
      hand.splice(idx, 1);
      this.currentTrick.push({ seat, card });
      this.bannerEvent = null;

      if (this.currentTrick.length < 3) {
        this.currentTurn = seguinte(seat);
        return { trickComplete: false };
      }

      // Vaza completa
      const winner = ganhar(this.currentTrick, this.trump);
      const rawValue = this.currentTrick.reduce((acc, p) => acc + cardPoints(p.card, this.trump, this.arcadeMod), 0);
      const value = (this.trickNumber === 10 && this.arcadeMod && this.arcadeMod.id === "DOUBLE_LAST_TRICK")
        ? rawValue * 2
        : rawValue;
      if (winner === this.apostador) {
        this.apostadorPoints += value;
      }
      this.tricksWon[winner] += 1;

      const trickRecord = {
        trickNumber: this.trickNumber,
        cards: this.currentTrick.map((p) => ({ seat: p.seat, card: p.card })),
        winner,
        value,
      };
      this.playedTricks.push(trickRecord);
      for (const p of this.currentTrick) {
        this.allPlaysFlat.push({ seat: p.seat, card: p.card });
      }
      this.lastTrick = trickRecord;
      this.phase = "TRICK_END";
      this.currentTurn = null;
      this.bannerEvent = {
        type: "TRICK_WON",
        winner,
        trickNumber: this.trickNumber,
      };
      return { trickComplete: true, winner, value };
    }

    advanceAfterTrick() {
      if (this.phase !== "TRICK_END") return;
      if (this.trickNumber < 10) {
        const nextLead = this.lastTrick.winner;
        this.currentTrick = [];
        this.trickNumber += 1;
        this.currentTurn = nextLead;
        this.phase = "PLAY";
        return;
      }

      // Fim das 10 vazas -> resolver Bullseye / Lucky / Unlucky (com suporte a modificadores Arcade!)
      const t = this.apostadorPoints;
      const b = this.aposta;
      const modId = this.arcadeMod ? this.arcadeMod.id : null;
      const topo = t === b ? null : this.monte[this.exchangeCount];
      const topo2 = (t !== b && modId === "DOUBLE_MONTE") ? this.monte[this.exchangeCount + 1] : null;
      let res;
      if (t === b) {
        res = { tipo: "Bullseye", final: t, ganhou: true, v: 0 };
      } else {
        const v1 = cardPoints(topo, this.trump, this.arcadeMod);
        const v2 = topo2 ? cardPoints(topo2, this.trump, this.arcadeMod) : 0;
        const vTot = v1 + v2;
        const f = t < b ? t + vTot : t - vTot;
        res = { tipo: t < b ? "Lucky" : "Unlucky", final: f, ganhou: f >= b, v: vTot, v1, v2 };
      }
      const bullseyeBonus = modId === "BULLSEYE_HUNT" ? 3 : BONUS_BULLSEYE;
      const bonus = res.tipo === "Bullseye" ? bullseyeBonus : 0;
      const noTrumpBonus = modId === "NO_TRUMP" && res.ganhou ? 1 : 0;
      const basePremio = premio(b) * (modId === "DOUBLE_PRIZE" ? 2 : 1);
      const rPremio = basePremio + bonus + noTrumpBonus;
      const ptsAfter = {};
      for (const j of JOGADORES) {
        ptsAfter[j] = this.scores[j] + ((j === this.apostador) === res.ganhou ? rPremio : 0);
      }

      this.resolution = {
        apostador: this.apostador,
        aposta: b,
        premio: rPremio,
        bonus,
        total: t,
        topo,
        topo2,
        tipo: res.tipo,
        v: res.v,
        v1: res.v1 || 0,
        v2: res.v2 || 0,
        final: res.final,
        ganhou: res.ganhou,
        arcadeMod: this.arcadeMod,
        scoresBefore: Object.assign({}, this.scores),
        scoresAfter: Object.assign({}, ptsAfter),
        discards: this.discards.slice(),
        exchangeCount: this.exchangeCount,
      };
      this.scores = ptsAfter;

      // Registo JSONL compatível com sueca_ha.py (Fase 5 do ROADMAP!)
      this.roundLogs.push({
        versao: "web-1.0",
        partida: this.matchId,
        ronda: this.roundNumber,
        desempate: this.config.desempate,
        agentes: {
          A: this.config.seats.A.isBot ? this.config.seats.A.botType : "HUMANO",
          B: this.config.seats.B.isBot ? this.config.seats.B.botType : "HUMANO",
          C: this.config.seats.C.isBot ? this.config.seats.C.botType : "HUMANO",
        },
        distribuidor: this.dealer,
        abertura: this.opener,
        maos: this.initialHands,
        leilao: this.auctionHistory.map((h) => ({ jogador: h.seat, aposta: h.bid })),
        forcada: this.forcedAuction,
        apostador: this.apostador,
        aposta: this.aposta,
        trunfo: this.trump,
        descarte: this.discards,
        recebidas: this.drawnCards,
        vazas: this.playedTricks.map((tr) => ({
          mesa: tr.cards.map((p) => [p.seat, p.card]),
          vencedor: tr.winner,
          valor: tr.value,
        })),
        total: t,
        tipo: res.tipo,
        carta: topo,
        final: res.final,
        ganhou: res.ganhou,
        premio: rPremio,
        antes: this.resolution.scoresBefore,
        depois: this.resolution.scoresAfter,
      });
      if (bonus) this.roundLogs[this.roundLogs.length - 1].bonus_bullseye = bonus;
      if (this.raisedFrom !== null) {
        this.roundLogs[this.roundLogs.length - 1].subiu_de = this.raisedFrom;
      }

      if (this.config.meta && this.config.meta !== META) this.roundLogs[this.roundLogs.length - 1].meta = this.config.meta;
      const wins = vencedoresPartida(this.scores, this.config.desempate, this.config.meta);
      if (wins.length > 0) {
        this.winners = wins;
        this.phase = "MATCH_END";
      } else {
        this.phase = "ROUND_END";
      }
      this.currentTrick = [];
      this.currentTurn = null;
    }

    nextRound() {
      if (this.phase !== "ROUND_END") return;
      this.dealer = seguinte(this.dealer);
      this.startRound();
    }

    /**
     * Constrói a Vista estritamente privada para o bot (compatível com bots.js).
     */
    getBotAuctionVista(seat) {
      // Os bots só conhecem partidas até 10. Faltar 3 pontos é o mesmo numa partida até 5, por isso soma-se a diferença.
      const extra = META - (this.config.meta || META);
      return {
        eu: seat,
        mao: this.hands[seat].slice(),
        pontos: [this.scores.A + extra, this.scores.B + extra, this.scores.C + extra],
        atual: this.currentBid,
        lider: this.currentLeader,
        passagens: this.consecutivePasses,
        posicao: this.getPositionInAuction(seat),
        historico: this.auctionHistory.map((h) => [h.seat, h.bid]),
        minAbertura: this.getOpeningMinBid(),
        trunfoFixo: this.arcadeMod && this.arcadeMod.id === "BLIND_TRUMP" ? this.trump : null,
      };
    }

    getBotPlayVista(seat) {
      return {
        eu: seat,
        mao: this.hands[seat].slice(),
        apostador: this.apostador,
        aposta: this.aposta,
        tr: this.trump,
        mesa: this.currentTrick.map((p) => [p.seat, p.card]),
        jogadas: this.allPlaysFlat.map((p) => [p.seat, p.card]),
        total: this.apostadorPoints,
        descartes: seat === this.apostador ? this.discards.slice() : [],
      };
    }

    /**
     * Estado sanitizado para enviar ao cliente de um lugar específico.
     * Nunca inclui cartas de outros jogadores nem o monte oculto!
     */
    getSanitizedView(viewerSeat) {
      const hand = viewerSeat && this.hands[viewerSeat]
        ? sortHand(this.hands[viewerSeat], this.trump)
        : [];
      const legalCards =
        this.phase === "PLAY" && this.currentTurn === viewerSeat
          ? legais(this.hands[viewerSeat], this.currentTrick)
          : [];

      const handCounts = {
        A: this.hands.A.length,
        B: this.hands.B.length,
        C: this.hands.C.length,
      };

      const isEndPhase = this.phase === "ROUND_END" || this.phase === "MATCH_END";

      return {
        viewerSeat,
        matchId: this.matchId,
        phase: this.phase,
        roundNumber: this.roundNumber,
        desempate: this.config.desempate,
        showPoints: !!this.config.showPoints,
        arcade: !!this.config.arcade,
        arcadeMod: this.arcadeMod,
        meta: this.config.meta || META,
        seats: this.config.seats,
        scores: Object.assign({}, this.scores),
        dealer: this.dealer,
        opener: this.opener,
        currentTurn: this.currentTurn,
        auctionHistory: this.auctionHistory.slice(),
        currentBid: this.currentBid,
        currentLeader: this.currentLeader,
        minBid: this.getAuctionMinBid(),
        auctionSkipped: Object.assign({}, this.auctionSkipped),
        auctionBanned: Object.assign({}, this.auctionBanned),
        forcedAuction: this.forcedAuction,
        apostador: this.apostador,
        aposta: this.aposta,
        raisedFrom: this.raisedFrom,
        raiseOptions: viewerSeat === this.apostador ? this.getRaiseOptions() : [],
        premio: this.aposta ? premio(this.aposta) : null,
        trump: this.trump,
        exchangeCount: this.exchangeCount,
        monteRemaining: Math.max(0, 10 - this.exchangeCount),
        myHand: hand,
        legalCards,
        myDiscards: viewerSeat === this.apostador ? this.discards.slice() : [],
        myDrawnCards:
          viewerSeat === this.apostador && this.trickNumber <= 1 && this.phase === "PLAY"
            ? this.drawnCards.slice()
            : (this.phase === "AUCTION" && viewerSeat && this.passReceived && this.passReceived[viewerSeat]
                ? this.passReceived[viewerSeat].slice()
                : []),
        passDone: {
          A: !!(this.passSelections && this.passSelections.A),
          B: !!(this.passSelections && this.passSelections.B),
          C: !!(this.passSelections && this.passSelections.C),
        },
        myPassDone: !!(viewerSeat && this.passSelections && this.passSelections[viewerSeat]),
        handCounts,
        trickNumber: this.trickNumber,
        currentTrick: this.currentTrick.slice(),
        lastTrick: this.lastTrick,
        tricksWon: Object.assign({}, this.tricksWon),
        // Pontos das vazas: só visíveis se showPoints estiver ligado OU no fim da ronda!
        visibleTrickPoints:
          this.config.showPoints || isEndPhase ? this.apostadorPoints : null,
        resolution: isEndPhase ? this.resolution : null,
        winners: this.winners.slice(),
        bannerEvent: this.bannerEvent,
        totalRoundsLogged: this.roundLogs.length,
        roundHistory: this.getRoundHistory(),
      };
    }

    /** Resumo público das rondas já terminadas (para a folha de jogo). */
    getRoundHistory() {
      return this.roundLogs.map((r) => ({
        ronda: r.ronda,
        apostador: r.apostador,
        aposta: r.aposta,
        trunfo: r.trunfo,
        total: r.total,
        final: r.final,
        tipo: r.tipo,
        carta: r.carta || null,
        ganhou: r.ganhou,
        premio: r.premio,
        depois: r.depois,
      }));
    }

    /** Recria uma partida a partir de JSON.parse(JSON.stringify(match)). */
    static restore(data) {
      if (!data || !data.config || !data.hands || !data.scores || !data.phase) {
        throw new Error("Partida guardada inválida.");
      }
      const match = new MatchController(data.config);
      for (const key of Object.keys(match)) {
        if (data[key] !== undefined) match[key] = data[key];
      }
      return match;
    }

    exportJSONL() {
      return this.roundLogs.map((r) => JSON.stringify(r)).join("\n") + "\n";
    }
  }

  /** Prémios divertidos de fim de partida (estilo Mario Party) calculados a partir do histórico real. */
  function computeMatchAwards(roundHistory) {
    const rounds = Array.isArray(roundHistory) ? roundHistory : [];
    if (!rounds.length) return [];

    const stats = {};
    for (const s of JOGADORES) {
      stats[s] = { bull: 0, luckyWin: 0, unluckyFail: 0, maxBid: 0, defStops: 0 };
    }
    for (const r of rounds) {
      const a = r.apostador;
      if (!stats[a]) continue;
      if (r.aposta > stats[a].maxBid) stats[a].maxBid = r.aposta;
      if (r.tipo === "Bullseye") stats[a].bull += 1;
      if (r.tipo === "Lucky" && r.ganhou) stats[a].luckyWin += 1;
      if (r.tipo === "Unlucky" && !r.ganhou) stats[a].unluckyFail += 1;
      if (!r.ganhou) {
        for (const s of JOGADORES) {
          if (s !== a) stats[s].defStops += 1;
        }
      }
    }

    const pickTop = (field, minVal) => {
      let bestSeat = null;
      let bestVal = minVal - 1;
      let tie = false;
      for (const s of JOGADORES) {
        const v = stats[s][field];
        if (v > bestVal) {
          bestVal = v;
          bestSeat = s;
          tie = false;
        } else if (v === bestVal && v >= minVal) {
          tie = true;
        }
      }
      return bestSeat && !tie ? { seat: bestSeat, val: bestVal } : null;
    };

    const awards = [];
    const bull = pickTop("bull", 1);
    if (bull) {
      awards.push({
        id: "sniper",
        icon: "🎯",
        title: "Sniper",
        seat: bull.seat,
        val: bull.val,
        descKey: bull.val === 1 ? "1 Bullseye em cheio!" : "{v} Bullseyes em cheio!",
      });
    }
    const lucky = pickTop("luckyWin", 1);
    if (lucky) {
      awards.push({
        id: "lucky",
        icon: "🍀",
        title: "Borrado da Mesa",
        seat: lucky.seat,
        val: lucky.val,
        descKey: lucky.val === 1 ? "Salvo 1 vez pela Lucky Card!" : "Salvo {v} vezes pela Lucky Card!",
      });
    }
    const cursed = pickTop("unluckyFail", 1);
    if (cursed) {
      awards.push({
        id: "cursed",
        icon: "💀",
        title: "Amaldiçoado",
        seat: cursed.seat,
        val: cursed.val,
        descKey: cursed.val === 1 ? "Tramado 1 vez pela Unlucky Card!" : "Tramado {v} vezes pela Unlucky Card!",
      });
    }
    const kami = pickTop("maxBid", 65);
    if (kami) {
      awards.push({
        id: "kamikaze",
        icon: "🔥",
        title: "Kamikaze",
        seat: kami.seat,
        val: kami.val,
        descKey: "Arriscou a maior aposta ({v} pts)!",
      });
    }
    const wall = pickTop("defStops", 2);
    if (wall && awards.length < 4) {
      awards.push({
        id: "wall",
        icon: "🧱",
        title: "Muralha",
        seat: wall.seat,
        val: wall.val,
        descKey: "Travou {v} apostas na defesa!",
      });
    }
    return awards.slice(0, 4);
  }

  /** Destaque automático "Momento da Partida" (jogada épica, milagre ou tragédia mais marcante). */
  function computeMatchHighlight(roundHistory) {
    const rounds = Array.isArray(roundHistory) ? roundHistory : [];
    if (!rounds.length) return null;

    let best = null;
    const consider = (priority, item) => {
      if (!best || priority > best.priority) best = Object.assign({ priority }, item);
    };

    for (const r of rounds) {
      const cardTxt = r.carta ? formatCardText(r.carta) : "";
      if (r.tipo === "Bullseye") {
        consider(120 + r.aposta + r.premio * 5, {
          kind: "bullseye",
          icon: "🎯",
          tag: "Momento da Partida",
          seat: r.apostador,
          ronda: r.ronda,
          aposta: r.aposta,
          premio: r.premio,
          total: r.total,
          final: r.final,
          carta: cardTxt,
        });
      } else if (r.tipo === "Lucky" && r.ganhou && r.aposta - r.total >= 4) {
        const gain = r.final - r.total;
        consider(95 + gain * 2 + r.premio * 5, {
          kind: "lucky_miracle",
          icon: "🍀",
          tag: "Milagre da Partida",
          seat: r.apostador,
          ronda: r.ronda,
          aposta: r.aposta,
          premio: r.premio,
          total: r.total,
          final: r.final,
          carta: cardTxt,
        });
      } else if (r.tipo === "Unlucky" && !r.ganhou) {
        const drop = r.total - r.final;
        consider(90 + drop * 2 + r.premio * 5, {
          kind: "unlucky_tragedy",
          icon: "💀",
          tag: "Maior Tragédia",
          seat: r.apostador,
          ronda: r.ronda,
          aposta: r.aposta,
          premio: r.premio,
          total: r.total,
          final: r.final,
          carta: cardTxt,
        });
      } else if (r.ganhou && r.aposta >= 65) {
        consider(75 + r.aposta, {
          kind: "epic_bid",
          icon: "🔥",
          tag: "Jogada da Partida",
          seat: r.apostador,
          ronda: r.ronda,
          aposta: r.aposta,
          premio: r.premio,
          total: r.total,
          final: r.final,
          carta: cardTxt,
        });
      } else if (!r.ganhou && r.aposta >= 65) {
        consider(72 + r.aposta, {
          kind: "epic_defense",
          icon: "🧱",
          tag: "Muralha da Partida",
          seat: r.apostador,
          ronda: r.ronda,
          aposta: r.aposta,
          premio: r.premio,
          total: r.total,
          final: r.final,
          carta: cardTxt,
        });
      } else {
        consider(20 + r.premio * 8 + (r.ganhou ? 5 : 0), {
          kind: "big_round",
          icon: "⚡",
          tag: "Ronda Decisiva",
          seat: r.apostador,
          ronda: r.ronda,
          aposta: r.aposta,
          premio: r.premio,
          total: r.total,
          final: r.final,
          ganhou: r.ganhou,
          carta: cardTxt,
        });
      }
    }
    return best;
  }

  /** Controlador da Sueca Portuguesa Clássica a 4 jogadores (2 vs 2: A+C contra B+D, meta 4 jogos). */
  class Sueca4MatchController {
    constructor(config) {
      this.isClassic4 = true;
      this.config = Object.assign(
        {
          showPoints: false,
          meta: 4, // 4 jogos para ganhar a partida (2 no modo rápido)
          seats: {
            A: { name: "Tu", isBot: false, botType: null },
            B: { name: "Bot Direita", isBot: true, botType: "HA-P2-DAG" },
            C: { name: "Parceiro", isBot: true, botType: "HA-P2-DAG" },
            D: { name: "Bot Esquerda", isBot: true, botType: "HA-B" },
          },
        },
        config || {}
      );
      this.matchId = Date.now().toString(36) + "-4p-" + secureRandomInt(9999);
      this.meta = this.config.meta || 4;
      this.teamScores = { AC: 0, BD: 0 };
      this.scores = { A: 0, B: 0, C: 0, D: 0 };
      this.roundNumber = 0;
      this.dealer = JOGADORES_4[secureRandomInt(4)];
      this.phase = "IDLE";
      this.winners = [];
      this.roundLogs = [];
      this._clearRoundState();
    }

    _clearRoundState() {
      this.deck = [];
      this.monte = [];
      this.auctionHistory = [];
      this.hands = { A: [], B: [], C: [], D: [] };
      this.initialHands = { A: [], B: [], C: [], D: [] };
      this.trump = null;
      this.trumpCard = null;
      this.currentTurn = null;
      this.trickNumber = 0;
      this.currentTrick = [];
      this.playedTricks = [];
      this.allPlaysFlat = [];
      this.tricksWon = { A: 0, B: 0, C: 0, D: 0 };
      this.teamPoints = { AC: 0, BD: 0 };
      this.lastTrick = null;
      this.resolution = null;
      this.bannerEvent = null;
    }

    startMatch() {
      this.matchId = Date.now().toString(36) + "-4p-" + secureRandomInt(9999);
      this.teamScores = { AC: 0, BD: 0 };
      this.scores = { A: 0, B: 0, C: 0, D: 0 };
      this.roundNumber = 0;
      this.winners = [];
      this.roundLogs = [];
      this.dealer = JOGADORES_4[secureRandomInt(4)];
      this.startRound();
    }

    startRound() {
      this._clearRoundState();
      this.roundNumber += 1;
      this.deck = shuffleDeck();
      let seat = seguinte4(this.dealer);
      for (let i = 0; i < 40; i++) {
        this.hands[seat].push(this.deck[i]);
        seat = seguinte4(seat);
      }
      for (const j of JOGADORES_4) this.initialHands[j] = this.hands[j].slice();
      // Última carta do distribuidor vira para definir o trunfo (regra clássica da Sueca!)
      const dealerHand = this.hands[this.dealer];
      this.trumpCard = dealerHand[dealerHand.length - 1];
      this.trump = this.trumpCard[1];
      this.trickNumber = 1;
      this.currentTurn = seguinte4(this.dealer);
      this.phase = "PLAY";
      this.bannerEvent = {
        type: "ROUND_START",
        round: this.roundNumber,
        dealer: this.dealer,
        trumpCard: this.trumpCard,
      };
    }

    applyPlay(seat, card) {
      if (this.phase !== "PLAY") throw new Error("Não estamos na fase de jogar cartas.");
      if (seat !== this.currentTurn) throw new Error("Não é a vez de " + seat);
      const legal = legais(this.hands[seat], this.currentTrick);
      if (!legal.includes(card)) throw new Error("Jogada ilegal (" + card + "): tens de assistir ao naipe!");
      this.hands[seat] = this.hands[seat].filter((c) => c !== card);
      this.currentTrick.push({ seat, card });
      if (this.currentTrick.length < 4) {
        this.currentTurn = seguinte4(seat);
        return { trickComplete: false };
      }
      const winner = ganhar(this.currentTrick, this.trump);
      const value = this.currentTrick.reduce((acc, p) => acc + VALOR[p.card[0]], 0);
      this.teamPoints[teamOf4(winner)] += value;
      this.tricksWon[winner] += 1;

      const trickRecord = {
        trickNumber: this.trickNumber,
        cards: this.currentTrick.map((p) => ({ seat: p.seat, card: p.card })),
        winner,
        value,
      };
      this.playedTricks.push(trickRecord);
      for (const p of this.currentTrick) this.allPlaysFlat.push({ seat: p.seat, card: p.card });
      this.lastTrick = trickRecord;
      this.phase = "TRICK_END";
      this.currentTurn = null;
      this.bannerEvent = { type: "TRICK_WON", winner, trickNumber: this.trickNumber };
      return { trickComplete: true, winner, value };
    }

    advanceAfterTrick() {
      if (this.phase !== "TRICK_END") return;
      if (this.trickNumber < 10) {
        this.currentTrick = [];
        this.trickNumber += 1;
        this.currentTurn = this.lastTrick.winner;
        this.phase = "PLAY";
        return;
      }
      this._resolveRound();
    }

    _resolveRound() {
      const ptsAC = this.teamPoints.AC;
      const ptsBD = this.teamPoints.BD;
      let winnerTeam = null;
      let premio = 0;
      let tipo = "Empate";
      if (ptsAC !== ptsBD) {
        winnerTeam = ptsAC > ptsBD ? "AC" : "BD";
        const hi = Math.max(ptsAC, ptsBD);
        if (hi === 120) { premio = 4; tipo = "Bandeira"; }
        else if (hi >= 91) { premio = 2; tipo = "Risca"; }
        else { premio = 1; tipo = "Vitória"; }
      }
      const beforeTeam = Object.assign({}, this.teamScores);
      const beforeScores = Object.assign({}, this.scores);
      if (winnerTeam) this.teamScores[winnerTeam] += premio;
      this.scores = {
        A: this.teamScores.AC,
        C: this.teamScores.AC,
        B: this.teamScores.BD,
        D: this.teamScores.BD,
      };
      const meta = this.config.meta || 4;
      const teamPointsSnap = { AC: ptsAC, BD: ptsBD };
      const teamScoresAfterSnap = Object.assign({}, this.teamScores);
      this.resolution = {
        isClassic4: true,
        ptsAC,
        ptsBD,
        teamPoints: teamPointsSnap,
        winnerTeam,
        winningTeam: winnerTeam,
        tipo,
        label: tipo,
        premio,
        gamesAwarded: premio,
        trump: this.trump,
        trumpCard: this.trumpCard,
        teamScoresBefore: beforeTeam,
        teamScoresAfter: teamScoresAfterSnap,
        scoresBefore: beforeScores,
        scoresAfter: Object.assign({}, this.scores),
      };
      this.roundLogs.push({
        ronda: this.roundNumber,
        isClassic4: true,
        trunfo: this.trump,
        ptsAC,
        ptsBD,
        teamPoints: teamPointsSnap,
        winnerTeam,
        winningTeam: winnerTeam,
        tipo,
        label: tipo,
        premio,
        gamesAwarded: premio,
        teamScoresAfter: teamScoresAfterSnap,
        depois: Object.assign({}, this.scores),
      });
      if (this.teamScores.AC >= meta || this.teamScores.BD >= meta) {
        this.winners = this.teamScores.AC >= this.teamScores.BD ? ["A", "C"] : ["B", "D"];
        this.phase = "MATCH_END";
      } else {
        this.phase = "ROUND_END";
      }
      this.currentTrick = [];
      this.currentTurn = null;
    }

    nextRound() {
      if (this.phase !== "ROUND_END") return;
      this.dealer = seguinte4(this.dealer);
      this.startRound();
    }

    getBotPlayVista(seat) {
      return {
        eu: seat,
        parceiro: parceiro4(seat),
        mao: this.hands[seat].slice(),
        trunfo: this.trump,
        mesa: this.currentTrick.map((p) => [p.seat, p.card]),
        jogadas: this.allPlaysFlat.map((p) => [p.seat, p.card]),
        vaza: this.trickNumber,
      };
    }

    getSanitizedView(viewerSeat) {
      const hand = viewerSeat && this.hands[viewerSeat]
        ? sortHand(this.hands[viewerSeat], this.trump)
        : [];
      const legalCards =
        this.phase === "PLAY" && viewerSeat && this.currentTurn === viewerSeat
          ? legais(this.hands[viewerSeat], this.currentTrick)
          : [];
      const isEndPhase = this.phase === "ROUND_END" || this.phase === "MATCH_END";
      const myTeam = viewerSeat && JOGADORES_4.includes(viewerSeat) ? teamOf4(viewerSeat) : "AC";
      return {
        isClassic4: true,
        viewerSeat,
        matchId: this.matchId,
        phase: this.phase,
        roundNumber: this.roundNumber,
        showPoints: !!this.config.showPoints,
        meta: this.config.meta || 4,
        seats: this.config.seats,
        scores: Object.assign({}, this.scores),
        teamScores: Object.assign({}, this.teamScores),
        dealer: this.dealer,
        currentTurn: this.currentTurn,
        trump: this.trump,
        trumpCard: this.trumpCard,
        myHand: hand,
        legalCards,
        myDiscards: [],
        myDrawnCards: [],
        handCounts: {
          A: this.hands.A.length,
          B: this.hands.B.length,
          C: this.hands.C.length,
          D: this.hands.D.length,
        },
        trickNumber: this.trickNumber,
        currentTrick: this.currentTrick.slice(),
        lastTrick: this.lastTrick,
        tricksWon: Object.assign({}, this.tricksWon),
        visibleTeamPoints: this.config.showPoints || isEndPhase ? Object.assign({}, this.teamPoints) : null,
        visibleTrickPoints: this.config.showPoints || isEndPhase ? this.teamPoints[myTeam] : null,
        resolution: isEndPhase ? this.resolution : null,
        winners: this.winners.slice(),
        bannerEvent: this.bannerEvent,
        roundHistory: this.roundLogs.slice(),
        auctionHistory: [],
        auctionSkipped: {},
        auctionBanned: {},
        monteRemaining: 0,
      };
    }

    static restore(data) {
      const m = new Sueca4MatchController(data.config);
      for (const k of Object.keys(m)) if (data[k] !== undefined) m[k] = data[k];
      return m;
    }

    exportJSONL() {
      return this.roundLogs.map((r) => JSON.stringify(r)).join("\n") + "\n";
    }
  }

  // =========================================================================
  // Sueca Italiana — 5 Jogadores (2 vs 3 · Leilão a partir de 60 · Parceiro Secreto)
  // =========================================================================
  const JOGADORES_5 = ["A", "B", "C", "D", "E"];
  const seguinte5 = (j) => JOGADORES_5[(JOGADORES_5.indexOf(j) + 1) % 5];
  const anterior5 = (j) => JOGADORES_5[(JOGADORES_5.indexOf(j) + 4) % 5];
  const ITALIANA_MIN_BID = 60;

  /** Multiplicador base de pontos na Sueca Italiana (60–74: ×1, 75–89: ×2, 90–104: ×3, 105–120: ×4). */
  function premioItaliana(aposta) {
    if (aposta >= 105) return 4;
    if (aposta >= 90) return 3;
    if (aposta >= 75) return 2;
    return 1;
  }

  class SuecaItaliana5MatchController {
    constructor(config) {
      this.isItaliana5 = true;
      this.config = Object.assign(
        {
          showPoints: false,
          meta: 10,
          seats: {
            A: { name: "Jogador 1", isBot: false, botType: null },
            B: { name: "Bot 1", isBot: true, botType: "HA-P2-DAG" },
            C: { name: "Bot 2", isBot: true, botType: "HA-B" },
            D: { name: "Bot 3", isBot: true, botType: "HA-P2-DAG" },
            E: { name: "Bot 4", isBot: true, botType: "HA-B" },
          },
        },
        config || {}
      );
      this.matchId = Date.now().toString(36) + "-5p-" + secureRandomInt(9999);
      this.meta = this.config.meta || 10;
      this.scores = { A: 0, B: 0, C: 0, D: 0, E: 0 };
      this.roundNumber = 0;
      this.dealer = JOGADORES_5[secureRandomInt(5)];
      this.phase = "IDLE";
      this.winners = [];
      this.roundLogs = [];
      this._clearRoundState();
    }

    _clearRoundState() {
      this.deck = [];
      this.monte = [];
      this.hands = { A: [], B: [], C: [], D: [], E: [] };
      this.initialHands = { A: [], B: [], C: [], D: [], E: [] };
      this.opener = null;
      this.currentTurn = null;
      this.auctionHistory = [];
      this.auctionSkipped = { A: false, B: false, C: false, D: false, E: false };
      this.auctionPassed = { A: false, B: false, C: false, D: false, E: false };
      this.auctionBanned = { A: false, B: false, C: false, D: false, E: false };
      this.currentBid = null;
      this.currentLeader = null;
      this.forcedAuction = false;
      this.apostador = null;
      this.aposta = null;
      this.trump = null;
      this.partnerCard = null;
      this.secretPartner = null;
      this.partnerRevealed = false;
      this.isSolo = false;
      this.trickNumber = 0;
      this.currentTrick = [];
      this.playedTricks = [];
      this.allPlaysFlat = [];
      this.tricksWon = { A: 0, B: 0, C: 0, D: 0, E: 0 };
      this.trickPoints = { A: 0, B: 0, C: 0, D: 0, E: 0 };
      this.lastTrick = null;
      this.resolution = null;
      this.bannerEvent = null;
    }

    startMatch() {
      this.matchId = Date.now().toString(36) + "-5p-" + secureRandomInt(9999);
      this.scores = { A: 0, B: 0, C: 0, D: 0, E: 0 };
      this.roundNumber = 0;
      this.winners = [];
      this.roundLogs = [];
      this.dealer = JOGADORES_5[secureRandomInt(5)];
      this.startRound();
    }

    startRound() {
      this._clearRoundState();
      this.roundNumber += 1;
      this.deck = shuffleDeck();
      let seat = seguinte5(this.dealer);
      for (let i = 0; i < 40; i++) {
        this.hands[seat].push(this.deck[i]);
        seat = seguinte5(seat);
      }
      for (const j of JOGADORES_5) this.initialHands[j] = this.hands[j].slice();
      this.opener = this.dealer;
      this.currentTurn = this.dealer;
      this.phase = "AUCTION";
      this.bannerEvent = { type: "ROUND_START", round: this.roundNumber, dealer: this.dealer };
    }

    getAuctionMinBid() {
      return this.currentBid === null ? ITALIANA_MIN_BID : this.currentBid + 1;
    }

    setAuctionSkip(seat, active) {
      if (this.phase !== "AUCTION" || !JOGADORES_5.includes(seat)) return;
      this.auctionSkipped[seat] = !!active;
      if (active && this.currentTurn === seat) {
        this.applyBid(seat, null);
      }
    }

    banFromAuction(seat) {
      if (this.phase !== "AUCTION" || !JOGADORES_5.includes(seat)) return;
      this.auctionBanned[seat] = true;
      this.setAuctionSkip(seat, true);
    }

    _nextActiveBidder(fromSeat) {
      let cand = seguinte5(fromSeat);
      for (let i = 0; i < 5; i++) {
        if (!this.auctionPassed[cand]) return cand;
        cand = seguinte5(cand);
      }
      return null;
    }

    applyBid(seat, bid) {
      if (this.phase !== "AUCTION") throw new Error("Não estamos na fase de leilão.");
      if (seat !== this.currentTurn) throw new Error("Não é a vez de " + seat);

      if (bid === null || bid === undefined) {
        this.auctionHistory.push({ seat, bid: null });
        this.auctionPassed[seat] = true;
        const active = JOGADORES_5.filter((s) => !this.auctionPassed[s]);
        if (active.length === 0) {
          // Todos passaram sem licitar -> dealer joga obrigado a 60
          this.apostador = this.dealer;
          this.aposta = ITALIANA_MIN_BID;
          this.forcedAuction = true;
          this.phase = "CALL";
          this.currentTurn = this.apostador;
          this.bannerEvent = { type: "FORCED_60", seat: this.apostador, bid: ITALIANA_MIN_BID };
          return;
        }
        if (active.length === 1 && this.currentLeader !== null && active[0] === this.currentLeader) {
          this.apostador = this.currentLeader;
          this.aposta = this.currentBid;
          this.phase = "CALL";
          this.currentTurn = this.apostador;
          this.bannerEvent = { type: "AUCTION_WON", seat: this.apostador, bid: this.aposta };
          return;
        }
        this.currentTurn = this._nextActiveBidder(seat);
        return;
      }

      const n = Number(bid);
      const minB = this.getAuctionMinBid();
      if (!Number.isInteger(n) || n < minB || n > APOSTA_MAX) {
        throw new Error("Aposta ilegal (" + bid + "). Mínimo: " + minB + ", Máximo: " + APOSTA_MAX);
      }
      this.currentBid = n;
      this.currentLeader = seat;
      this.auctionHistory.push({ seat, bid: n });

      const activeOthers = JOGADORES_5.filter((s) => s !== seat && !this.auctionPassed[s]);
      if (n === APOSTA_MAX || activeOthers.length === 0) {
        this.apostador = seat;
        this.aposta = n;
        this.phase = "CALL";
        this.currentTurn = this.apostador;
        this.bannerEvent = { type: "AUCTION_WON", seat: this.apostador, bid: this.aposta };
        return;
      }
      this.currentTurn = this._nextActiveBidder(seat);
    }

    /** Apostador anuncia o trunfo e a carta do parceiro secreto. */
    applyCall(seat, suit, card) {
      if (this.phase !== "CALL") throw new Error("Não estamos na fase de escolher trunfo e parceiro.");
      if (seat !== this.apostador) throw new Error("Só o apostador pode escolher o trunfo e a carta parceira.");
      if (!NAIPES.includes(suit)) throw new Error("Naipe de trunfo inválido: " + suit);
      if (!BARALHO.includes(card)) throw new Error("Carta parceira inválida: " + card);

      this.trump = suit;
      this.partnerCard = card;
      let holder = null;
      for (const s of JOGADORES_5) {
        if (this.hands[s].includes(card)) {
          holder = s;
          break;
        }
      }
      this.secretPartner = holder || seat;
      this.isSolo = this.secretPartner === this.apostador;
      this.partnerRevealed = this.isSolo; // se chamou carta da própria mão, joga 1v4 (sem parceiro secreto)
      this.trickNumber = 1;
      this.currentTurn = this.apostador;
      this.phase = "PLAY";
      this.bannerEvent = {
        type: "PARTNER_CALLED",
        seat: this.apostador,
        suit,
        card,
        solo: this.isSolo,
      };
    }

    applyPlay(seat, card) {
      if (this.phase !== "PLAY") throw new Error("Não estamos na fase de jogar cartas.");
      if (seat !== this.currentTurn) throw new Error("Não é a vez de " + seat);
      const legal = legais(this.hands[seat], this.currentTrick);
      if (!legal.includes(card)) throw new Error("Jogada ilegal (" + card + "): tens de assistir ao naipe!");

      this.hands[seat] = this.hands[seat].filter((c) => c !== card);
      this.currentTrick.push({ seat, card });

      let justRevealed = false;
      if (!this.partnerRevealed && card === this.partnerCard) {
        this.partnerRevealed = true;
        justRevealed = true;
      }

      if (this.currentTrick.length < 5) {
        this.currentTurn = seguinte5(seat);
        if (justRevealed) {
          this.bannerEvent = { type: "PARTNER_REVEALED", seat, card };
        }
        return { trickComplete: false, partnerRevealed: justRevealed };
      }

      const winner = ganhar(this.currentTrick, this.trump);
      const value = this.currentTrick.reduce((acc, p) => acc + VALOR[p.card[0]], 0);
      this.trickPoints[winner] += value;
      this.tricksWon[winner] += 1;

      const trickRecord = {
        trickNumber: this.trickNumber,
        cards: this.currentTrick.map((p) => ({ seat: p.seat, card: p.card })),
        winner,
        value,
      };
      this.playedTricks.push(trickRecord);
      for (const p of this.currentTrick) this.allPlaysFlat.push({ seat: p.seat, card: p.card });
      this.lastTrick = trickRecord;
      this.phase = "TRICK_END";
      this.currentTurn = null;
      this.bannerEvent = justRevealed
        ? { type: "PARTNER_REVEALED", seat, card }
        : { type: "TRICK_WON", winner, trickNumber: this.trickNumber };
      return { trickComplete: true, winner, value, partnerRevealed: justRevealed };
    }

    advanceAfterTrick() {
      if (this.phase !== "TRICK_END") return;
      if (this.trickNumber < 8) {
        this.currentTrick = [];
        this.trickNumber += 1;
        this.currentTurn = this.lastTrick.winner;
        this.phase = "PLAY";
        return;
      }
      this._resolveRound();
    }

    _resolveRound() {
      this.partnerRevealed = true;
      const ap = this.apostador;
      const pt = this.secretPartner;
      const solo = this.isSolo || pt === ap;
      const attackPoints = solo
        ? (this.trickPoints[ap] || 0)
        : (this.trickPoints[ap] || 0) + (this.trickPoints[pt] || 0);
      const defensePoints = 120 - attackPoints;
      const ganhou = attackPoints >= this.aposta;
      const base = premioItaliana(this.aposta);

      const beforeScores = Object.assign({}, this.scores);
      const deltas = { A: 0, B: 0, C: 0, D: 0, E: 0 };
      if (ganhou) {
        if (solo) {
          deltas[ap] = base * 4;
        } else {
          deltas[ap] = base * 2;
          deltas[pt] = base;
        }
      } else {
        for (const s of JOGADORES_5) {
          if (s !== ap && s !== pt) deltas[s] = base;
        }
      }
      for (const s of JOGADORES_5) this.scores[s] += deltas[s];

      this.resolution = {
        isItaliana5: true,
        apostador: ap,
        partner: solo ? null : pt,
        partnerCard: this.partnerCard,
        solo,
        aposta: this.aposta,
        trump: this.trump,
        attackPoints,
        defensePoints,
        ganhou,
        basePremio: base,
        deltas,
        scoresBefore: beforeScores,
        scoresAfter: Object.assign({}, this.scores),
      };

      this.roundLogs.push({
        ronda: this.roundNumber,
        isItaliana5: true,
        apostador: ap,
        partner: solo ? null : pt,
        partnerCard: this.partnerCard,
        solo,
        aposta: this.aposta,
        trunfo: this.trump,
        attackPoints,
        defensePoints,
        ganhou,
        basePremio: base,
        deltas,
        depois: Object.assign({}, this.scores),
      });

      const meta = this.config.meta || 10;
      const maxSc = Math.max(...JOGADORES_5.map((s) => this.scores[s]));
      if (maxSc >= meta) {
        this.winners = JOGADORES_5.filter((s) => this.scores[s] === maxSc);
        this.phase = "MATCH_END";
      } else {
        this.phase = "ROUND_END";
      }
      this.currentTrick = [];
      this.currentTurn = null;
    }

    nextRound() {
      if (this.phase !== "ROUND_END") return;
      this.dealer = seguinte5(this.dealer);
      this.startRound();
    }

    getBotAuctionVista(seat) {
      return {
        eu: seat,
        mao: this.hands[seat].slice(),
        atual: this.currentBid,
        lider: this.currentLeader,
        minBid: this.getAuctionMinBid(),
        scores: Object.assign({}, this.scores),
        meta: this.config.meta || 10,
      };
    }

    getBotPlayVista(seat) {
      const iAmPartner = seat === this.secretPartner && !this.isSolo;
      const knownPartner = this.partnerRevealed
        ? (this.isSolo ? null : this.secretPartner)
        : (iAmPartner ? seat : null);
      return {
        eu: seat,
        mao: this.hands[seat].slice(),
        apostador: this.apostador,
        partnerCard: this.partnerCard,
        knownPartner,
        partnerRevealed: this.partnerRevealed,
        solo: this.isSolo,
        trunfo: this.trump,
        mesa: this.currentTrick.map((p) => [p.seat, p.card]),
        jogadas: this.allPlaysFlat.map((p) => [p.seat, p.card]),
        vaza: this.trickNumber,
      };
    }

    getSanitizedView(viewerSeat) {
      const hand = viewerSeat && this.hands[viewerSeat]
        ? sortHand(this.hands[viewerSeat], this.trump)
        : [];
      const legalCards =
        this.phase === "PLAY" && viewerSeat && this.currentTurn === viewerSeat
          ? legais(this.hands[viewerSeat], this.currentTrick)
          : [];
      const isEndPhase = this.phase === "ROUND_END" || this.phase === "MATCH_END";
      const iAmSecretPartner = !!(
        viewerSeat &&
        !this.isSolo &&
        this.secretPartner &&
        viewerSeat === this.secretPartner &&
        viewerSeat !== this.apostador
      );
      const revealedPartner = (this.partnerRevealed || isEndPhase) && !this.isSolo ? this.secretPartner : null;

      return {
        isItaliana5: true,
        viewerSeat,
        matchId: this.matchId,
        phase: this.phase,
        roundNumber: this.roundNumber,
        showPoints: !!this.config.showPoints,
        meta: this.config.meta || 10,
        seats: this.config.seats,
        scores: Object.assign({}, this.scores),
        dealer: this.dealer,
        opener: this.opener,
        currentTurn: this.currentTurn,
        auctionHistory: this.auctionHistory.slice(),
        auctionSkipped: Object.assign({}, this.auctionSkipped),
        auctionPassed: Object.assign({}, this.auctionPassed),
        auctionBanned: Object.assign({}, this.auctionBanned),
        currentBid: this.currentBid,
        currentLeader: this.currentLeader,
        minBid: this.getAuctionMinBid(),
        forcedAuction: this.forcedAuction,
        apostador: this.apostador,
        aposta: this.aposta,
        premio: this.aposta ? premioItaliana(this.aposta) : null,
        trump: this.trump,
        partnerCard: this.partnerCard,
        partnerRevealed: this.partnerRevealed,
        revealedPartner,
        isSolo: this.isSolo,
        iAmSecretPartner,
        myHand: hand,
        legalCards,
        myDiscards: [],
        myDrawnCards: [],
        handCounts: {
          A: this.hands.A.length,
          B: this.hands.B.length,
          C: this.hands.C.length,
          D: this.hands.D.length,
          E: this.hands.E.length,
        },
        trickNumber: this.trickNumber,
        currentTrick: this.currentTrick.slice(),
        lastTrick: this.lastTrick,
        tricksWon: Object.assign({}, this.tricksWon),
        visibleTrickPoints:
          this.config.showPoints || isEndPhase
            ? (this.trickPoints[this.apostador] || 0) + (revealedPartner ? (this.trickPoints[revealedPartner] || 0) : 0)
            : null,
        resolution: isEndPhase ? this.resolution : null,
        winners: this.winners.slice(),
        bannerEvent: this.bannerEvent,
        roundHistory: this.roundLogs.slice(),
        monteRemaining: 0,
      };
    }

    static restore(data) {
      const m = new SuecaItaliana5MatchController(data.config);
      for (const k of Object.keys(m)) if (data[k] !== undefined) m[k] = data[k];
      return m;
    }

    exportJSONL() {
      return this.roundLogs.map((r) => JSON.stringify(r)).join("\n") + "\n";
    }
  }

  /** Avaliação ao vivo (0..100%) da hipótese do Apostador cumprir a aposta durante PLAY/TRICK_END (estilo barra Chess.com).
   *  Usado APENAS no Modo Treino local e para Espectadores online — nunca enviado a jogadores ativos online! */
  function computeLiveEval(match) {
    if (!match || match.isClassic4 || match.isItaliana5) return null;
    if ((match.phase !== "PLAY" && match.phase !== "TRICK_END") || !match.apostador || !match.aposta) return null;
    const ap = match.apostador;
    const B = match.aposta;
    const tr = match.trump;
    const mod = match.arcadeMod;
    const Tnow = match.apostadorPoints || 0;
    const doneTricks = match.phase === "TRICK_END" ? match.trickNumber : Math.max(0, match.trickNumber - 1);
    const remTricks = Math.max(0, 10 - doneTricks);

    // Pontos ainda em jogo nas mãos (excluindo a vaza atual se estivermos em PLAY)
    let remHandPts = 0;
    let apTrumps = 0, defTrumps = 0;
    let apPower = 0, defPower = 0;
    for (const s of JOGADORES) {
      const h = (match.hands && match.hands[s]) || [];
      for (const c of h) {
        const v = cardPoints(c, tr, mod);
        remHandPts += v;
        const isTr = !!(tr && c[1] === tr);
        const pw = (isTr ? 4.2 : 0) + (c[0] === "A" ? 3.8 : c[0] === "7" ? 2.6 : c[0] === "K" ? 1.1 : 0.25);
        if (s === ap) {
          if (isTr) apTrumps += 1;
          apPower += pw;
        } else {
          if (isTr) defTrumps += 1;
          defPower += pw;
        }
      }
    }

    // Avaliar a vaza atualmente na mesa (se PLAY com cartas jogadas)
    let curTrickExp = 0;
    let curTrickPts = 0;
    if (match.phase === "PLAY" && Array.isArray(match.currentTrick) && match.currentTrick.length > 0) {
      curTrickPts = match.currentTrick.reduce((acc, p) => acc + cardPoints(p.card, tr, mod), 0);
      if (mod && mod.id === "DOUBLE_LAST_TRICK" && match.trickNumber === 10) curTrickPts *= 2;
      const curWin = ganhar(match.currentTrick, tr);
      const playedCount = match.currentTrick.length;
      const apWinning = curWin === ap;
      // Quanto mais cartas na mesa, mais certo é o vencedor da vaza atual
      const certainty = playedCount === 2 ? 0.78 : 0.58;
      curTrickExp = curTrickPts * (apWinning ? certainty : (1 - certainty));
    }

    // Share esperado das restantes mãos (combinando poder de mão + vantagem de ser apostador/trunfo)
    const totPower = apPower + defPower;
    let apShare = totPower > 0 ? apPower / totPower : 0.42;
    if (apTrumps > defTrumps) apShare = Math.min(0.88, apShare + 0.06);
    if (match.currentTurn === ap && match.phase === "PLAY" && match.currentTrick.length === 0) {
      apShare = Math.min(0.9, apShare + 0.04);
    }

    const expFuturePts = curTrickExp + remHandPts * apShare;
    const expT = Tnow + expFuturePts;

    // Ajuste da Lucky / Unlucky Card quando todas as 10 vazas terminam
    if (remTricks === 0) {
      if (Tnow === B) return { pct: 100, expected: Tnow, aposta: B, currentPts: Tnow, tricksLeft: 0 };
      const diff = B - Tnow;
      const isDoubleMonte = !!(mod && mod.id === "DOUBLE_MONTE");
      const maxSwing = isDoubleMonte ? 22 : 11;
      let pEnd;
      if (diff > 0) {
        // Lucky Card: precisa de V >= diff
        if (diff > maxSwing) pEnd = 0;
        else if (diff <= 2) pEnd = isDoubleMonte ? 0.72 : 0.48;
        else if (diff <= 4) pEnd = isDoubleMonte ? 0.58 : 0.36;
        else if (diff <= 10) pEnd = isDoubleMonte ? 0.38 : 0.21;
        else pEnd = isDoubleMonte ? 0.22 : 0.10;
      } else {
        // Unlucky Card: sobrevive se V <= |diff|
        const margin = -diff;
        if (margin >= maxSwing) pEnd = 1;
        else if (margin >= 10) pEnd = isDoubleMonte ? 0.72 : 0.90;
        else if (margin >= 4) pEnd = isDoubleMonte ? 0.60 : 0.79;
        else if (margin >= 2) pEnd = isDoubleMonte ? 0.45 : 0.64;
        else pEnd = isDoubleMonte ? 0.30 : 0.52;
      }
      return { pct: Math.round(pEnd * 100), expected: Tnow, aposta: B, currentPts: Tnow, tricksLeft: 0 };
    }

    // Distribuição normal aproximada em torno de expT com desvio que encolhe à medida que as vazas acabam
    const sigma = Math.max(4.5, Math.sqrt(remTricks) * 5.8);
    // Nota: em Sueca Nuggers, a Unlucky Card subtrai ~3 pts quando T > B e a Lucky soma ~3 pts quando T < B,
    // pelo que o ponto neutro fica ligeiramente acima de B (~B + 0.5)
    const z = (expT - (B + 0.4)) / sigma;
    const prob = 1 / (1 + Math.exp(-1.7 * z));
    const pct = Math.max(2, Math.min(98, Math.round(prob * 100)));
    return {
      pct,
      expected: Math.round(expT),
      aposta: B,
      currentPts: Tnow,
      tricksLeft: remTricks,
    };
  }

  global.SuecaEngine = {
    NAIPES,
    SUIT_INFO,
    ORDEM,
    VALOR,
    RANK_LABEL,
    BARALHO,
    PESO,
    JOGADORES,
    JOGADORES_4,
    JOGADORES_5,
    LIMIARES,
    APOSTA_MAX,
    BONUS_BULLSEYE,
    DESEMPATES,
    META,
    ARCADE_MODS,
    ITALIANA_MIN_BID,
    cardPoints,
    pickBotPassCards,
    seguinte,
    anterior,
    seguinte4,
    anterior4,
    parceiro4,
    teamOf4,
    seguinte5,
    anterior5,
    premio,
    premioItaliana,
    resolver,
    legais,
    ganhar,
    marcar,
    vencedoresPartida,
    shuffleDeck,
    sortHand,
    formatCardText,
    computeMatchAwards,
    computeMatchHighlight,
    computeLiveEval,
    MatchController,
    Sueca4MatchController,
    SuecaItaliana5MatchController,
  };
})(window);
