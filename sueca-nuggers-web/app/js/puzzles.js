/* Sueca Nuggers — Puzzle Diário (estilo Wordle/Chess.com) + Treino Relâmpago de Leilão (10 mãos) */
(function (global) {
  "use strict";

  const E = global.SuecaEngine;
  const B = global.SuecaBots;
  const R = global.SuecaReview;
  const I = global.SuecaI18n;
  const T = I ? I.T : (s) => s;

  const DAILY_KEY = "sueca_nuggers_daily_v1";
  const TRAINER_KEY = "sueca_nuggers_trainer_best_v1";

  function todayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function hashString(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function dealHandSeeded(rng) {
    const deck = E.BARALHO.slice();
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = deck[i];
      deck[i] = deck[j];
      deck[j] = tmp;
    }
    return deck.slice(0, 10);
  }

  // Cenários táticos variados (início, meio, dilema 4-8-9, armadilha 8-8-9, recuperação 3-8-8)
  const SCENARIOS = [
    { label: "Abertura equilibrada",      pts: [0, 0, 0], atual: null, lider: null, passos: 0, pos: 0, hist: [] },
    { label: "Dois rivais passaram!",     pts: [2, 3, 2], atual: null, lider: null, passos: 2, pos: 2, hist: [["B", null], ["C", null]] },
    { label: "Rival abriu a 45",          pts: [4, 5, 4], atual: 45,   lider: "B",  passos: 0, pos: 1, hist: [["B", 45]] },
    { label: "Rival puxou para 55",       pts: [5, 6, 4], atual: 55,   lider: "B",  passos: 1, pos: 2, hist: [["B", 55], ["C", null]] },
    { label: "Dilema no fim (4–8–9)",     pts: [8, 4, 9], atual: 55,   lider: "B",  passos: 0, pos: 1, hist: [["B", 55]] },
    { label: "Final tenso (8–8–9)",       pts: [8, 8, 9], atual: 48,   lider: "B",  passos: 0, pos: 1, hist: [["B", 48]] },
    { label: "Recuperação difícil (3–8–8)", pts: [3, 8, 8], atual: null, lider: null, passos: 1, pos: 1, hist: [["C", null]] },
    { label: "Disputa acesa nos 7–7–8",   pts: [7, 8, 7], atual: 52,   lider: "C",  passos: 0, pos: 2, hist: [["B", null], ["C", 52]] },
    { label: "Rival abriu a 48",          pts: [1, 2, 1], atual: 48,   lider: "C",  passos: 0, pos: 1, hist: [["C", 48]] },
    { label: "Meio de partida (6–5–7)",   pts: [6, 5, 7], atual: null, lider: null, passos: 0, pos: 0, hist: [] },
  ];

  function generatePuzzle(seedInt, scenarioIdx) {
    const rng = mulberry32(seedInt);
    let fallback = null;

    for (let attempt = 0; attempt < 90; attempt++) {
      const sc = SCENARIOS[
        scenarioIdx !== undefined ? scenarioIdx % SCENARIOS.length : Math.floor(rng() * SCENARIOS.length)
      ];
      const hand = dealHandSeeded(rng);
      const vista = {
        eu: "A",
        mao: hand,
        pontos: sc.pts.slice(),
        atual: sc.atual,
        lider: sc.lider,
        passagens: sc.passos,
        posicao: sc.pos,
        historico: sc.hist.slice(),
      };
      const base = B.analisarLeilao(vista, "maior", null);
      const minBid = sc.atual === null ? 45 : sc.atual + 1;

      // Recolher opções plausíveis (Passar + Mínimo + degraus relevantes)
      const optBids = new Set([minBid]);
      for (const lim of E.LIMIARES) {
        if (lim >= minBid && lim <= Math.min(95, minBid + 35)) optBids.add(lim);
      }
      if (base.bestAction !== null) optBids.add(base.bestAction);

      const options = [{ bid: null, eq: base.passEq }];
      let bidList = Array.from(optBids).sort((a, c) => a - c);
      if (bidList.length > 4) {
        let trimmed = bidList.slice(0, 4);
        if (base.bestAction !== null && !trimmed.includes(base.bestAction)) {
          trimmed[trimmed.length - 1] = base.bestAction;
          trimmed.sort((a, c) => a - c);
        }
        bidList = trimmed;
      }
      for (const b of bidList) {
        const ev = B.analisarLeilao(vista, "maior", b);
        options.push({ bid: b, eq: ev.chosenEq, prob: ev.chosenInfo ? ev.chosenInfo.probCumprir : 0 });
      }

      // Verificar se existe uma diferença clara entre a 1.ª e a 2.ª melhor jogada
      const sorted = options.slice().sort((a, c) => c.eq - a.eq);
      const gapPP = (sorted[0].eq - sorted[1].eq) * 100;
      const puzzle = {
        scenario: sc,
        vista,
        hand: E.sortHand(hand, base.bestSuit),
        bestSuit: base.bestSuit,
        base,
        options,
        bestBid: base.bestAction,
        gapPP,
      };
      if (!fallback || gapPP > fallback.gapPP) fallback = puzzle;
      if (gapPP >= 2.6 && base.nota >= 36 && base.nota <= 82) {
        return puzzle;
      }
    }
    return fallback;
  }

  function loadDailyState() {
    try {
      const d = JSON.parse(localStorage.getItem(DAILY_KEY) || "null");
      if (d && typeof d === "object") return d;
    } catch (_) {}
    return { lastDate: "", streak: 0, bestStreak: 0, lastAnswer: null };
  }

  function saveDailyState(st) {
    try { localStorage.setItem(DAILY_KEY, JSON.stringify(st)); } catch (_) {}
  }

  function recordDailyResult(dateKey, isTop) {
    const st = loadDailyState();
    if (st.lastDate === dateKey) return st;
    // Verificar se ontem foi resolvido para continuar a série
    const d = new Date(dateKey + "T12:00:00");
    d.setDate(d.getDate() - 1);
    const yKey = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    st.streak = st.lastDate === yKey && isTop ? (st.streak || 0) + 1 : isTop ? 1 : 0;
    st.bestStreak = Math.max(st.bestStreak || 0, st.streak);
    st.lastDate = dateKey;
    st.lastSolvedGood = !!isTop;
    saveDailyState(st);
    return st;
  }

  function loadTrainerBest() {
    try { return Number(localStorage.getItem(TRAINER_KEY)) || 0; } catch (_) { return 0; }
  }

  function saveTrainerBest(score) {
    const best = Math.max(loadTrainerBest(), score);
    try { localStorage.setItem(TRAINER_KEY, String(best)); } catch (_) {}
    return best;
  }

  function gradeFromLoss(lossPP, isBrilliant) {
    if (isBrilliant && lossPP < 0.6) return R.GRADES.brilliant;
    if (lossPP < 0.5) return R.GRADES.best;
    if (lossPP < 2.0) return R.GRADES.good;
    if (lossPP < 4.0) return R.GRADES.inaccuracy;
    if (lossPP < 7.5) return R.GRADES.mistake;
    return R.GRADES.blunder;
  }

  function accuracyFromLoss(lossPP) {
    return Math.max(0, Math.min(100, Math.round(100 * Math.exp(-0.085 * Math.pow(lossPP, 1.15)))));
  }

  function explainPuzzleChoice(res, chosenBid, bestBid, lossPP) {
    const fmtP = (x) => Math.round(x * 100) + "%";
    const drop = Math.max(1, Math.round(lossPP)) + "%";
    const pCh = res.chosenInfo ? fmtP(res.chosenInfo.probCumprir) : "";
    const pBest = res.bestProb !== null ? fmtP(res.bestProb) : "";

    if (chosenBid === bestBid) {
      if (chosenBid !== null && res.isDefensiveDilemma) {
        return T("Brilhante! Deixar o rival jogar entregava a partida ao outro adversário — licitar ") + chosenBid +
          T(" dá-te ") + fmtP(res.chosenEq) + T(" de hipótese de ganhar (passar ficava em ") + fmtP(res.passEq) + ").";
      }
      if (chosenBid === null) {
        return T("Acertaste! Passar era a melhor jogada aqui (") + fmtP(res.passEq) + T(" de hipótese de ganhar a partida).");
      }
      return T("Acertaste em cheio! Com ") + pCh + T(" de cumprir ") + chosenBid + T(", ficas com ") + fmtP(res.chosenEq) +
        T(" de hipótese de ganhar (passar dava ") + fmtP(res.passEq) + ").";
    }
    if (chosenBid !== null && res.chosenInfo && res.chosenInfo.antiMadTriggered) {
      return T("Armadilha no marcador! Subir para ") + chosenBid + T(" força o rival a escalar até 115. ") +
        (bestBid === null ? T("Passar") : T("Licitar ") + bestBid) + T(" preservava +") + drop + T(" de hipótese de ganhar.");
    }
    if (bestBid === null) {
      return T("Arriscaste de mais: tinhas só ") + pCh + T(" de cumprir ") + chosenBid +
        T(". Passar mantinha ") + fmtP(res.passEq) + T(" de ganhar a partida (vs. ") + fmtP(res.chosenEq) + ").";
    }
    if (chosenBid === null) {
      return T("Foste conservador de mais: tinhas ") + pBest + T(" de cumprir ") + bestBid +
        T(" — licitar dava ") + fmtP(res.bestEq) + T(" de ganhar a partida (passar baixou para ") + fmtP(res.passEq) + ").";
    }
    return T("Melhor era licitar ") + bestBid + T(" (") + pBest + T(" de cumprir, ") + fmtP(res.bestEq) +
      T(" de ganhar a partida vs. ") + fmtP(res.chosenEq) + T(" com ") + chosenBid + ").";
  }

  // --- UI do Modal de Puzzles & Treino Relâmpago ---

  function initPuzzlesModal() {
    const modal = document.getElementById("modal-puzzles");
    const openBtn = document.getElementById("btn-home-puzzles");
    const closeBtn = document.getElementById("btn-close-puzzles");
    const body = document.getElementById("puzzles-body");
    const tabs = document.getElementById("puzzles-tabs");
    if (!modal || !openBtn || !body) return;

    let activeTab = "daily"; // "daily" | "trainer"
    let dailyPuzzle = null;
    let dailySolved = null;
    let extraSeed = 0;

    let trainer = null;

    function startTrainer() {
      const baseSeed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
      const items = [];
      for (let i = 0; i < 10; i++) {
        items.push(generatePuzzle((baseSeed + i * 7919) >>> 0, i));
      }
      trainer = {
        items,
        index: 0,
        answered: null,
        results: [],
      };
    }

    function renderScenarioHtml(p, onAnswer, answeredInfo, nextBtnLabel, onNext) {
      const UI = global.SuecaUI;
      const sc = p.scenario;
      const cardsHtml = p.hand.map((c) => UI.buildCardHtml(c, { isTrump: false })).join("");

      let auctionDesc = T("Ninguém apostou ainda — és tu a falar!");
      if (sc.atual !== null) {
        const who = sc.lider === "B" ? T("Adversário à direita") : T("Adversário à esquerda");
        auctionDesc = who + T(" licitou ") + "<strong>" + sc.atual + "</strong> (" + E.premio(sc.atual) + " pt" + (E.premio(sc.atual) > 1 ? "s" : "") + ").";
      } else if (sc.passos === 2) {
        auctionDesc = T("Os dois adversários passaram — podes abrir a 45 ou passar.");
      }

      const optsHtml = p.options.map((o) => {
        const val = o.bid === null ? "PASS" : String(o.bid);
        const lbl = o.bid === null ? T("Passar") : T("Licitar ") + o.bid + " (" + E.premio(o.bid) + " pt" + (E.premio(o.bid) > 1 ? "s" : "") + ")";
        let extraCls = "";
        if (answeredInfo) {
          if (o.bid === p.bestBid) extraCls = " pz-opt-best";
          else if (o.bid === answeredInfo.chosenBid) extraCls = " pz-opt-wrong";
        }
        return '<button type="button" class="btn-secondary pz-opt-btn' + extraCls + '" data-bid="' + val + '"' + (answeredInfo ? " disabled" : "") + ">" + lbl + "</button>";
      }).join("");

      let feedbackHtml = "";
      if (answeredInfo) {
        const g = answeredInfo.grade;
        feedbackHtml =
          '<div class="pz-feedback ' + g.cls + '">' +
            '<div class="pz-fb-head">' +
              '<span class="rv-grade-pill ' + g.cls + '">' + g.icon + " " + g.label + "</span>" +
              '<span class="rv-loss">' + (answeredInfo.lossPP >= 0.5 ? "−" + Math.max(1, Math.round(answeredInfo.lossPP)) + "% " + T("ganhar") : T("Melhor jogada")) + "</span>" +
            "</div>" +
            '<p class="rv-move-why">' + UI.escapeHtml(answeredInfo.explanation) + "</p>" +
            (nextBtnLabel ? '<button type="button" class="btn-primary btn-lg" id="pz-next-btn">' + nextBtnLabel + "</button>" : "") +
          "</div>";
      }

      body.innerHTML =
        '<div class="pz-context">' +
          '<div class="pz-ctx-top">' +
            '<span class="rv-phase">' + T(sc.label) + "</span>" +
            '<span class="pz-scores">' + T("Marcador:") + " <b>" + T("Tu") + " " + sc.pts[0] + "</b> · Dir " + sc.pts[1] + " · Esq " + sc.pts[2] + "</span>" +
          "</div>" +
          '<p class="pz-auction-desc">' + auctionDesc + "</p>" +
        "</div>" +
        '<div class="pz-hand-grid">' + cardsHtml + "</div>" +
        '<div class="pz-options">' + optsHtml + "</div>" +
        feedbackHtml;

      if (!answeredInfo) {
        body.querySelectorAll(".pz-opt-btn").forEach((btn) => {
          btn.addEventListener("click", () => {
            const chosen = btn.dataset.bid === "PASS" ? null : Number(btn.dataset.bid);
            const res = B.analisarLeilao(p.vista, "maior", chosen);
            const lossPP = res.equityLoss * 100;
            const isBrilliant = chosen === res.bestAction && res.isDefensiveDilemma && chosen !== null;
            const grade = gradeFromLoss(lossPP, isBrilliant);
            const acc = accuracyFromLoss(lossPP);
            const explanation = explainPuzzleChoice(res, chosen, res.bestAction, lossPP);
            onAnswer({ chosenBid: chosen, res, lossPP, grade, acc, explanation });
          });
        });
      } else if (onNext) {
        const nb = document.getElementById("pz-next-btn");
        if (nb) nb.addEventListener("click", onNext);
      }
    }

    function render() {
      tabs.querySelectorAll(".pz-tab").forEach((b) => {
        b.classList.toggle("active", b.dataset.pztab === activeTab);
      });

      if (activeTab === "daily") {
        const dateKey = todayStr();
        const st = loadDailyState();
        if (!dailyPuzzle) {
          const seed = extraSeed ? extraSeed : hashString("sueca-daily-" + dateKey);
          dailyPuzzle = generatePuzzle(seed);
        }
        const headerHtml =
          '<div class="pz-daily-bar">' +
            "<span>" + (extraSeed ? T("Puzzle Aleatório") : T("Puzzle de Hoje · ") + dateKey) + "</span>" +
            '<span class="pz-streak">🔥 ' + T("Série:") + " <strong>" + (st.streak || 0) + "</strong></span>" +
          "</div>";

        renderScenarioHtml(
          dailyPuzzle,
          (ans) => {
            dailySolved = ans;
            if (!extraSeed) recordDailyResult(dateKey, ans.lossPP < 2.0);
            render();
          },
          dailySolved,
          T("Novo Puzzle Aleatório →"),
          () => {
            extraSeed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
            dailyPuzzle = null;
            dailySolved = null;
            render();
          }
        );
        body.insertAdjacentHTML("afterbegin", headerHtml);
      } else {
        if (!trainer) startTrainer();

        // Fim da série de 10 mãos
        if (trainer.index >= trainer.items.length) {
          const avg = Math.round(trainer.results.reduce((a, x) => a + x.acc, 0) / trainer.results.length);
          const best = saveTrainerBest(avg);
          const counts = { brilliant: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
          for (const x of trainer.results) counts[x.grade.id] += 1;
          const order = ["brilliant", "best", "good", "inaccuracy", "mistake", "blunder"];
          body.innerHTML =
            '<div class="rv-hero">' +
              '<div class="rv-kpi-grid">' +
                '<div class="rv-kpi main ' + (avg >= 85 ? "perf-great" : avg >= 70 ? "perf-good" : "perf-mid") + '">' +
                  "<span>" + T("Pontuação") + "</span><strong>" + avg + "<small>/100</small></strong><em>10 " + T("mãos") + "</em>" +
                "</div>" +
                '<div class="rv-kpi"><span>' + T("Recorde") + "</span><strong>" + best + "<small>/100</small></strong><em>" + T("Pessoal") + "</em></div>" +
                '<div class="rv-kpi"><span>Best/Good</span><strong>' + (counts.brilliant + counts.best + counts.good) + "/10</strong><em>" + T("Acertos") + "</em></div>" +
              "</div>" +
              '<div class="rv-grade-bar">' +
                order.map((gid) => {
                  const g = R.GRADES[gid];
                  return '<div class="rv-grade-stat ' + g.cls + (counts[gid] === 0 ? " zero" : "") + '"><span>' + g.icon + " " + g.label + "</span><strong>" + counts[gid] + "</strong></div>";
                }).join("") +
              "</div>" +
              '<button type="button" class="btn-primary btn-lg" id="pz-trainer-restart">' + T("Nova Série (10 mãos)") + "</button>" +
            "</div>";
          document.getElementById("pz-trainer-restart").addEventListener("click", () => {
            startTrainer();
            render();
          });
          return;
        }

        const cur = trainer.items[trainer.index];
        const runningAvg = trainer.results.length
          ? Math.round(trainer.results.reduce((a, x) => a + x.acc, 0) / trainer.results.length)
          : null;
        const barHtml =
          '<div class="pz-daily-bar">' +
            "<span>" + T("Treino Relâmpago · Mão ") + (trainer.index + 1) + "/10</span>" +
            '<span class="pz-streak">' + (runningAvg !== null ? T("Média:") + " <strong>" + runningAvg + "/100</strong>" : T("Recorde:") + " <strong>" + loadTrainerBest() + "/100</strong>") + "</span>" +
          "</div>";

        renderScenarioHtml(
          cur,
          (ans) => {
            trainer.answered = ans;
            trainer.results.push(ans);
            render();
          },
          trainer.answered,
          trainer.index === 9 ? T("Ver Resultado Final →") : T("Próxima Mão →"),
          () => {
            trainer.index += 1;
            trainer.answered = null;
            render();
          }
        );
        body.insertAdjacentHTML("afterbegin", barHtml);
      }
    }

    openBtn.addEventListener("click", () => {
      dailyPuzzle = null;
      dailySolved = null;
      extraSeed = 0;
      render();
      modal.classList.remove("hidden");
    });

    if (closeBtn) closeBtn.addEventListener("click", () => modal.classList.add("hidden"));
    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.classList.add("hidden");
    });

    tabs.querySelectorAll(".pz-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTab = btn.dataset.pztab;
        render();
      });
    });
  }

  document.addEventListener("DOMContentLoaded", initPuzzlesModal);

  global.SuecaPuzzles = {
    generatePuzzle,
    todayStr,
  };
})(window);
