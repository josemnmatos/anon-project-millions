/* Sueca Nuggers — Catálogo de conquistas.
 * Só regras, sem interface nem armazenamento (isso está em conta.js). Para juntar uma conquista basta
 * acrescentar uma entrada à lista, com um destes testes:
 *   total(c)  -> número, comparado com `goal` (c = resumo de todas as partidas; mostra barra de progresso)
 *   vaza(v)   -> no fim de cada vaza
 *   ronda(r)  -> no fim de cada ronda
 *   partida(p)-> no fim de cada partida
 * secret: true esconde a descrição até a conquista ser ganha.
 * Níveis: 1 = bronze, 2 = prata, 3 = ouro, 4 = platina (as secretas).
 * As partidas rápidas não contam para as de total nem de partida, a não ser com fast: true. */
(function (global) {
  "use strict";

  const E = global.SuecaEngine;
  const BOT_NAME = /\((Mestre|Difícil|Equilibrado|Conservador|Agressivo)\)$/;

  const strong = (card) => card[0] === "A" || card[0] === "7"; // ases e biscas

  // Só conta 6, depois 7 do mesmo naipe, e por fim o meu corte
  const sixSeven = ([a, b, c], mine, trump) =>
    a[0] === "6" && b[0] === "7" && a[1] === b[1] && a[1] !== trump && c === mine && c[1] === trump;

  /** Puxei o Ás de trunfo e caiu a bisca de um adversário que não tinha mais nenhum trunfo.
   * Só se sabe no fim da ronda, com as 10 vazas vistas; na última vaza qualquer carta é a única, por isso não conta. */
  function dryBisca(tricks, me, trump, apostador) {
    if (tricks.length !== 10) return false;
    return tricks.some((t) => {
      if (t.trickNumber === 10 || t.cards[0].seat !== me || t.cards[0].card !== "A" + trump) return false;
      const bisca = t.cards.find((p) => p.card === "7" + trump);
      if (!bisca || (me !== apostador && bisca.seat !== apostador)) return false; // a do parceiro não conta
      return !tricks.some((o) => o.trickNumber > t.trickNumber && o.cards.some((p) => p.seat === bisca.seat && p.card[1] === trump));
    });
  }

  const LIST = [
    // --- Carreira ---
    { id: "v10", tier: 1, name: "Dez no papo", desc: "Ganha 10 partidas", goal: 10, total: (c) => c.wins },
    { id: "v50", tier: 2, name: "Meia centena", desc: "Ganha 50 partidas", goal: 50, total: (c) => c.wins },
    { id: "v100", tier: 3, name: "Centenário", desc: "Ganha 100 partidas", goal: 100, total: (c) => c.wins },
    { id: "s5", tier: 2, name: "Imparável", desc: "Ganha 5 partidas seguidas", goal: 5, total: (c) => c.best },
    { id: "s10", tier: 3, name: "Já nem tem graça", desc: "Ganha 10 partidas seguidas", goal: 10, total: (c) => c.best },
    { id: "j50", tier: 1, name: "Viciado em nuggets", desc: "Joga 50 partidas até ao fim", goal: 50, total: (c) => c.played },
    { id: "h10", tier: 2, name: "Rei da mesa", desc: "Ganha 10 partidas online com outras pessoas", goal: 10, total: (c) => c.humanWins },
    { id: "m1", tier: 2, name: "Passou o mestre", desc: "Ganha uma partida contra dois bots Mestre", goal: 1, total: (c) => c.masterWins },
    { id: "m15", tier: 3, name: "O novo mestre", desc: "Ganha 15 partidas contra dois bots Mestre", goal: 15, total: (c) => c.masterWins },

    // --- Segredos ---
    { id: "brawl", tier: 4, name: "Caça ao tesouro", desc: "Encontra o baralho secreto do Brawl", secret: true }, // dada por conta.js
    { id: "seisete", tier: 4, name: "Six seven", desc: "Corta um 6 e um 7 do mesmo naipe, jogados por esta ordem", secret: true, vaza: (v) => sixSeven(v.order, v.card, v.trump) },

    { id: "nugger", tier: 4, name: "Nugger", desc: "Encontra o verso secreto do nugget dourado", secret: true }, // dada por conta.js
    { id: "capote", tier: 4, name: "Capote", desc: "Ganha uma partida online com os dois rivais a zero", secret: true, partida: (p) => p.won && p.online && p.humans > 0 && p.rivals.every((x) => x === 0) },
    { id: "vergonha", tier: 4, name: "Que vergonha", desc: "Perde uma partida contra dois bots Conservador", secret: true, partida: (p) => !p.won && !p.online && p.bots.length === 2 && p.bots.every((b) => b.botType === "HA-C") },
    { id: "carecho", tier: 4, name: "Máquina zero", desc: "Ganha uma partida contra o David Carecho", secret: true, fast: true, partida: (p) => p.won && p.bots.some((b) => b.name.startsWith("David Carecho (")) },
    { id: "auraminus", tier: 4, name: "Aura -10000", desc: "A 1 ponto de ganhar, aposta e perde por culpa da Unlucky Card", secret: true, partida: (p) => !p.won && p.lastRound && p.lastRound.apostador === p.me && p.lastRound.tipo === "Unlucky" && !p.lastRound.ganhou && p.myScoreBeforeLast === p.meta - 1 },
    { id: "trubin", tier: 4, name: "Golo do Trubin", desc: "Ganha uma partida sem nunca ganhares um único leilão", secret: true, partida: (p) => p.won && p.rounds > 0 && p.bids === 0 },
    { id: "zaidu", tier: 4, name: "É o Zaidu!", desc: "Ganha uma vaza com uma carta de 0 pontos num naipe que não é trunfo", secret: true, vaza: (v) => v.won && v.cardValue === 0 && v.cardSuit !== v.trump },
    { id: "kachow", tier: 4, name: "Ka-Chow!", desc: "Ganha uma partida no Modo Rápido em apenas 1 ronda", secret: true, fast: true, partida: (p) => p.won && p.fast && p.rounds === 1 },
    { id: "cooked", tier: 4, name: "Cooked", desc: "Sendo tu o apostador, acaba a ronda com menos de 20 pontos ou 0 vazas", secret: true, ronda: (r) => r.mine && !r.made && (r.total < 20 || r.myTricks === 0) },
    { id: "npc", tier: 4, name: "NPC", desc: "Acaba uma partida com 0 pontos no marcador final", secret: true, partida: (p) => !p.won && p.rounds > 0 && p.myScore === 0 },
    { id: "pato", tier: 4, name: "Pato", desc: "Sendo forçado a jogar no mínimo porque ninguém apostou, ainda assim falhas", secret: true, ronda: (r) => r.mine && !r.made && r.forced },

    // --- Apostas ---
    { id: "cem", tier: 2, name: "Centena", desc: "Ganha uma ronda tua com 100 ou mais pontos nas vazas", ronda: (r) => r.won && r.total >= 100 },
    { id: "a85", tier: 2, name: "Sem medo", desc: "Cumpre uma aposta de 85 ou mais", ronda: (r) => r.won && r.bid >= 85 },
    { id: "a100", tier: 3, name: "Aposta de loucos", desc: "Cumpre uma aposta de 100 ou mais", ronda: (r) => r.won && r.bid >= 100 },
    { id: "sobe", tier: 1, name: "Ainda subo mais", desc: "Sobe a tua própria aposta e cumpre-a", ronda: (r) => r.won && r.raised },
    { id: "semtroca", tier: 2, name: "Assim está bem", desc: "Cumpre uma aposta de 55 ou mais sem trocar cartas", ronda: (r) => r.won && r.bid >= 55 && r.exchanged === 0 },
    { id: "limpeza", tier: 3, name: "Limpeza total", desc: "Ganha as 10 vazas de uma ronda tua", ronda: (r) => r.mine && r.myTricks === 10 },

    // --- A última carta ---
    { id: "bull", tier: 1, name: "Na mouche", desc: "Faz um Bullseye", ronda: (r) => r.won && r.type === "Bullseye" },
    { id: "bull75", tier: 3, name: "Olho de águia", desc: "Faz um Bullseye com uma aposta de 75 ou mais", ronda: (r) => r.won && r.type === "Bullseye" && r.bid >= 75 },
    { id: "bull10", tier: 3, name: "Atirador furtivo", desc: "Faz 10 Bullseyes em partidas acabadas", goal: 10, total: (c) => c.bullseyes },
    { id: "milagre", tier: 2, name: "Milagre", desc: "A Lucky Card salva-te quando te faltam 10 ou 11 pontos", ronda: (r) => r.won && r.type === "Lucky" && r.bid - r.total >= 10 },
    { id: "justa", tier: 2, name: "À justa", desc: "Depois da última carta, ficas exatamente com o que apostaste", ronda: (r) => r.won && r.type !== "Bullseye" && r.final === r.bid },
    { id: "festa", tier: 1, name: "Estraga-festas", desc: "A Unlucky Card trai o apostador quando estás a defender", ronda: (r) => !r.mine && !r.made && r.type === "Unlucky" },
    { id: "muralha", tier: 1, name: "Muralha", desc: "Defende e trava uma aposta de 75 ou mais", ronda: (r) => !r.mine && !r.made && r.bid >= 75 },

    // --- Vazas ---
    { id: "doiscoelhos", tier: 2, name: "Dois coelhos", desc: "Corta um Ás e uma bisca (7) na mesma vaza", vaza: (v) => v.cut && v.victims.some((c) => c[0] === "A") && v.victims.some((c) => c[0] === "7") },
    { id: "talhante", tier: 2, name: "Talhante", desc: "Corta 3 ases ou biscas na mesma ronda", ronda: (r) => r.strongCuts >= 3 },
    { id: "duque", tier: 1, name: "Duque de respeito", desc: "Ganha uma vaza de 15 ou mais pontos com o 2 de trunfo", vaza: (v) => v.won && v.card === "2" + v.trump && v.value >= 15 },
    { id: "ouro30", tier: 2, name: "Vaza de ouro", desc: "Ganha uma vaza de 30 ou mais pontos", vaza: (v) => v.won && v.value >= 30 },
    { id: "ultima", tier: 1, name: "O último a rir", desc: "Ganha a última vaza com 20 ou mais pontos", vaza: (v) => v.won && v.number === 10 && v.value >= 20 },

    { id: "biscaseca", tier: 2, name: "Bisca seca", desc: "Puxa o Ás de trunfo e apanha o 7 de trunfo a um adversário que não tinha mais nenhum", ronda: (r) => r.dryBisca },

    // --- Partida ---
    { id: "volta", tier: 2, name: "Reviravolta", desc: "Ganha depois de estares a perder por 5 ou mais pontos", partida: (p) => p.won && p.comeback },
    { id: "goleada", tier: 2, name: "Goleada", desc: "Ganha com os dois rivais a 5 pontos ou menos", partida: (p) => p.won && p.rivals.every((x) => x <= 5) },
    { id: "espinhas", tier: 2, name: "Sem espinhas", desc: "Ganha uma partida a cumprir todas as tuas apostas (pelo menos 3)", partida: (p) => p.won && p.bids >= 3 && p.made === p.bids },
    { id: "auraplus", tier: 3, name: "Aura +10000", desc: "Ganha a partida com um Bullseye na ronda decisiva", fast: true, partida: (p) => p.won && p.lastRound && p.lastRound.apostador === p.me && p.lastRound.tipo === "Bullseye" },
    { id: "cinema", tier: 3, name: "Absolute Cinema", desc: "Ganha uma partida em que ambos os rivais já estavam a 1 ponto da meta", partida: (p) => p.won && p.rivalsBeforeLast.length === 2 && p.rivalsBeforeLast.every((x) => x >= p.meta - 1) },
    { id: "cook", tier: 2, name: "Let Him Cook", desc: "Cumpre 3 apostas tuas seguidas na mesma partida", partida: (p) => p.maxBidStreak >= 3 },
    { id: "desistem", tier: 3, name: "99% desistem antes", desc: "No Monte Duplo, a Lucky Card salva-te quando te faltavam 12 ou mais pontos", ronda: (r) => r.won && r.type === "Lucky" && r.doubleMonte && r.bid - r.total >= 12 },
    { id: "semtrunfo", tier: 2, name: "Sem Trunfo, Sem Problema", desc: "Cumpre uma aposta no modificador Sem Trunfo do Modo Arcade", ronda: (r) => r.won && r.noTrump },
    { id: "lockedin", tier: 3, name: "Locked In", desc: "Vence uma Noite de Sueca a ganhar todas as partidas da série", fast: true, partida: (p) => p.won && p.seriesCleanSweep },
    { id: "grandmaster", tier: 3, name: "Grandmaster", desc: "Termina uma partida no Modo Treino com Performance ≥ 92/100 e 0 Blunders", partida: (p) => !!p.practiceReview && p.practiceReview.avgPerformance >= 92 && p.practiceReview.blunders === 0 },
    { id: "devslayer", tier: 3, name: "Caçador de DEVs", desc: "Ganha uma ronda a um dos criadores (DEV) numa partida online", ronda: (r) => r.beatDev },
  ];

  function readTrick(trick, me, trump) {
    const mine = trick.cards.find((p) => p.seat === me).card;
    const won = trick.winner === me;
    return {
      won, trump, order: trick.cards.map((p) => p.card), card: mine,
      cardValue: E.VALOR[mine[0]], cardSuit: mine[1],
      value: trick.value, number: trick.trickNumber,
      cut: won && !!trump && mine[1] === trump && trick.cards[0].card[1] !== trump,
      victims: trick.cards.filter((p) => p.seat !== me && mine[1] === trump && p.card[1] !== trump).map((p) => p.card),
    };
  }

  function readRound(state, tricks, profiles) {
    const me = state.viewerSeat;
    const res = state.resolution;
    const read = tricks.map((t) => readTrick(t, me, state.trump));
    const mine = res.apostador === me;
    const isOnline = !!state.mode && state.mode !== "LOCAL";
    const iScored = (mine && res.ganhou) || (!mine && !res.ganhou);
    const beatDev = isOnline && iScored && E.JOGADORES.some((s) => {
      if (s === me) return false;
      const isDevSeat = !!(profiles && profiles[s] && profiles[s].dev);
      if (!isDevSeat) return false;
      const devScored = (res.apostador === s && res.ganhou) || (res.apostador !== s && !res.ganhou);
      return !devScored;
    });
    return {
      mine, made: res.ganhou, won: mine && res.ganhou,
      bid: res.aposta, total: res.total, final: res.final, type: res.tipo,
      raised: !!state.raisedFrom, exchanged: res.exchangeCount,
      forced: !!state.forcedAuction,
      doubleMonte: !!res.topo2,
      noTrump: !!(state.arcadeMod && state.arcadeMod.id === "NO_TRUMP"),
      beatDev,
      myTricks: state.tricksWon[me],
      dryBisca: state.trump ? dryBisca(tricks, me, state.trump, res.apostador) : false,
      strongCuts: read.reduce((n, v) => n + (v.cut ? v.victims.filter(strong).length : 0), 0),
    };
  }

  function readMatch(state, extra) {
    const me = state.viewerSeat;
    const others = E.JOGADORES.filter((s) => s !== me);
    const history = state.roundHistory || [];
    const mine = history.filter((r) => r.apostador === me);
    const seats = others.map((s) => (state.seats || {})[s]).filter(Boolean);
    const meta = state.meta || (state.fast ? 5 : E.META);
    const lastRound = history.length ? history[history.length - 1] : null;
    const scoresBeforeLast =
      (state.resolution && state.resolution.scoresBefore) ||
      (history.length >= 2 ? history[history.length - 2].depois : null) ||
      { A: 0, B: 0, C: 0 };
    let maxBidStreak = 0;
    let curBidStreak = 0;
    for (const r of history) {
      if (r.apostador === me && r.ganhou) {
        curBidStreak += 1;
        if (curBidStreak > maxBidStreak) maxBidStreak = curBidStreak;
      } else if (r.apostador === me) {
        curBidStreak = 0;
      }
    }
    const ser = state.series;
    const seriesCleanSweep = !!(ser && ser.total > 1 && ser.finishedMatches >= ser.total && ser.wins && ser.wins[me] === ser.total);
    return {
      me,
      meta,
      fast: !!state.fast,
      won: state.winners.includes(me),
      myScore: state.scores ? (state.scores[me] || 0) : 0,
      rounds: history.length || state.roundNumber || 0,
      lastRound,
      myScoreBeforeLast: scoresBeforeLast[me] || 0,
      rivalsBeforeLast: lastRound ? others.map((s) => scoresBeforeLast[s] || 0) : [],
      online: !!state.mode && state.mode !== "LOCAL",
      bots: seats.filter((s) => s.isBot),
      humans: seats.filter((s) => !s.isBot).length,
      rivals: others.map((s) => state.scores[s]),
      bids: mine.length,
      made: mine.filter((r) => r.ganhou).length,
      maxBidStreak,
      seriesCleanSweep,
      practiceReview: (extra && extra.practiceReview) || state.practiceReview || null,
      comeback: history.some((r) => others.some((s) => r.depois[s] - r.depois[me] >= 5)),
    };
  }

  function readCareer(all) {
    const matches = all.filter((m) => !m.fast);
    const c = { played: matches.length, wins: 0, best: 0, humanWins: 0, masterWins: 0, bullseyes: 0 };
    let run = 0;
    for (const m of matches) {
      c.bullseyes += m.bullseyes || 0;
      run = m.won ? run + 1 : 0;
      c.best = Math.max(c.best, run);
      if (!m.won) continue;
      c.wins += 1;
      if (m.online && m.rivals.some((r) => !BOT_NAME.test(r.name))) c.humanWins += 1;
      if (!m.online && m.rivals.every((r) => r.name.endsWith("(Mestre)"))) c.masterWins += 1;
    }
    return c;
  }

  // Títulos equipáveis (estilo Brawl Stars Mastery) desbloqueados por conquistas ou estatuto DEV
  const TITLES = [
    { id: "criador",     label: "Criador",            devOnly: true },
    { id: "devslayer",   label: "Caçador de DEVs",    ach: "devslayer" },
    { id: "sniper",      label: "Sniper de Bullseyes", ach: "bull" },
    { id: "olhoaguia",   label: "Olho de Águia",      ach: "bull75" },
    { id: "zaidu",       label: "É o Zaidu!",         ach: "zaidu" },
    { id: "imparavel",   label: "O Imparável",        ach: "s5" },
    { id: "reimesa",     label: "Rei da Mesa",        ach: "h10" },
    { id: "mestre",      label: "Passou o Mestre",    ach: "m1" },
    { id: "grandmaster", label: "Grandmaster",        ach: "grandmaster" },
    { id: "auraplus",    label: "Aura +10000",        ach: "auraplus" },
    { id: "cinema",      label: "Absolute Cinema",    ach: "cinema" },
    { id: "trubin",      label: "Golo do Trubin",     ach: "trubin" },
    { id: "kachow",      label: "Ka-Chow!",           ach: "kachow" },
    { id: "cooked",      label: "Cooked",             ach: "cooked" },
    { id: "pato",        label: "Pato Oficial",       ach: "pato" },
    { id: "muralha",     label: "A Muralha",          ach: "muralha" },
    { id: "loucos",      label: "Aposta de Loucos",   ach: "a100" },
    { id: "lockedin",    label: "Locked In",          ach: "lockedin" },
    { id: "viciado",     label: "Viciado em Nuggets", ach: "j50" },
    { id: "milagre",     label: "Milagreiro",         ach: "milagre" },
    { id: "semtrunfo",   label: "Sem Trunfo",         ach: "semtrunfo" },
    { id: "capote",      label: "Rei do Capote",        ach: "capote" },
    { id: "nugger",      label: "Nugget Dourado",       ach: "nugger" },
    { id: "recruta",     label: "Recruta Nugger",       pass: true },
    { id: "maoquente",   label: "Mão Quente",           pass: true },
    { id: "tubarao",     label: "Tubarão da Mesa",      pass: true },
    { id: "milionario",  label: "Milionário de Pontos", pass: true },
    { id: "lendapasse",  label: "Lenda do Nugger Pass", pass: true },
    { id: "boss_slayer", label: "Matador de Bosses",    towerFloor: 5 },
  ];

  function unlockedTitles(unlockedMap, isDev, acc) {
    const got = unlockedMap || {};
    const P = global.SuecaPasse;
    const Tw = global.SuecaTorre;
    return TITLES.filter((t) => {
      if (t.devOnly) return !!isDev;
      if (t.pass) return !!(P && P.isUnlocked && P.isUnlocked("title", t.label, acc));
      if (t.towerFloor) return !!(Tw && Tw.clearedFloors && Tw.clearedFloors(acc).includes(t.towerFloor));
      return !!got[t.ach];
    });
  }

  function cleanTitle(raw, isDev) {
    const s = String(raw || "").trim();
    if (!s) return "";
    const hit = TITLES.find((t) => t.label === s || t.id === s);
    if (!hit) return "";
    if (hit.devOnly && !isDev) return "";
    return hit.label;
  }

  const pick = (kind, data) => LIST.filter((a) => a[kind] && a[kind](data)).map((a) => a.id);

  global.SuecaConquistas = {
    LIST,
    TITLES,
    unlockedTitles,
    cleanTitle,
    fromTrick: (state) => pick("vaza", readTrick(state.lastTrick, state.viewerSeat, state.trump)),
    fromRound: (state, tricks, profiles) => pick("ronda", readRound(state, tricks, profiles)),
    fromMatch: (state, extra) => {
      const ids = pick("partida", readMatch(state, extra));
      return state.fast ? ids.filter((id) => LIST.find((a) => a.id === id).fast) : ids;
    },
    fromCareer: (matches) => {
      const c = readCareer(matches);
      return LIST.filter((a) => a.total && a.total(c) >= a.goal).map((a) => a.id);
    },
    progress: (matches) => {
      const c = readCareer(matches);
      return (a) => (a.total ? Math.min(a.goal, a.total(c)) : null);
    },
  };
})(window);
