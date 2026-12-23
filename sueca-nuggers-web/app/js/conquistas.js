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
  ];

  function readTrick(trick, me, trump) {
    const mine = trick.cards.find((p) => p.seat === me).card;
    const won = trick.winner === me;
    return {
      won, trump, order: trick.cards.map((p) => p.card), card: mine, value: trick.value, number: trick.trickNumber,
      cut: won && mine[1] === trump && trick.cards[0].card[1] !== trump,
      victims: trick.cards.filter((p) => p.seat !== me && p.card[1] !== trump).map((p) => p.card),
    };
  }

  function readRound(state, tricks) {
    const me = state.viewerSeat;
    const res = state.resolution;
    const read = tricks.map((t) => readTrick(t, me, state.trump));
    const mine = res.apostador === me;
    return {
      mine, made: res.ganhou, won: mine && res.ganhou,
      bid: res.aposta, total: res.total, final: res.final, type: res.tipo,
      raised: !!state.raisedFrom, exchanged: res.exchangeCount,
      myTricks: state.tricksWon[me],
      dryBisca: dryBisca(tricks, me, state.trump, res.apostador),
      strongCuts: read.reduce((n, v) => n + (v.cut ? v.victims.filter(strong).length : 0), 0),
    };
  }

  function readMatch(state) {
    const me = state.viewerSeat;
    const others = E.JOGADORES.filter((s) => s !== me);
    const history = state.roundHistory || [];
    const mine = history.filter((r) => r.apostador === me);
    const seats = others.map((s) => (state.seats || {})[s]).filter(Boolean);
    return {
      won: state.winners.includes(me),
      online: !!state.mode && state.mode !== "LOCAL",
      bots: seats.filter((s) => s.isBot),
      humans: seats.filter((s) => !s.isBot).length,
      rivals: others.map((s) => state.scores[s]),
      bids: mine.length,
      made: mine.filter((r) => r.ganhou).length,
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

  const pick = (kind, data) => LIST.filter((a) => a[kind] && a[kind](data)).map((a) => a.id);

  global.SuecaConquistas = {
    LIST,
    fromTrick: (state) => pick("vaza", readTrick(state.lastTrick, state.viewerSeat, state.trump)),
    fromRound: (state, tricks) => pick("ronda", readRound(state, tricks)),
    fromMatch: (state) => {
      const ids = pick("partida", readMatch(state));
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
