/* Sueca Nuggers — Revisão de Ronda (estilo Chess.com) e Performance Ajustada à Mão
 * Disponível exclusivamente no Modo Treino (nunca em salas online).
 * Usa os modelos oficiais HA-P2-DAG (24 coeficientes + 220 marcadores + anti-MAD) e HA 1.0.
 */
(function (global) {
  "use strict";

  const E = global.SuecaEngine;
  const B = global.SuecaBots;
  const I = global.SuecaI18n;
  const T = I ? I.T : (s) => s;

  const GRADES = {
    brilliant: { id: "brilliant", icon: "💎", label: "Brilliant",  cls: "g-brilliant" },
    best:      { id: "best",      icon: "✅", label: "Best",       cls: "g-best" },
    good:      { id: "good",      icon: "👍", label: "Good",       cls: "g-good" },
    inaccuracy:{ id: "inaccuracy",icon: "⁉️", label: "Inaccuracy", cls: "g-inaccuracy" },
    mistake:   { id: "mistake",   icon: "⚠️", label: "Mistake",    cls: "g-mistake" },
    blunder:   { id: "blunder",   icon: "❌", label: "Blunder",    cls: "g-blunder" },
  };

  function gradeFromEquityLoss(lossPP, isBrilliant) {
    if (isBrilliant && lossPP < 0.6) return GRADES.brilliant;
    if (lossPP < 0.5) return GRADES.best;
    if (lossPP < 2.0) return GRADES.good;
    if (lossPP < 4.0) return GRADES.inaccuracy;
    if (lossPP < 7.5) return GRADES.mistake;
    return GRADES.blunder;
  }

  function accuracyFromEquityLoss(lossPP) {
    // 0 pp -> 100%, 2 pp -> ~87%, 5 pp -> ~65%, 10 pp -> ~32%, 16+ pp -> 0%
    return Math.max(0, Math.min(100, Math.round(100 * Math.exp(-0.085 * Math.pow(lossPP, 1.15)))));
  }

  function gradeFromScoreGap(gap, scale, isBrilliant) {
    const norm = gap / scale;
    if (isBrilliant && norm < 0.08) return GRADES.brilliant;
    if (norm < 0.08) return GRADES.best;
    if (norm < 0.25) return GRADES.good;
    if (norm < 0.50) return GRADES.inaccuracy;
    if (norm < 0.85) return GRADES.mistake;
    return GRADES.blunder;
  }

  function accuracyFromScoreGap(gap, scale) {
    const norm = Math.max(0, gap / scale);
    return Math.max(0, Math.min(100, Math.round(100 * Math.exp(-1.15 * norm))));
  }

  function fmtPct(p) {
    return Math.round(p * 100) + "%";
  }

  function fmtWinDrop(pp) {
    const rounded = Math.round(pp);
    return (rounded >= 1 ? rounded : pp.toFixed(1).replace(".", ",")) + "%";
  }

  function fmtSuit(suitCode) {
    if (!suitCode) return "🚫 " + T("Sem Trunfo");
    const s = E.SUIT_INFO[suitCode];
    return s ? s.symbol + " " + T(s.name) : suitCode;
  }

  function fmtCards(list) {
    if (!list || list.length === 0) return T("Nenhuma (Ir de mão)");
    return list.map(E.formatCardText).join(" ");
  }

  function classifyHand(hand) {
    const notas = B.planos(hand);
    const bestSuit = B.escolherTrunfo(hand);
    const note = notas[bestSuit];
    const trumps = hand.filter((c) => c[1] === bestSuit);
    const hasAceTr = trumps.some((c) => c[0] === "A");
    const has7Tr = trumps.some((c) => c[0] === "7");
    const sideAces = E.NAIPES.filter((n) => n !== bestSuit && hand.includes("A" + n)).length;
    const ptsMao = hand.reduce((acc, c) => acc + E.VALOR[c[0]], 0);

    // Estimar média esperada de pontos nas vazas usando o modelo HA-P2 (abertura neutra)
    const analiseBase = B.analisarLeilao(
      { eu: "A", mao: hand, pontos: [0, 0, 0], atual: null, lider: null, passagens: 0, posicao: 0, historico: [] },
      "maior",
      null
    );

    let tier, tierCls;
    if (note >= 68) { tier = "Mão Forte"; tierCls = "hand-strong"; }
    else if (note >= 56) { tier = "Mão Boa"; tierCls = "hand-good"; }
    else if (note >= 45) { tier = "Mão Média"; tierCls = "hand-mid"; }
    else { tier = "Mão Fraca"; tierCls = "hand-weak"; }

    const tags = [];
    tags.push(trumps.length + " " + T("trunfos em") + " " + fmtSuit(bestSuit));
    if (hasAceTr && has7Tr) tags.push(T("Ás + 7 de trunfo"));
    else if (hasAceTr) tags.push(T("Ás de trunfo"));
    else if (has7Tr) tags.push(T("7 de trunfo"));
    if (sideAces > 0) tags.push(sideAces + " " + (sideAces === 1 ? T("ás lateral") : T("ases laterais")));

    return {
      hand: E.sortHand(hand, bestSuit),
      note: Math.round(note),
      bestSuit,
      expectedPts: Math.round(analiseBase.mu),
      sigma: Math.round(analiseBase.sigma),
      ptsMao,
      tier,
      tierCls,
      tags,
    };
  }

  function explainAuction(res, chosenBid, bestBid, lossPP) {
    const pStr = res.chosenInfo ? fmtPct(res.chosenInfo.probCumprir) : "";
    const bestPStr = res.bestProb !== null ? fmtPct(res.bestProb) : "";

    if (chosenBid === bestBid) {
      if (chosenBid !== null && res.isDefensiveDilemma) {
        return T("Grande jogada! Se deixasses o rival jogar e ele falhasse, o outro adversário ganhava logo a partida — licitar ") + chosenBid +
          T(" dá-te ") + fmtPct(res.chosenEq) + T(" de hipótese de ganhar a partida (passar deixava-te em ") + fmtPct(res.passEq) + ").";
      }
      if (chosenBid === null && res.chosenInfo === null && Object.keys(res.antiMadMap || {}).length > 0) {
        return T("Bem visto: passar (") + fmtPct(res.passEq) + T(" de hipótese de ganhar) evitou empurrar o rival para uma guerra de apostas até aos 115.");
      }
      if (chosenBid === null) {
        return T("Boa disciplina: passar era a melhor opção aqui (mantém ") + fmtPct(res.passEq) + T(" de hipótese de ganhar a partida).");
      }
      return T("Aposta ideal! Com ") + pStr + T(" de hipótese de cumprir ") + chosenBid +
        T(", ficas com ") + fmtPct(res.chosenEq) + T(" de hipótese de ganhar a partida (passar deixava-te em ") + fmtPct(res.passEq) + ").";
    }

    // Errou — explicar em linguagem simples e direta
    if (chosenBid !== null && res.chosenInfo && res.chosenInfo.antiMadTriggered) {
      return T("Armadilha no marcador! Subir para ") + chosenBid +
        T(" deixa um adversário sem saída e obriga-o a puxar o leilão até aos 115. ") +
        (bestBid === null ? T("Passar") : T("Ficar em ") + bestBid) +
        T(" dava-te mais ") + fmtWinDrop(lossPP) + T(" de hipótese de ganhar a partida.");
    }

    if (chosenBid === null && bestBid !== null) {
      if (res.isDefensiveDilemma) {
        return T("Cuidado com o marcador! Se passares e o adversário falhar, o outro jogador fecha a partida. Licitar ") + bestBid +
          T(" (") + bestPStr + T(" de cumprir) dava-te mais ") + fmtWinDrop(lossPP) + T(" de hipótese de vencer.");
      }
      return T("Passaste com mão suficiente para atacar: tinhas ") + bestPStr + T(" de hipótese de cumprir ") + bestBid +
        T(" (passar baixou a tua hipótese de ganhar a partida de ") + fmtPct(res.bestEq) + T(" para ") + fmtPct(res.passEq) + ").";
    }

    if (chosenBid !== null && bestBid === null) {
      const r = E.premio(chosenBid);
      const extraRisk = r >= 2 ? T(" Falhar aqui dá +") + r + T(" pontos aos dois adversários!") : "";
      return T("Aposta demasiado arriscada: tinhas só ") + pStr + T(" de hipótese de cumprir ") + chosenBid + "." +
        extraRisk + T(" Passar mantinha ") + fmtPct(res.passEq) + T(" de hipótese de ganhar a partida (vs. ") + fmtPct(res.chosenEq) + ").";
    }

    // Ambos são apostas mas valores/escalões diferentes
    const rCh = E.premio(chosenBid);
    const rBest = E.premio(bestBid);
    if (rCh > rBest) {
      return T("Subiste para um escalão demasiado caro (") + chosenBid + ", " + rCh + " pts, só " + pStr +
        T(" de cumprir). Ficar em ") + bestBid + " (" + rBest + " pt" + (rBest > 1 ? "s" : "") + ", " + bestPStr +
        T(" de cumprir) dava-te mais ") + fmtWinDrop(lossPP) + T(" de hipótese de ganhar a partida.");
    }
    if (rCh < rBest) {
      return T("Tinhas mão forte para arriscar logo ") + bestBid + " (" + rBest + " pts, " + bestPStr +
        T(" de cumprir), ganhando mais ") + fmtWinDrop(lossPP) + T(" de hipótese de vencer a partida.");
    }
    return T("No mesmo escalão, licitar ") + bestBid + T(" era mais seguro (") + bestPStr + T(" vs. ") + pStr + T(" de hipótese de cumprir).");
  }

  function explainDiscards(mao, tr, chosen, best, gap) {
    if (gap < 0.3) {
      return chosen.length === 0
        ? T("Ir de mão estava certo — a tua mão já estava fechada e segura.")
        : T("Excelente troca! Guardaste os trunfos e cartas altas e otimizaste a compra no monte.");
    }
    const threwTrump = chosen.some((c) => c[1] === tr);
    const threwAce = chosen.some((c) => c[0] === "A");
    const threw7 = chosen.some((c) => c[0] === "7");
    if (threwTrump) return T("Descartaste um trunfo! Em Sueca Nuggers os trunfos valem ouro — era muito melhor descartar ") + fmtCards(best) + ".";
    if (threwAce) return T("Descartaste um Ás (11 pts) — ases laterais são o seguro de vida da mão! Melhor era trocar ") + fmtCards(best) + ".";
    if (threw7) return T("Descartaste uma Bisca/7 (10 pts) fora de contexto. Trocar ") + fmtCards(best) + T(" preservava muito mais valor.");
    if (chosen.length === 0 && best.length >= 2) {
      return T("Foste de mão com cartas fracas. Trocar ") + fmtCards(best) + T(" traz em média +7 pts líquidos e melhora as tuas falhas.");
    }
    return T("Trocar ") + fmtCards(best) + T(" deixava a mão mais equilibrada (mais falhas para cortar sem enfraquecer naipes fortes).");
  }

  function explainPlay(chosenObj, bestObj, gap, isAttacker) {
    if (gap < 0.8) {
      return T("Boa leitura da vaza: ") + T(bestObj.motivo) + ".";
    }
    if (bestObj.perto && bestObj.ultimo) {
      return T("Momento crítico perto da aposta! Jogar ") + E.formatCardText(bestObj.card) +
        T(" (") + T(bestObj.motivo) + T(") protegia melhor o alvo face à carta do topo do monte.");
    }
    if (bestObj.ultimo && bestObj.vencedor === chosenObj.vencedor && E.VALOR[chosenObj.card[0]] > E.VALOR[bestObj.card[0]]) {
      return T("Gastaste uma carta demasiado cara (") + E.formatCardText(chosenObj.card) +
        T(") quando ") + E.formatCardText(bestObj.card) + T(" já garantia o mesmo desfecho!");
    }
    return T("Melhor opção: ") + E.formatCardText(bestObj.card) + " (" + T(bestObj.motivo) + ").";
  }

  /**
   * Analisa uma ronda completa a partir de uma entrada de `match.roundLogs`.
   * Avalia exclusivamente as decisões do jogador humano (`seat`, por defeito "A").
   */
  function analyzeRound(roundLog, seat) {
    const me = seat || "A";
    const rule = roundLog.desempate || "maior";
    const meta = roundLog.meta || E.META;
    const extra = E.META - meta;
    const initialHand = (roundLog.maos && roundLog.maos[me]) ? roundLog.maos[me].slice() : [];
    const handProfile = classifyHand(initialHand);

    const decisions = [];
    const counts = { brilliant: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };

    const addDecision = (item) => {
      counts[item.grade.id] += 1;
      decisions.push(item);
    };

    const opener = roundLog.abertura || roundLog.distribuidor;
    const posOf = (s) => (s === opener ? 0 : s === E.seguinte(opener) ? 1 : 2);
    const ptsBefore = roundLog.antes || { A: 0, B: 0, C: 0 };
    const shiftedPts = [ptsBefore.A + extra, ptsBefore.B + extra, ptsBefore.C + extra];

    // 1. REPLAY DO LEILÃO
    let curBid = null;
    let curLeader = null;
    let passes = 0;
    const histSoFar = [];
    let meAuctionTurn = 0;

    for (const step of roundLog.leilao || []) {
      const j = step.jogador;
      const ap = step.aposta;

      if (j === me) {
        meAuctionTurn += 1;
        const vista = {
          eu: me,
          mao: initialHand.slice(),
          pontos: shiftedPts,
          atual: curBid,
          lider: curLeader,
          passagens: passes,
          posicao: posOf(me),
          historico: histSoFar.slice(),
        };
        const res = B.analisarLeilao(vista, rule, ap);
        const lossPP = res.equityLoss * 100;
        const isBrilliant =
          ap === res.bestAction &&
          ((res.isDefensiveDilemma && ap !== null) ||
           (ap === null && res.antiMadMap && Object.keys(res.antiMadMap).length > 0 && res.nota >= 52));
        const grade = gradeFromEquityLoss(lossPP, isBrilliant);
        const acc = accuracyFromEquityLoss(lossPP);

        addDecision({
          phase: "AUCTION",
          phaseLabel: T("Leilão") + (meAuctionTurn > 1 ? " #" + meAuctionTurn : ""),
          played: ap === null ? T("Passar") : T("Licitar ") + ap + " (" + E.premio(ap) + " pt" + (E.premio(ap) > 1 ? "s" : "") + ")",
          best: res.bestAction === null
            ? T("Passar")
            : T("Licitar ") + res.bestAction + " (" + E.premio(res.bestAction) + " pt" + (E.premio(res.bestAction) > 1 ? "s" : "") + ")",
          grade,
          accuracy: acc,
          weight: 3.0,
          lossLabel: lossPP >= 0.5 ? "−" + fmtWinDrop(lossPP) + T(" ganhar") : T("Melhor jogada"),
          explanation: explainAuction(res, ap, res.bestAction, lossPP),
          isKey: grade.id !== "best" || isBrilliant,
        });
      }

      histSoFar.push([j, ap]);
      if (ap === null) {
        passes += 1;
      } else {
        curBid = ap;
        curLeader = j;
        passes = 0;
      }
    }

    // 2. SE FUI O APOSTADOR: SUBIDA OPCIONAL, TRUNFO E TROCAS
    const iAmApostador = roundLog.apostador === me;
    if (iAmApostador) {
      // 2a. Subida opcional (se não foi forçado a 45)
      if (!roundLog.forcada) {
        const baseBid = roundLog.subiu_de !== undefined && roundLog.subiu_de !== null ? roundLog.subiu_de : roundLog.aposta;
        const raiseOps = E.LIMIARES.filter((x) => x > baseBid);
        if (raiseOps.length > 0) {
          const vistaR = {
            eu: me,
            mao: initialHand.slice(),
            pontos: shiftedPts,
            atual: baseBid,
            lider: me,
            passagens: 2,
            posicao: posOf(me),
            historico: histSoFar.slice(),
          };
          const subRes = B.analisarSubida(vistaR, rule, baseBid, raiseOps, roundLog.aposta);
          const lossPP = subRes.equityLoss * 100;
          // Só registar se o jogador subiu OU se valia mesmo a pena subir (>1.2 pp)
          if (roundLog.aposta !== baseBid || lossPP >= 1.2) {
            const grade = gradeFromEquityLoss(lossPP, roundLog.aposta !== baseBid && lossPP < 0.4);
            addDecision({
              phase: "RAISE",
              phaseLabel: T("Subir aposta"),
              played: roundLog.aposta === baseBid ? T("Manter ") + baseBid : T("Subir para ") + roundLog.aposta,
              best: subRes.bestBid === baseBid ? T("Manter ") + baseBid : T("Subir para ") + subRes.bestBid,
              grade,
              accuracy: accuracyFromEquityLoss(lossPP),
              weight: 1.8,
              lossLabel: lossPP >= 0.5 ? "−" + fmtWinDrop(lossPP) + T(" ganhar") : T("Melhor jogada"),
              explanation:
                roundLog.aposta === subRes.bestBid
                  ? T("Decisão certa! Ficas com ") + fmtPct(subRes.chosenEq) + T(" de hipótese de ganhar a partida.")
                  : subRes.bestBid === baseBid
                  ? T("Subir para ") + roundLog.aposta + T(" baixou a hipótese de cumprir para ") + fmtPct(subRes.chosenProb) + T(". Manter ") + baseBid + T(" era mais seguro.")
                  : T("Com esta mão forte, subir para ") + subRes.bestBid + T(" (") + fmtPct(subRes.bestProb) + T(" de cumprir) aumentava em +") + fmtWinDrop(lossPP) + T(" a tua hipótese de ganhar a partida."),
              isKey: true,
            });
          }
        }
      }

      // 2b. Escolha de Trunfo (ignorar quando a ronda foi Sem Trunfo)
      const chosenTr = roundLog.trunfo;
      if (chosenTr) {
        const notasT = B.planos(initialHand);
        const bestTr = B.escolherTrunfo(initialHand);
        const gapTr = Math.max(0, notasT[bestTr] - notasT[chosenTr]);
        const gradeTr = gradeFromScoreGap(gapTr, 14, false);
        const accTr = accuracyFromScoreGap(gapTr, 14);
        addDecision({
          phase: "TRUMP",
          phaseLabel: T("Trunfo"),
          played: fmtSuit(chosenTr),
          best: fmtSuit(bestTr),
          grade: gradeTr,
          accuracy: accTr,
          weight: 2.5,
          lossLabel: gapTr >= 1.0 ? T("Naipe mais fraco") : T("Melhor naipe"),
          explanation:
            chosenTr === bestTr || gapTr < 1.0
              ? T("Escolheste o naipe mais forte da tua mão (força ") + Math.round(notasT[chosenTr]) + ")."
              : fmtSuit(bestTr) + T(" era um trunfo mais forte (força ") + Math.round(notasT[bestTr]) + T(" vs. ") + Math.round(notasT[chosenTr]) + T(" em ") + fmtSuit(chosenTr) + ").",
          isKey: gradeTr.id !== "best",
        });
      }

      // 2c. Trocas com o Monte
      const chosenDs = roundLog.descarte || [];
      const bestDs = B.escolherDescartes(initialHand, chosenTr);
      const scChosen = B.pontuarDescartes(initialHand, chosenTr, chosenDs);
      const scBest = B.pontuarDescartes(initialHand, chosenTr, bestDs);
      const gapDs = Math.max(0, scBest - scChosen);
      const gradeDs = gradeFromScoreGap(gapDs, 6.5, false);
      const accDs = accuracyFromScoreGap(gapDs, 6.5);
      addDecision({
        phase: "EXCHANGE",
        phaseLabel: T("Trocas"),
        played: fmtCards(chosenDs),
        best: fmtCards(bestDs),
        grade: gradeDs,
        accuracy: accDs,
        weight: 2.5,
        lossLabel: gapDs >= 0.5 ? T("Troca melhor") : T("Melhor troca"),
        explanation: explainDiscards(initialHand, chosenTr, chosenDs, bestDs, gapDs),
        isKey: gradeDs.id !== "best",
      });
    }

    // 3. REPLAY DAS 10 VAZAS (apenas onde houve escolha real: >= 2 cartas legais)
    const myHand = initialHand.slice();
    if (iAmApostador) {
      for (const c of roundLog.descarte || []) {
        const idx = myHand.indexOf(c);
        if (idx >= 0) myHand.splice(idx, 1);
      }
      for (const c of roundLog.recebidas || []) myHand.push(c);
    }

    const jogadasSoFar = [];
    let apPtsSoFar = 0;

    for (let tIdx = 0; tIdx < (roundLog.vazas || []).length; tIdx++) {
      const vaza = roundLog.vazas[tIdx];
      const mesaSoFar = [];
      for (const [j, card] of vaza.mesa || []) {
        if (j === me) {
          const vistaPlay = {
            eu: me,
            mao: myHand.slice(),
            apostador: roundLog.apostador,
            aposta: roundLog.aposta,
            tr: roundLog.trunfo,
            mesa: mesaSoFar.slice(),
            jogadas: jogadasSoFar.slice(),
            total: apPtsSoFar,
            descartes: iAmApostador ? (roundLog.descarte || []).slice() : [],
          };
          const ranked = B.avaliarJogadasCarta(vistaPlay);
          if (ranked.length >= 2) {
            const bestObj = ranked[0];
            const chosenObj = ranked.find((r) => r.card === card) || bestObj;
            const gap = Math.max(0, bestObj.score - chosenObj.score);
            const isCritical = bestObj.perto && myHand.length <= 4;
            const scale = isCritical ? 14 : 11;
            const isBrilliant = isCritical && gap < 0.2 && ranked[0].score - ranked[1].score >= 5.0;
            const grade = gradeFromScoreGap(gap, scale, isBrilliant);
            const acc = accuracyFromScoreGap(gap, scale);

            addDecision({
              phase: "PLAY",
              phaseLabel: T("Vaza ") + (tIdx + 1),
              played: E.formatCardText(card),
              best: E.formatCardText(bestObj.card),
              grade,
              accuracy: acc,
              weight: isCritical ? 1.5 : 1.0,
              lossLabel: gap >= 1.5 ? T("Carta melhor") : T("Boa carta"),
              explanation: explainPlay(chosenObj, bestObj, gap, iAmApostador),
              isKey: grade.id === "inaccuracy" || grade.id === "mistake" || grade.id === "blunder" || isBrilliant,
            });
          }
          const rmIdx = myHand.indexOf(card);
          if (rmIdx >= 0) myHand.splice(rmIdx, 1);
        }
        mesaSoFar.push([j, card]);
      }
      for (const p of vaza.mesa || []) jogadasSoFar.push(p);
      if (vaza.vencedor === roundLog.apostador) apPtsSoFar += vaza.valor;
    }

    // 4. PRECISÃO PONDERADA DAS DECISÕES (0..100%)
    let sumW = 0;
    let sumWA = 0;
    for (const d of decisions) {
      sumW += d.weight;
      sumWA += d.weight * d.accuracy;
    }
    const decisionAccuracy = sumW > 0 ? Math.round(sumWA / sumW) : 100;

    // 5. PERFORMANCE AJUSTADA À MÃO (separa mérito de sorte das cartas!)
    // - Se atacaste: compara os pontos feitos (T) com a média esperada da tua mão (mu)
    // - Se defendeste: compara os pontos que o apostador fez com a média esperada da mão dele
    let handDeltaNote = "";
    let handAdjBonus = 0;
    if (iAmApostador) {
      const diff = roundLog.total - handProfile.expectedPts;
      // Bónus/ajuste suave (±8 pts máx) para recompensar espremer mais pontos do que a média da mão
      handAdjBonus = Math.max(-6, Math.min(8, Math.round(diff * 0.32)));
      if (diff >= 6) {
        handDeltaNote = T("Superaste a expectativa da tua mão: fizeste ") + roundLog.total + T(" pts (esperado ~") + handProfile.expectedPts + ").";
      } else if (diff <= -8) {
        handDeltaNote = T("Ficaste abaixo do potencial da mão: fizeste ") + roundLog.total + T(" pts (esperado ~") + handProfile.expectedPts + ").";
      } else {
        handDeltaNote = T("Rendimento alinhado com a mão: ") + roundLog.total + T(" pts nas vazas (esperado ~") + handProfile.expectedPts + ").";
      }
    } else {
      const apHand = (roundLog.maos && roundLog.maos[roundLog.apostador]) || [];
      if (apHand.length === 10) {
        const apProf = classifyHand(apHand);
        const heldDiff = apProf.expectedPts - roundLog.total; // positivo = defesa travou bem o apostador!
        handAdjBonus = Math.max(-5, Math.min(7, Math.round(heldDiff * 0.25)));
      }
      if (handProfile.note < 45 && decisionAccuracy >= 82) {
        handDeltaNote = T("Mão fraca (força ") + handProfile.note + T("), mas jogaste muito bem na defesa (") + decisionAccuracy + "%).";
      } else if (!roundLog.ganhou) {
        handDeltaNote = T("Boa defesa: travaram o contrato com ") + decisionAccuracy + T("% de precisão nas tuas jogadas.");
      } else {
        handDeltaNote = T("Na defesa com ") + T(handProfile.tier).toLowerCase() + T(" — acertaste ") + decisionAccuracy + T("% das decisões.");
      }
    }

    // Score final de Performance da Ronda (0..100): 85% pureza de decisões + ajuste por desempenho relativo à mão
    const performanceScore = Math.max(0, Math.min(100, Math.round(decisionAccuracy + handAdjBonus)));

    let perfBadge;
    if (performanceScore >= 92) perfBadge = { label: "Nível Mestre", cls: "perf-master" };
    else if (performanceScore >= 82) perfBadge = { label: "Muito Bom", cls: "perf-great" };
    else if (performanceScore >= 70) perfBadge = { label: "Sólido", cls: "perf-good" };
    else if (performanceScore >= 55) perfBadge = { label: "Irregular", cls: "perf-mid" };
    else perfBadge = { label: "A melhorar", cls: "perf-low" };

    return {
      roundNumber: roundLog.ronda,
      role: iAmApostador ? "apostador" : "defensor",
      wonRound: iAmApostador ? !!roundLog.ganhou : !roundLog.ganhou,
      handProfile,
      decisions,
      counts,
      decisionAccuracy,
      handAdjBonus,
      performanceScore,
      perfBadge,
      handDeltaNote,
    };
  }

  /** Analisa todas as rondas da partida e calcula a Performance Média ajustada à mão. */
  function analyzeMatch(roundLogs, seat) {
    const rounds = (roundLogs || []).map((log) => analyzeRound(log, seat || "A"));
    if (rounds.length === 0) {
      return { rounds: [], avgPerformance: null, avgAccuracy: null, totalCounts: null };
    }
    const avgPerformance = Math.round(
      rounds.reduce((acc, r) => acc + r.performanceScore, 0) / rounds.length
    );
    const avgAccuracy = Math.round(
      rounds.reduce((acc, r) => acc + r.decisionAccuracy, 0) / rounds.length
    );
    const totalCounts = { brilliant: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
    for (const r of rounds) {
      for (const k in totalCounts) totalCounts[k] += r.counts[k];
    }
    return {
      rounds,
      avgPerformance,
      avgAccuracy,
      totalCounts,
      latest: rounds[rounds.length - 1],
    };
  }

  global.SuecaReview = {
    GRADES,
    classifyHand,
    analyzeRound,
    analyzeMatch,
  };
})(window);
