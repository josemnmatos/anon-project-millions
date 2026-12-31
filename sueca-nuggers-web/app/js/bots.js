/* Sueca Nuggers — Bots Oficiais (port fiel de sueca_ha.py, dag_equilibrio.py e modelo_tv.py) */
(function (global) {
  "use strict";

  const E = global.SuecaEngine;

  const PERFIS = {
    "HA-B": { desconto: 3, reservaSalto: 3, descontoDisputa: 0 },
    "HA-C": { desconto: 8, reservaSalto: 5, descontoDisputa: 0 },
    "HA-A": { desconto: -2, reservaSalto: 0, descontoDisputa: 0 },
    "HA-D": { desconto: 3, reservaSalto: 3, descontoDisputa: 10 },
  };

  // Banco de nomes engraçados para os bots. São 60 de propósito: cada treino tira 2, por isso o David Carecho
  // (que tem uma conquista) aparece em 1 de cada 30. Se tirarem nomes, ponham outros.
  const BOT_NAME_BANK = [
    "Lucas Claro",
    "Tropicalesco",
    "David Carecho",
    "Jamal Murray",
    "Huss Huss Huss",
    "Zaidu",
    "Lightning McQueen",
    "Trubin",
    "El Primo", "Shrek", "Spiderman", "Steph Curry", "Nikola Jokic", "LeBron James",
    "Quaresma", "Éder", "Mortis", "Edgar", "Monkey D. Luffy", "Naruto",
    "Goku", "Pikachu", "Bob Esponja", "Patrick Estrela", "Homer Simpson", "Super Mario",
    "Batman", "Darth Vader", "Gandalf", "Ronaldo", "Messi", "Figo",
    "Shaq", "Wet Bananas", "Flight Reacts", "Shadow", "Sonic", "Knuckles",
    "Kratos", "Yoda", "Harry Potter", "Jack Sparrow", "Mr Beast", "Perry o Ornitorrinco",
    "Tung Tung Sahur", "Skibidi Toilet", "Gigachad", "Big Chungus", "Grimace", "Impostor",
    "Saul Goodman", "Magnus Carlsen", "Michael Scott", "Kung Fu Panda", "Dwight Schrute", "Freddy Fazbear",
    "Borat", "Neemias Queta", "Hasbulla", "Rick Sanchez",
  ];

  const BOT_CATALOG = [
    {
      id: "HA-P2-DAG",
      label: "Mestre",
      styleLabel: "Mestre",
      short: "Mestre",
      level: "Mestre",
      desc: "O melhor bot: 24 coeficientes, contagem exata das 30 cartas e equilíbrio no marcador.",
    },
    {
      id: "HA-DAG",
      label: "Difícil",
      styleLabel: "Difícil",
      short: "Difícil",
      level: "Difícil",
      desc: "Conhece o valor exato de todos os 220 marcadores e evita armadilhas de fim de jogo.",
    },
    {
      id: "HA-B",
      label: "Equilibrado",
      styleLabel: "Equilibrado",
      short: "Equilibrado",
      level: "Médio",
      desc: "Estilo clássico e sólido — ótimo para treinar o ritmo normal de mesa.",
    },
    {
      id: "HA-C",
      label: "Conservador",
      styleLabel: "Conservador",
      short: "Conservador",
      level: "Fácil",
      desc: "Só aposta com mãos muito fortes e prefere pontuar na defesa.",
    },
    {
      id: "HA-A",
      label: "Agressivo",
      styleLabel: "Agressivo",
      short: "Agressivo",
      level: "Agressivo",
      desc: "Arrisca quase tudo no leilão — perfeito para treinar defesa e contra-ataque.",
    },
  ];

  function botStyleLabel(botType) {
    const info = BOT_CATALOG.find((x) => x.id === botType);
    return info ? info.styleLabel : (botType || "Bot");
  }

  function formatBotName(baseName, botType) {
    return baseName + " (" + botStyleLabel(botType) + ")";
  }

  function pickBotName(botType, usedBaseNames) {
    const used = new Set(usedBaseNames || []);
    const available = BOT_NAME_BANK.filter((n) => !used.has(n));
    const pool = available.length > 0 ? available : BOT_NAME_BANK;
    const baseName = pool[Math.floor(Math.random() * pool.length)];
    return {
      baseName,
      fullName: formatBotName(baseName, botType),
    };
  }

  // --- Heurística base HA 1.0 (sueca_ha.py) ---

  const BONUS_TRUNFO = { A: 9, "7": 7, K: 3, J: 1.5, Q: 1 };

  function avaliar(mao, tr) {
    const grupos = { C: [], E: [], O: [], P: [] };
    for (const c of mao) grupos[c[1]].push(c[0]);
    const fortes = grupos[tr];
    const k = fortes.length;
    let nota = 6 + 6.0 * k + 2.0 * Math.max(0, k - 3);
    for (const f of fortes) {
      nota += BONUS_TRUNFO[f] || 0;
    }
    for (const n of E.NAIPES) {
      if (n === tr) continue;
      const fs = grupos[n];
      if (fs.length === 0) nota += Math.min(k, 4);
      const hasA = fs.includes("A");
      const has7 = fs.includes("7");
      const hasK = fs.includes("K");
      if (hasA) nota += fs.length <= 3 ? 11 : 9;
      if (has7) nota += hasA ? 8 : fs.length >= 2 ? 4 : 1;
      if (hasK && (hasA || has7)) nota += 2;
    }
    return nota;
  }

  function planos(mao) {
    const res = {};
    for (const n of E.NAIPES) res[n] = avaliar(mao, n);
    return res;
  }

  function escolherTrunfo(mao) {
    const notas = planos(mao);
    let bestSuit = E.NAIPES[0];
    let bestVal = notas[bestSuit];
    for (let i = 1; i < E.NAIPES.length; i++) {
      const n = E.NAIPES[i];
      if (notas[n] > bestVal) {
        bestVal = notas[n];
        bestSuit = n;
      }
    }
    return bestSuit;
  }

  function licitarFixo(nota, atual, meus, rival, perfil, minAbertura) {
    const baseMin = minAbertura || 45;
    const minimo = atual === null ? baseMin : atual + 1;
    const margem = rival >= 8 && meus < 8 ? 4 : 0;
    const desconto = perfil.desconto + (atual !== null ? perfil.descontoDisputa : 0);
    const teto = Math.min(115, Math.trunc(nota - desconto + margem));
    if (minimo > teto) return null;
    if (meus + E.premio(minimo) >= 10) return minimo;
    const degraus = E.LIMIARES.filter((b) => b >= minimo && b <= teto);
    for (const b of degraus) {
      if (meus + E.premio(b) >= 10) return b;
    }
    let best = minimo;
    for (const b of degraus) {
      if (b <= teto - perfil.reservaSalto && b > best) best = b;
    }
    return best;
  }

  function escolherDescartes(mao, tr) {
    const cont = { C: 0, E: 0, O: 0, P: 0 };
    const handSet = new Set(mao);
    for (const c of mao) cont[c[1]] += 1;

    const ganhos = {};
    for (const c of mao) {
      const f = c[0];
      const n = c[1];
      if (n === tr || f === "A") ganhos[c] = -20;
      else if (f === "7") ganhos[c] = -9;
      else if (f === "K") ganhos[c] = handSet.has("A" + n) || handSet.has("7" + n) ? -1.6 : -0.5;
      else if (f === "J" || f === "Q") ganhos[c] = cont[n] < 3 ? 0.4 : 0.1;
      else ganhos[c] = 2.5 - 0.12 * E.PESO[c];
    }

    const ajust = {};
    for (const n of E.NAIPES) {
      if (n === tr) continue;
      const num = cont[n];
      const maxQ = Math.min(3, num);
      for (let qtd = 1; qtd <= maxQ; qtd++) {
        let val = 0;
        if (qtd === num) val = 3.4;
        else if (num - qtd === 1 && handSet.has("7" + n) && !handSet.has("A" + n)) val = -2.3;
        ajust[n + ":" + qtd] = val;
      }
    }

    let melhor = [];
    let valor = 0.0;
    const len = mao.length;

    const evalCombo = (ds) => {
      const k = ds.length;
      let g = -0.35 * k;
      for (let i = 0; i < k; i++) g += ganhos[ds[i]];
      if (g + 3.4 * k <= valor) return;
      const suitCount = {};
      for (let i = 0; i < k; i++) {
        const s = ds[i][1];
        suitCount[s] = (suitCount[s] || 0) + 1;
      }
      for (const s in suitCount) {
        g += ajust[s + ":" + suitCount[s]] || 0;
      }
      if (g > valor) {
        valor = g;
        melhor = ds.slice();
      }
    };

    for (let i = 0; i < len; i++) {
      evalCombo([mao[i]]);
      for (let j = i + 1; j < len; j++) {
        evalCombo([mao[i], mao[j]]);
        for (let m = j + 1; m < len; m++) {
          evalCombo([mao[i], mao[j], mao[m]]);
        }
      }
    }
    return melhor;
  }

  function memoria(vista) {
    const vistas = new Set(vista.mao.concat(vista.descartes || []));
    const falhas = { A: new Set(), B: new Set(), C: new Set() };
    const all = (vista.jogadas || []).concat(vista.mesa || []);
    let saida = null;
    for (let i = 0; i < all.length; i++) {
      const j = all[i][0];
      const c = all[i][1];
      vistas.add(c);
      if (i % 3 === 0) {
        saida = c[1];
      } else if (c[1] !== saida) {
        falhas[j].add(saida);
      }
    }
    const incertas = E.BARALHO.filter((c) => !vistas.has(c));
    return { incertas, falhas };
  }

  function sucesso(t, b, desconhecidas) {
    if (t === b || t >= b + 11) return 1.0;
    if (t < b - 11) return 0.0;
    let ok = 0;
    for (let i = 0; i < desconhecidas.length; i++) {
      if (E.resolver(b, t, desconhecidas[i]).ganhou) ok++;
    }
    return ok / desconhecidas.length;
  }

  function jogarCarta(v) {
    const mesaObjs = (v.mesa || []).map((p) => ({ seat: p[0], card: p[1] }));
    const opcoes = E.legais(v.mao, mesaObjs);
    if (opcoes.length === 1) return opcoes[0];

    const mem = memoria(v);
    const incertas = mem.incertas;
    const falhas = mem.falhas;
    const tr = v.tr;
    const eu = v.eu;
    const a = v.apostador;
    const ataca = eu === a;

    const porNaipe = { C: [], E: [], O: [], P: [] };
    for (const c of incertas) porNaipe[c[1]].push(c);

    const mestre = (c) => {
      const p = E.PESO[c];
      const list = porNaipe[c[1]];
      for (let i = 0; i < list.length; i++) {
        if (E.PESO[list[i]] >= p) return false;
      }
      return true;
    };

    const custo = (c) =>
      E.PESO[c] * 0.22 +
      2.8 * (c[1] === tr ? 1 : 0) +
      2.5 * (mestre(c) ? 1 : 0) +
      0.19 * E.VALOR[c[0]];

    const riscoCorte = (n, j) => {
      if (!tr || n === tr || falhas[j].has(tr) || porNaipe[tr].length === 0) return 0;
      if (falhas[j].has(n) || porNaipe[n].length === 0) return 0.85;
      return 0.55 * Math.pow(0.68, porNaipe[n].length);
    };

    const perto = v.aposta - 11 <= v.total && v.total < v.aposta + 11;
    const inicial = perto ? sucesso(v.total, v.aposta, incertas) : 0;

    const ajuste = (pontos) => {
      if (!perto) return 0;
      const delta = sucesso(v.total + pontos, v.aposta, incertas) - inicial;
      const mult = v.mao.length <= 2 ? 65 : v.mao.length === 3 ? 32 : 13;
      return mult * delta;
    };

    if (mesaObjs.length === 0) {
      const adversarios = E.JOGADORES.filter((j) => (j === a) !== ataca);
      const trunfosNaMao = v.mao.filter((x) => x[1] === tr).length;
      const parceiro = E.seguinte(eu) !== a ? E.seguinte(eu) : E.seguinte(a);

      let bestCard = opcoes[0];
      let bestScore = -Infinity;
      for (const c of opcoes) {
        const n = c[1];
        let risco = 0;
        for (const adv of adversarios) {
          const rc = riscoCorte(n, adv);
          if (rc > risco) risco = rc;
        }
        const puxa =
          !!tr &&
          n === tr &&
          ataca &&
          adversarios.some((adv) => !falhas[adv].has(tr)) &&
          porNaipe[tr].length > 0;

        let nota;
        if (mestre(c)) {
          nota = 8 + 0.55 * E.VALOR[c[0]] - risco * 17;
          if (puxa) nota += 8;
          if (ataca) nota += ajuste(E.VALOR[c[0]]) * 0.6;
        } else {
          nota = -custo(c) - 0.9 * E.VALOR[c[0]] - risco * 3;
          if (puxa && trunfosNaMao >= 4) nota += 5;
          if (!ataca && n !== tr) nota += 6 * riscoCorte(n, parceiro);
        }
        if (nota > bestScore) {
          bestScore = nota;
          bestCard = c;
        }
      }
      return bestCard;
    }

    const ultimo = mesaObjs.length === 2;
    let pontosMesa = 0;
    for (const p of mesaObjs) pontosMesa += E.VALOR[p.card[0]];

    let bestCard = opcoes[0];
    let bestScore = -Infinity;
    for (const c of opcoes) {
      const mesa = mesaObjs.concat([{ seat: eu, card: c }]);
      const vencedor = E.ganhar(mesa, tr);
      const nossa = (vencedor === a) === ataca;
      const valor = pontosMesa + E.VALOR[c[0]];
      const lado = nossa ? 1 : -1;

      let confianca = 1.0;
      if (!ultimo && (E.seguinte(eu) === a) !== (vencedor === a)) {
        const melhorObj = mesa.find((p) => p.seat === vencedor);
        const melhor = melhorObj.card;
        const n = melhor[1];
        let superiores = 0;
        for (const x of porNaipe[n]) {
          if (E.PESO[x] > E.PESO[melhor]) superiores++;
        }
        let risco = riscoCorte(mesa[0].card[1], E.seguinte(eu));
        if (falhas[E.seguinte(eu)].has(n)) superiores = 0;
        if (n === tr && mesa[0].card[1] !== tr) risco = 0;
        confianca = Math.max(0.1, Math.pow(0.66, superiores) * (1 - risco));
      }

      let nota = lado * (confianca * (valor + 3) - (1 - confianca) * valor * 0.7);
      if (ultimo && vencedor === eu) nota -= 0.95 * E.VALOR[c[0]];
      nota -= custo(c) * (nossa ? 0.85 : 0.65);
      if (vencedor === a) nota += (ataca ? 1 : -1) * ajuste(valor) * confianca;
      if (!ataca && nossa && vencedor !== eu) nota += 1.5;

      if (nota > bestScore) {
        bestScore = nota;
        bestCard = c;
      }
    }
    return bestCard;
  }

  // --- DAG Equilibrium + Anti-MAD (dag_equilibrio.py) ---

  function sigmoid(z) {
    if (z >= 0) return 1.0 / (1.0 + Math.exp(-z));
    const ez = Math.exp(z);
    return ez / (1.0 + ez);
  }

  function pTabelaNota(coef, nota) {
    const b0 = coef[0] + coef[1] * ((nota - 55.0) / 15.0);
    const c2 = coef[2] / 15.0;
    const arr = new Array(71);
    for (let b = 45; b <= 115; b++) {
      arr[b - 45] = sigmoid(b0 + c2 * (b - 55.0));
    }
    return arr;
  }

  function classeNota(nota) {
    return Math.floor(nota / 5);
  }

  function estadoSeguinte(pts, apostadorIdx, escalao, ganhou) {
    return [
      pts[0] + ((0 === apostadorIdx) === ganhou ? escalao : 0),
      pts[1] + ((1 === apostadorIdx) === ganhou ? escalao : 0),
      pts[2] + ((2 === apostadorIdx) === ganhou ? escalao : 0),
    ];
  }

  function canonicoComOrdem(pontos) {
    const ordem = [0, 1, 2].sort((i, j) => pontos[i] - pontos[j]);
    return {
      canon: [pontos[ordem[0]], pontos[ordem[1]], pontos[ordem[2]]],
      key: pontos[ordem[0]] + "-" + pontos[ordem[1]] + "-" + pontos[ordem[2]],
      ordem,
    };
  }

  function pagamentoTerminal(pontos, desempate, somaConstante) {
    const topo = Math.max(pontos[0], pontos[1], pontos[2]);
    if (topo < 10) return null;
    const vencedores = [];
    for (let j = 0; j < 3; j++) {
      if (desempate === "maior" ? pontos[j] === topo : pontos[j] >= 10) {
        vencedores.push(j);
      }
    }
    const w = somaConstante ? 1.0 / vencedores.length : 1.0;
    return [
      vencedores.includes(0) ? w : 0.0,
      vencedores.includes(1) ? w : 0.0,
      vencedores.includes(2) ? w : 0.0,
    ];
  }

  function construirTabelasPasse(obsDefesa, obsAbertura) {
    const qTab = {};
    for (let r = 1; r <= 8; r++) {
      let nTot = 0.0;
      let gTot = 0.0;
      for (const row of obsDefesa) {
        const d = Math.abs(row[1] - r);
        if (d > 1) continue;
        const peso = d === 0 ? 1.0 : 0.25;
        nTot += peso * row[3];
        gTot += peso * row[3] * row[2];
      }
      const prior = (gTot + 10.0 * 0.6) / (nTot + 10.0);
      for (let nc = 0; nc <= 25; nc++) {
        let nLoc = 0.0;
        let gLoc = 0.0;
        for (const row of obsDefesa) {
          const d = Math.abs(row[1] - r);
          if (d > 1) continue;
          const peso = (d === 0 ? 1.0 : 0.25) * Math.max(0.0, 1.0 - Math.abs(row[0] - nc) / 3.0);
          if (peso > 0.0) {
            nLoc += peso * row[3];
            gLoc += peso * row[3] * row[2];
          }
        }
        qTab[nc + ":" + r] = (gLoc + 20.0 * prior) / (nLoc + 20.0);
      }
    }

    const abTab = {};
    for (let passos = 0; passos < 3; passos++) {
      const glob = new Map();
      let totG = 0;
      for (const row of obsAbertura) {
        if (row[1] !== passos) continue;
        const k = row[2] + ":" + row[3] + ":" + row[4];
        glob.set(k, (glob.get(k) || 0) + row[5]);
        totG += row[5];
      }
      for (let nc = 0; nc <= 25; nc++) {
        const loc = new Map();
        for (const row of obsAbertura) {
          if (row[1] !== passos) continue;
          const peso = Math.max(0.0, 1.0 - Math.abs(row[0] - nc) / 3.0);
          if (peso > 0.0) {
            const k = row[2] + ":" + row[3] + ":" + row[4];
            loc.set(k, (loc.get(k) || 0) + peso * row[5]);
          }
        }
        for (const [k, n] of glob.entries()) {
          loc.set(k, (loc.get(k) || 0) + (20.0 * n) / totG);
        }
        let totL = 0;
        for (const val of loc.values()) totL += val;
        const arr = [];
        for (const [k, val] of loc.entries()) {
          const parts = k.split(":");
          arr.push([Number(parts[0]) === 1, Number(parts[1]), Number(parts[2]) === 1, val / totL]);
        }
        abTab[nc + ":" + passos] = arr;
      }
    }

    const qMedioR = {};
    for (let r = 1; r <= 8; r++) {
      qMedioR[r] = qTab["11:" + r];
    }
    return { qTab, abTab, qMedioR };
  }

  function tabelaTransicoesEstado(pts, valoresDag, desempate, somaConstante) {
    const tab = {};
    for (let a = 0; a < 3; a++) {
      for (let r = 1; r <= 8; r++) {
        for (const ganhou of [false, true]) {
          const novo = estadoSeguinte(pts, a, r, ganhou);
          const term = pagamentoTerminal(novo, desempate, somaConstante);
          const tk = a + ":" + r + ":" + (ganhou ? 1 : 0);
          if (term !== null) {
            tab[tk] = term;
          } else {
            const c = canonicoComOrdem(novo);
            const vc = valoresDag[c.key];
            const vOut = [0.0, 0.0, 0.0];
            for (let k = 0; k < 3; k++) {
              vOut[c.ordem[k]] = vc[k];
            }
            tab[tk] = vOut;
          }
        }
      }
    }
    return tab;
  }

  function tabelaAntiMad(trans, qMedioR) {
    const teto = {};
    for (let j = 0; j < 3; j++) {
      for (let r = 1; r <= 7; r++) {
        const tetosK = [];
        for (let k = 0; k < 3; k++) {
          if (k === j) continue;
          const vWin = trans[j + ":" + r + ":1"][k];
          const vLose = trans[j + ":" + r + ":0"][k];
          const vK8 = trans[k + ":8:1"][k];
          if (vWin <= 1e-9 && vLose <= 1e-9 && vK8 > 1e-9) {
            const vMad = trans[k + ":8:0"][j];
            if (trans[k + ":" + r + ":1"][j] > 1e-9 || trans[k + ":" + r + ":0"][j] > 1e-9) {
              const qk = Math.min(0.45, qMedioR[r]);
              const vCeder =
                qk * trans[k + ":" + r + ":1"][j] + (1.0 - qk) * trans[k + ":" + r + ":0"][j];
              tetosK.push(Math.max(vMad, vCeder));
            } else {
              tetosK.push(vMad);
            }
          }
        }
        if (tetosK.length > 0) {
          teto[j + ":" + r] = Math.min.apply(null, tetosK);
        }
      }
    }
    return teto;
  }

  function decidirDag(j, nota, pArr, atual, lider, passos, trans, qTab, abTab, antiMad, usarAntiMad, minAbertura) {
    const baseMin = minAbertura || 45;
    const minimo = atual === null ? baseMin : atual + 1;
    if (minimo > 115) return null;
    const nc = Math.max(0, Math.min(25, classeNota(nota)));

    let melhorV;
    if (atual !== null) {
      const rAt = Math.floor((atual - 45) / 10) + 1;
      const q = qTab[nc + ":" + rAt];
      melhorV =
        q * trans[lider + ":" + rAt + ":1"][j] + (1.0 - q) * trans[lider + ":" + rAt + ":0"][j];
    } else {
      const o0 = j === 0 ? 1 : 0;
      const o1 = j !== 2 ? 2 : 1;
      let vp = 0.0;
      const entries = abTab[nc + ":" + passos];
      for (const [euAp, rAb, gAb, freq] of entries) {
        const gBit = gAb ? 1 : 0;
        if (euAp) {
          vp += freq * trans[j + ":" + rAb + ":" + gBit][j];
        } else {
          vp += 0.5 * freq * (trans[o0 + ":" + rAb + ":" + gBit][j] + trans[o1 + ":" + rAb + ":" + gBit][j]);
        }
      }
      melhorV = vp;
    }

    const rMin = Math.floor((minimo - 45) / 10) + 1;
    let escolha = null;

    const evalCandidate = (b, r) => {
      const pSolo = pArr[b - 45];
      let val =
        pSolo * trans[j + ":" + r + ":1"][j] + (1.0 - pSolo) * trans[j + ":" + r + ":0"][j];
      const mk = j + ":" + r;
      if (usarAntiMad && mk in antiMad) {
        val = Math.min(val, antiMad[mk]);
      }
      if (val > melhorV + 1e-12) {
        melhorV = val;
        escolha = b;
      }
    };

    evalCandidate(minimo, rMin);
    for (let r = rMin + 1; r <= 8; r++) {
      evalCandidate(45 + 10 * (r - 1), r);
    }
    return escolha;
  }

  class AgenteDAG {
    constructor(dadosDag) {
      this.desempate = dadosDag.desempate;
      this.somaConstante = dadosDag.soma_constante;
      this.usarAntiMad = dadosDag.usar_anti_mad !== false;
      this.coef = dadosDag.coeficientes;
      this.valores = dadosDag.valores;
      const tabs = construirTabelasPasse(dadosDag.defesa, dadosDag.abertura);
      this.qTab = tabs.qTab;
      this.abTab = tabs.abTab;
      this.qMedioR = tabs.qMedioR;
      this._transCache = {};
      this._madCache = {};
    }

    _trans(canon, key) {
      if (!this._transCache[key]) {
        this._transCache[key] = tabelaTransicoesEstado(
          canon, this.valores, this.desempate, this.somaConstante
        );
      }
      return this._transCache[key];
    }

    _antiMad(canon, key) {
      if (!this._madCache[key]) {
        this._madCache[key] = this.usarAntiMad
          ? tabelaAntiMad(this._trans(canon, key), this.qMedioR)
          : {};
      }
      return this._madCache[key];
    }

    decidirComProbs(vista, nota, pArr) {
      const baseMin = vista.minAbertura || 45;
      const minimo = vista.atual === null ? baseMin : vista.atual + 1;
      if (minimo > 115) return null;
      const euOrig = E.JOGADORES.indexOf(vista.eu);
      const c = canonicoComOrdem(vista.pontos);
      const posNoCanon = [0, 0, 0];
      for (let k = 0; k < 3; k++) posNoCanon[c.ordem[k]] = k;
      const j = posNoCanon[euOrig];
      const lider =
        vista.lider === null ? null : posNoCanon[E.JOGADORES.indexOf(vista.lider)];
      return decidirDag(
        j,
        nota,
        pArr,
        vista.atual,
        lider,
        vista.passagens,
        this._trans(c.canon, c.key),
        this.qTab,
        this.abTab,
        this._antiMad(c.canon, c.key),
        this.usarAntiMad,
        baseMin
      );
    }

    /** Valor esperado (no equilíbrio do marcador) de jogar cada aposta, já com o leilão ganho. */
    valoresDeAposta(vista, pArr, apostas) {
      const c = canonicoComOrdem(vista.pontos);
      const j = c.ordem.indexOf(E.JOGADORES.indexOf(vista.eu));
      const trans = this._trans(c.canon, c.key);
      return apostas.map((b) => {
        const r = E.premio(b);
        const p = pArr[b - 45];
        return p * trans[j + ":" + r + ":1"][j] + (1.0 - p) * trans[j + ":" + r + ":0"][j];
      });
    }

    decidir(vista, nota) {
      const pArr = pTabelaNota(this.coef, Math.round(nota * 100) / 100);
      return this.decidirComProbs(vista, nota, pArr);
    }
  }

  // --- Modelo Paramétrico P(T, v) 24 coef. + Hipergeométrica Exata (modelo_tv.py) ---

  const TOTAL_NO_BARALHO = [20, 4, 4, 4, 4, 4];
  const V_TO_IDX = { 0: 0, 2: 1, 3: 2, 4: 3, 10: 4, 11: 5 };

  function extrairFeatures(mao, nota, posicao, historico, eu) {
    const tr = escolherTrunfo(mao);
    const grupos = { C: [], E: [], O: [], P: [] };
    const contV = [0, 0, 0, 0, 0, 0];
    let ptsMao = 0;
    for (const c of mao) {
      grupos[c[1]].push(c[0]);
      const val = E.VALOR[c[0]];
      ptsMao += val;
      contV[V_TO_IDX[val]] += 1;
    }
    const trFs = grupos[tr];
    const kTr = trFs.length;
    let ptsTr = 0;
    for (const f of trFs) ptsTr += E.VALOR[f];
    let nFalhas = 0;
    let nAsesLat = 0;
    for (const n of E.NAIPES) {
      if (n === tr) continue;
      if (grupos[n].length === 0) nFalhas++;
      if (grupos[n].includes("A")) nAsesLat++;
    }
    const kDesc = escolherDescartes(mao, tr).length;

    let maxApRival = 0;
    let rivaisLic = false;
    const rivaisPassIni = new Set();
    let jaHouveLance = false;
    for (const [jog, ap] of historico || []) {
      if (ap === null || ap === undefined) {
        if (!jaHouveLance && jog !== eu) rivaisPassIni.add(jog);
      } else {
        jaHouveLance = true;
        if (jog !== eu) {
          rivaisLic = true;
          if (ap > maxApRival) maxApRival = ap;
        }
      }
    }

    const feats = [
      1.0,
      (nota - 55.0) / 15.0,
      (kTr - 3.0) / 2.0,
      ptsTr / 25.0,
      (ptsMao - 30.0) / 15.0,
      nFalhas / 2.0,
      nAsesLat / 3.0,
      kDesc / 3.0,
      (posicao || 0) / 2.0,
      rivaisPassIni.size / 2.0,
      rivaisLic ? 1.0 : 0.0,
      rivaisLic ? (maxApRival - 45.0) / 30.0 : 0.0,
    ];
    const pV = [];
    for (let i = 0; i < 6; i++) {
      pV.push((TOTAL_NO_BARALHO[i] - contV[i]) / 30.0);
    }
    return { feats, pV };
  }

  function distribuicaoNormalDiscreta(mu, sigma) {
    const inv2s2 = -0.5 / (sigma * sigma);
    const pesos = new Array(121);
    let tot = 0.0;
    for (let t = 0; t <= 120; t++) {
      const d = t - mu;
      const w = Math.exp(d * d * inv2s2);
      pesos[t] = w;
      tot += w;
    }
    const inv = 1.0 / tot;
    for (let t = 0; t <= 120; t++) pesos[t] *= inv;
    return pesos;
  }

  function sumSlice(arr, lo, hi) {
    let s = 0.0;
    for (let i = lo; i <= hi; i++) s += arr[i];
    return s;
  }

  function probCumprirDeTv(pT, pV, b) {
    const [p0, p2, p3, p4, p10, p11] = pV;
    const c0 = p0;
    const c2 = c0 + p2;
    const c3 = c2 + p3;
    const c4 = c3 + p4;
    const c10 = c4 + p10;

    let prob = (b + 11 <= 120 ? sumSlice(pT, b + 11, 120) : 0.0) + pT[b];

    // Lucky Card (t < b)
    const g2 = 1.0 - c0;
    const g3 = 1.0 - c2;
    const g4 = 1.0 - c3;
    const g10 = p10 + p11;
    if (b >= 1) prob += pT[b - 1] * g2;
    if (b >= 2) prob += pT[b - 2] * g2;
    if (b >= 3) prob += pT[b - 3] * g3;
    if (b >= 4) prob += pT[b - 4] * g4;
    const lo10 = Math.max(0, b - 10);
    const hi10 = b - 5;
    if (hi10 >= lo10) prob += sumSlice(pT, lo10, hi10) * g10;
    if (b >= 11) prob += pT[b - 11] * p11;

    // Unlucky Card (t > b)
    if (b + 1 <= 120) prob += pT[b + 1] * c0;
    if (b + 2 <= 120) prob += pT[b + 2] * c2;
    if (b + 3 <= 120) prob += pT[b + 3] * c3;
    const loU4 = b + 4;
    const hiU4 = Math.min(120, b + 9);
    if (hiU4 >= loU4) prob += sumSlice(pT, loU4, hiU4) * c4;
    if (b + 10 <= 120) prob += pT[b + 10] * c10;

    return Math.max(0.0, Math.min(1.0, prob));
  }

  class ModeloTV {
    constructor(dados) {
      this.wMu = dados.w_mu;
      this.wLogSigma = dados.w_log_sigma;
      this.sigmaMin = dados.sigma_min || 6.0;
      this.sigmaMax = dados.sigma_max || 35.0;
    }

    preverProbs(feats, pV) {
      let mu = 0.0;
      let logS = 0.0;
      for (let i = 0; i < feats.length; i++) {
        mu += this.wMu[i] * feats[i];
        logS += this.wLogSigma[i] * feats[i];
      }
      const sigma = Math.max(this.sigmaMin, Math.min(this.sigmaMax, Math.exp(logS)));
      const pT = distribuicaoNormalDiscreta(mu, sigma);
      const out = new Array(71);
      for (let b = 45; b <= 115; b++) {
        out[b - 45] = probCumprirDeTv(pT, pV, b);
      }
      return out;
    }
  }

  // Instâncias em cache dos agentes treinados (maior e todos)
  const _cache = {
    tv: null,
    dagMaior: null,
    dagTodos: null,
  };

  function getModels(desempate) {
    const M = global.SUECA_MODELS;
    if (!M) throw new Error("window.SUECA_MODELS não carregado!");
    if (!_cache.tv) _cache.tv = new ModeloTV(M.tv);
    if (desempate === "todos") {
      if (!_cache.dagTodos) _cache.dagTodos = new AgenteDAG(M.dag_todos);
      return { tv: _cache.tv, dag: _cache.dagTodos };
    }
    if (!_cache.dagMaior) _cache.dagMaior = new AgenteDAG(M.dag_maior);
    return { tv: _cache.tv, dag: _cache.dagMaior };
  }

  function decideBid(botType, vista, desempate) {
    const notas = planos(vista.mao);
    const nota = vista.trunfoFixo ? notas[vista.trunfoFixo] : Math.max(notas.C, notas.E, notas.O, notas.P);

    if (botType === "HA-P2-DAG") {
      const { tv, dag } = getModels(desempate || "maior");
      const { feats, pV } = extrairFeatures(
        vista.mao, nota, vista.posicao, vista.historico, vista.eu
      );
      const pArr = tv.preverProbs(feats, pV);
      return dag.decidirComProbs(vista, nota, pArr);
    }

    if (botType === "HA-DAG") {
      const { dag } = getModels(desempate || "maior");
      return dag.decidir(vista, nota);
    }

    const perfil = PERFIS[botType] || PERFIS["HA-B"];
    const euIdx = E.JOGADORES.indexOf(vista.eu);
    const meus = vista.pontos[euIdx];
    const rival = Math.max(
      vista.pontos[(euIdx + 1) % 3],
      vista.pontos[(euIdx + 2) % 3]
    );
    return licitarFixo(nota, vista.atual, meus, rival, perfil, vista.minAbertura);
  }

  // --- Subir a própria aposta depois de ganhar o leilão (regra do site, não faz parte do estudo) ---

  // Sobe só quando isso aumenta o valor esperado no marcador. Acerto da probabilidade medido em
  // simulação (cerca de 8 mil mãos ou mais por bot, jogadas com cada aposta): logit(p') = logit(p) + acerto.
  const SUBIDA = {
    "HA-P2-DAG": 0,
    "HA-DAG": 0.13,
    "HA-B": 0,
    "HA-C": 0,
    "HA-A": 0.18,
  };

  /** Probabilidades de cumprir cada aposta (45..115): modelo próprio no Mestre, tabela por nota nos outros. */
  function probsDoBot(botType, vista, desempate) {
    const notas = planos(vista.mao);
    const nota = Math.max(notas.C, notas.E, notas.O, notas.P);
    const { tv, dag } = getModels(desempate || "maior");
    if (botType !== "HA-P2-DAG") return pTabelaNota(dag.coef, nota);
    const { feats, pV } = extrairFeatures(vista.mao, nota, vista.posicao, vista.historico, vista.eu);
    return tv.preverProbs(feats, pV);
  }

  /** Devolve o escalão para onde subir, ou null para ficar com a aposta do leilão. */
  function decideRaise(botType, vista, desempate, aposta, opcoes) {
    if (!opcoes || opcoes.length === 0) return null;
    const acerto = SUBIDA[botType] || 0;
    const pArr = probsDoBot(botType, vista, desempate).map((p) => {
      const q = Math.min(1 - 1e-6, Math.max(1e-6, p));
      return sigmoid(acerto + Math.log(q / (1 - q)));
    });
    const vals = getModels(desempate || "maior").dag.valoresDeAposta(vista, pArr, [aposta].concat(opcoes));
    let best = 0;
    for (let i = 1; i < vals.length; i++) {
      if (vals[i] > vals[best] + 1e-9) best = i;
    }
    return best === 0 ? null : opcoes[best - 1];
  }

  function decideTrump(botType, mao) {
    return escolherTrunfo(mao);
  }

  function decideExchange(botType, mao, trump) {
    return escolherDescartes(mao, trump);
  }

  /** Devolve o resultado completo de todas as opções legais da mão para análise / treinador. */
  function avaliarJogadasCarta(v) {
    const mesaObjs = (v.mesa || []).map((p) => ({ seat: p[0], card: p[1] }));
    const opcoes = E.legais(v.mao, mesaObjs);
    if (opcoes.length <= 1) {
      return opcoes.map((c) => ({ card: c, score: 0, motivo: "única carta legal" }));
    }

    const mem = memoria(v);
    const incertas = mem.incertas;
    const falhas = mem.falhas;
    const tr = v.tr;
    const eu = v.eu;
    const a = v.apostador;
    const ataca = eu === a;

    const porNaipe = { C: [], E: [], O: [], P: [] };
    for (const c of incertas) porNaipe[c[1]].push(c);

    const mestre = (c) => {
      const p = E.PESO[c];
      const list = porNaipe[c[1]];
      for (let i = 0; i < list.length; i++) {
        if (E.PESO[list[i]] >= p) return false;
      }
      return true;
    };

    const custo = (c) =>
      E.PESO[c] * 0.22 +
      2.8 * (c[1] === tr ? 1 : 0) +
      2.5 * (mestre(c) ? 1 : 0) +
      0.19 * E.VALOR[c[0]];

    const riscoCorte = (n, j) => {
      if (!tr || n === tr || falhas[j].has(tr) || porNaipe[tr].length === 0) return 0;
      if (falhas[j].has(n) || porNaipe[n].length === 0) return 0.85;
      return 0.55 * Math.pow(0.68, porNaipe[n].length);
    };

    const perto = v.aposta - 11 <= v.total && v.total < v.aposta + 11;
    const inicial = perto ? sucesso(v.total, v.aposta, incertas) : 0;

    const ajuste = (pontos) => {
      if (!perto) return 0;
      const delta = sucesso(v.total + pontos, v.aposta, incertas) - inicial;
      const mult = v.mao.length <= 2 ? 65 : v.mao.length === 3 ? 32 : 13;
      return mult * delta;
    };

    const ranked = [];

    if (mesaObjs.length === 0) {
      const adversarios = E.JOGADORES.filter((j) => (j === a) !== ataca);
      const trunfosNaMao = v.mao.filter((x) => x[1] === tr).length;
      const parceiro = E.seguinte(eu) !== a ? E.seguinte(eu) : E.seguinte(a);

      for (const c of opcoes) {
        const n = c[1];
        let risco = 0;
        for (const adv of adversarios) {
          const rc = riscoCorte(n, adv);
          if (rc > risco) risco = rc;
        }
        const puxa =
          !!tr &&
          n === tr &&
          ataca &&
          adversarios.some((adv) => !falhas[adv].has(tr)) &&
          porNaipe[tr].length > 0;

        let nota;
        if (mestre(c)) {
          nota = 8 + 0.55 * E.VALOR[c[0]] - risco * 17;
          if (puxa) nota += 8;
          if (ataca) nota += ajuste(E.VALOR[c[0]]) * 0.6;
        } else {
          nota = -custo(c) - 0.9 * E.VALOR[c[0]] - risco * 3;
          if (puxa && trunfosNaMao >= 4) nota += 5;
          if (!ataca && n !== tr) nota += 6 * riscoCorte(n, parceiro);
        }
        const motivo =
          !!tr && c[1] === tr && porNaipe[tr].length > 0 && adversarios.some((adv) => !falhas[adv].has(tr))
            ? "puxar trunfo"
            : mestre(c)
            ? "sair com carta dominante"
            : "saída de menor custo ou para corte";
        ranked.push({ card: c, score: nota, motivo, perto });
      }
    } else {
      const ultimo = mesaObjs.length === 2;
      let pontosMesa = 0;
      for (const p of mesaObjs) pontosMesa += E.VALOR[p.card[0]];

      for (const c of opcoes) {
        const mesa = mesaObjs.concat([{ seat: eu, card: c }]);
        const vencedor = E.ganhar(mesa, tr);
        const nossa = (vencedor === a) === ataca;
        const valor = pontosMesa + E.VALOR[c[0]];
        const lado = nossa ? 1 : -1;

        let confianca = 1.0;
        if (!ultimo && (E.seguinte(eu) === a) !== (vencedor === a)) {
          const melhorObj = mesa.find((p) => p.seat === vencedor);
          const melhor = melhorObj.card;
          const n = melhor[1];
          let superiores = 0;
          for (const x of porNaipe[n]) {
            if (E.PESO[x] > E.PESO[melhor]) superiores++;
          }
          let risco = riscoCorte(mesa[0].card[1], E.seguinte(eu));
          if (falhas[E.seguinte(eu)].has(n)) superiores = 0;
          if (n === tr && mesa[0].card[1] !== tr) risco = 0;
          confianca = Math.max(0.1, Math.pow(0.66, superiores) * (1 - risco));
        }

        let nota = lado * (confianca * (valor + 3) - (1 - confianca) * valor * 0.7);
        if (ultimo && vencedor === eu) nota -= 0.95 * E.VALOR[c[0]];
        nota -= custo(c) * (nossa ? 0.85 : 0.65);
        if (vencedor === a) nota += (ataca ? 1 : -1) * ajuste(valor) * confianca;
        if (!ataca && nossa && vencedor !== eu) nota += 1.5;

        let motivo;
        if (perto && ultimo) motivo = "ponderar alvo e Bullseye";
        else if (vencedor === eu) motivo = c[1] === tr && mesaObjs[0].card[1] !== tr ? "cortar a vaza" : "tomar a vaza";
        else if (!ataca && vencedor !== a) motivo = "apoiar o parceiro";
        else motivo = "ceder a vaza e poupar cartas";

        ranked.push({ card: c, score: nota, motivo, perto, ultimo, vencedor, nossa, valor });
      }
    }

    ranked.sort((x, y) => y.score - x.score);
    return ranked;
  }

  /** Pontua um conjunto específico de descartes (0..3 cartas) com a mesma fórmula de escolherDescartes. */
  function pontuarDescartes(mao, tr, descartes) {
    const ds = Array.isArray(descartes) ? descartes : [];
    const k = ds.length;
    if (k === 0) return 0.0;
    const cont = { C: 0, E: 0, O: 0, P: 0 };
    const handSet = new Set(mao);
    for (const c of mao) cont[c[1]] += 1;

    let g = -0.35 * k;
    const suitCount = {};
    for (const c of ds) {
      const f = c[0];
      const n = c[1];
      if (n === tr || f === "A") g += -20;
      else if (f === "7") g += -9;
      else if (f === "K") g += handSet.has("A" + n) || handSet.has("7" + n) ? -1.6 : -0.5;
      else if (f === "J" || f === "Q") g += cont[n] < 3 ? 0.4 : 0.1;
      else g += 2.5 - 0.12 * E.PESO[c];
      suitCount[n] = (suitCount[n] || 0) + 1;
    }
    for (const n in suitCount) {
      if (n === tr) continue;
      const num = cont[n];
      const qtd = suitCount[n];
      if (qtd === num) g += 3.4;
      else if (num - qtd === 1 && handSet.has("7" + n) && !handSet.has("A" + n)) g += -2.3;
    }
    return g;
  }

  /** Análise detalhada do leilão usando HA-P2-DAG (equidade exata de cada opção, anti-MAD e dilema). */
  function analisarLeilao(vista, desempate, apostaEscolhida) {
    const rule = desempate || "maior";
    const notas = planos(vista.mao);
    const nota = Math.max(notas.C, notas.E, notas.O, notas.P);
    const bestSuit = escolherTrunfo(vista.mao);
    const { tv, dag } = getModels(rule);
    const { feats, pV } = extrairFeatures(
      vista.mao, nota, vista.posicao, vista.historico, vista.eu
    );

    let mu = 0.0;
    let logS = 0.0;
    for (let i = 0; i < feats.length; i++) {
      mu += tv.wMu[i] * feats[i];
      logS += tv.wLogSigma[i] * feats[i];
    }
    const sigma = Math.max(tv.sigmaMin, Math.min(tv.sigmaMax, Math.exp(logS)));
    const pT = distribuicaoNormalDiscreta(mu, sigma);
    const pArr = new Array(71);
    for (let b = 45; b <= 115; b++) pArr[b - 45] = probCumprirDeTv(pT, pV, b);

    const minimo = vista.atual === null ? 45 : vista.atual + 1;
    const euOrig = E.JOGADORES.indexOf(vista.eu);
    const c = canonicoComOrdem(vista.pontos);
    const posNoCanon = [0, 0, 0];
    for (let k = 0; k < 3; k++) posNoCanon[c.ordem[k]] = k;
    const j = posNoCanon[euOrig];
    const lider = vista.lider === null ? null : posNoCanon[E.JOGADORES.indexOf(vista.lider)];
    const trans = dag._trans(c.canon, c.key);
    const antiMad = dag._antiMad(c.canon, c.key);
    const nc = Math.max(0, Math.min(25, classeNota(nota)));

    let passEq;
    let isDefensiveDilemma = false;
    if (vista.atual !== null) {
      const rAt = Math.min(8, Math.floor((vista.atual - 45) / 10) + 1);
      const q = dag.qTab[nc + ":" + rAt];
      const vDefLose = trans[lider + ":" + rAt + ":0"][j];
      const vDefWin = trans[lider + ":" + rAt + ":1"][j];
      passEq = q * vDefWin + (1.0 - q) * vDefLose;
      if (vDefLose <= 1e-6 && vDefWin > 0.05) {
        isDefensiveDilemma = true;
      }
    } else {
      const o0 = j === 0 ? 1 : 0;
      const o1 = j !== 2 ? 2 : 1;
      let vp = 0.0;
      for (const [euAp, rAb, gAb, freq] of dag.abTab[nc + ":" + vista.passagens]) {
        const gBit = gAb ? 1 : 0;
        if (euAp) vp += freq * trans[j + ":" + rAb + ":" + gBit][j];
        else vp += 0.5 * freq * (trans[o0 + ":" + rAb + ":" + gBit][j] + trans[o1 + ":" + rAb + ":" + gBit][j]);
      }
      passEq = vp;
    }

    const evalBid = (b) => {
      const clamped = Math.min(115, Math.max(45, b));
      const r = Math.min(8, Math.floor((clamped - 45) / 10) + 1);
      const pSolo = b > 115 ? probCumprirDeTv(pT, pV, Math.min(120, b)) : pArr[clamped - 45];
      const rawEq = pSolo * trans[j + ":" + r + ":1"][j] + (1.0 - pSolo) * trans[j + ":" + r + ":0"][j];
      const mk = j + ":" + r;
      const madCap = dag.usarAntiMad && mk in antiMad ? antiMad[mk] : null;
      const eq = madCap !== null ? Math.min(rawEq, madCap) : rawEq;
      return {
        bid: b,
        tier: r,
        probCumprir: pSolo,
        rawEq,
        eq,
        antiMadTriggered: madCap !== null && madCap < rawEq - 1e-4,
      };
    };

    const candBids = new Set();
    if (minimo <= 115) {
      candBids.add(minimo);
      for (const lim of E.LIMIARES) {
        if (lim >= minimo && lim <= 115) candBids.add(lim);
      }
    }
    if (apostaEscolhida !== null && apostaEscolhida !== undefined) {
      candBids.add(apostaEscolhida);
    }

    const candidates = Array.from(candBids).sort((a, b) => a - b).map(evalBid);

    let bestAction = null;
    let bestEq = passEq;
    let bestProb = null;
    for (const cand of candidates) {
      if (cand.bid <= 115 && cand.eq > bestEq + 1e-12) {
        bestEq = cand.eq;
        bestAction = cand.bid;
        bestProb = cand.probCumprir;
      }
    }

    let chosenEq = passEq;
    let chosenInfo = null;
    if (apostaEscolhida !== null && apostaEscolhida !== undefined) {
      chosenInfo = candidates.find((x) => x.bid === apostaEscolhida) || evalBid(apostaEscolhida);
      chosenEq = chosenInfo.eq;
    }

    return {
      nota,
      bestSuit,
      mu,
      sigma,
      pV,
      passEq,
      bestAction,
      bestEq,
      bestProb,
      chosenAction: apostaEscolhida === undefined ? null : apostaEscolhida,
      chosenEq,
      chosenInfo,
      equityLoss: Math.max(0, bestEq - chosenEq),
      isDefensiveDilemma,
      antiMadMap: antiMad,
      canonKey: c.key,
    };
  }

  /** Análise da decisão opcional de subir a aposta após ganhar o leilão. */
  function analisarSubida(vista, desempate, baseBid, opcoes, chosenBid) {
    const rule = desempate || "maior";
    const notas = planos(vista.mao);
    const nota = Math.max(notas.C, notas.E, notas.O, notas.P);
    const { tv, dag } = getModels(rule);
    const { feats, pV } = extrairFeatures(
      vista.mao, nota, vista.posicao, vista.historico, vista.eu
    );
    const pArr = tv.preverProbs(feats, pV);
    const allBids = [baseBid].concat(opcoes || []).filter((b) => b <= 115);
    const vals = dag.valoresDeAposta(vista, pArr, allBids);
    let bestIdx = 0;
    for (let i = 1; i < vals.length; i++) {
      if (vals[i] > vals[bestIdx] + 1e-9) bestIdx = i;
    }
    const chosenIdx = allBids.indexOf(chosenBid);
    const chosenEq = chosenIdx >= 0 ? vals[chosenIdx] : vals[0];
    return {
      bestBid: allBids[bestIdx],
      bestEq: vals[bestIdx],
      bestProb: pArr[allBids[bestIdx] - 45],
      chosenBid,
      chosenEq,
      chosenProb: pArr[Math.min(115, chosenBid) - 45],
      equityLoss: Math.max(0, vals[bestIdx] - chosenEq),
    };
  }

  /** Probabilidade exata de vitória (0..1) de A, B e C num dado marcador (para o gráfico da partida). */
  function probabilidadesMarcador(pontosObj, desempate, meta) {
    const rule = desempate || "maior";
    const alvo = meta || E.META;
    const extra = E.META - alvo;
    const pts = [
      (pontosObj.A || 0) + extra,
      (pontosObj.B || 0) + extra,
      (pontosObj.C || 0) + extra,
    ];
    const term = pagamentoTerminal(pts, rule, true);
    if (term !== null) return { A: term[0], B: term[1], C: term[2] };
    const { dag } = getModels(rule);
    const c = canonicoComOrdem(pts);
    const vc = dag.valores[c.key] || [1 / 3, 1 / 3, 1 / 3];
    const out = [0, 0, 0];
    for (let k = 0; k < 3; k++) out[c.ordem[k]] = vc[k];
    const tot = out[0] + out[1] + out[2];
    if (tot > 0) {
      out[0] /= tot;
      out[1] /= tot;
      out[2] /= tot;
    }
    return { A: out[0], B: out[1], C: out[2] };
  }

  /** Bot inteligente para Sueca Portuguesa Clássica 4 Jogadores (2 vs 2). */
  function decidePlay2v2(vista) {
    const mao = vista.mao || [];
    const tr = vista.trunfo;
    const mesa = (vista.mesa || []).map(([seat, card]) => ({ seat, card }));
    const legais = E.legais(mao, mesa);
    if (legais.length <= 1) return legais[0];

    const byValAsc = (a, b) => E.VALOR[a[0]] - E.VALOR[b[0]] || E.PESO[a] - E.PESO[b];
    const byValDesc = (a, b) => E.VALOR[b[0]] - E.VALOR[a[0]] || E.PESO[b] - E.PESO[a];

    // 1. Saída (1.º a jogar na vaza)
    if (mesa.length === 0) {
      const asesNaoTr = legais.filter((c) => c[0] === "A" && c[1] !== tr);
      if (asesNaoTr.length) return asesNaoTr[0];
      const trunfos = legais.filter((c) => c[1] === tr);
      if (trunfos.length >= 4 && trunfos.some((c) => c[0] === "A")) {
        return trunfos.find((c) => c[0] === "A");
      }
      const zeroNaoTr = legais.filter((c) => c[1] !== tr && E.VALOR[c[0]] === 0);
      if (zeroNaoTr.length) return zeroNaoTr.sort(byValAsc)[0];
      const naoTr = legais.filter((c) => c[1] !== tr);
      if (naoTr.length) return naoTr.sort(byValAsc)[0];
      return legais.slice().sort(byValAsc)[0];
    }

    // 2. Assistir / Cortar / Carregar
    const curWinner = E.ganhar(mesa, tr);
    const partnerWinning = curWinner === vista.parceiro;
    const trickPts = mesa.reduce((s, p) => s + E.VALOR[p.card[0]], 0);
    const isLast = mesa.length === 3;
    const winCard = mesa.find((p) => p.seat === curWinner).card;
    const safePartner = partnerWinning && (isLast || winCard[0] === "A" || (winCard[1] === tr && (winCard[0] === "7" || winCard[0] === "K")));

    if (safePartner) {
      // Parceiro está seguro a ganhar: carrega pontos! (evitando gastar trunfo alto se puder)
      const naoTr = legais.filter((c) => c[1] !== tr);
      if (naoTr.length) return naoTr.sort(byValDesc)[0];
      return legais.slice().sort(byValDesc)[0];
    }

    // Tentar ganhar a vaza
    const winners = legais.filter((c) => E.ganhar(mesa.concat({ seat: vista.eu, card: c }), tr) === vista.eu);
    if (winners.length) {
      const leadSuit = mesa[0].card[1];
      const sameSuitWins = winners.filter((c) => c[1] === leadSuit);
      if (sameSuitWins.length) {
        // Se for o último a jogar, basta ganhar com o maior valor possível; senão usa a mais forte se houver pontos
        return trickPts >= 10 || isLast
          ? sameSuitWins.sort(byValDesc)[0]
          : sameSuitWins.sort(byValAsc)[0];
      }
      // Só pode ganhar cortando com trunfo: compensa se houver pontos ou se for o último
      if (trickPts >= 10 || (isLast && trickPts >= 4) || (!partnerWinning && trickPts >= 6)) {
        return winners.sort(byValAsc)[0];
      }
    }

    // Baldar carta mais fraca (evitando gastar trunfo)
    const naoTr = legais.filter((c) => c[1] !== tr);
    if (naoTr.length) return naoTr.sort(byValAsc)[0];
    return legais.slice().sort(byValAsc)[0];
  }

  /** Avaliação de mão (8 cartas) + escolha de Trunfo e Carta Parceira para Sueca Italiana (5J · 2v3). */
  function decideCallItaliana(mao) {
    const handSet = new Set(mao || []);
    let bestSuit = "C";
    let bestScore = -1;
    for (const s of E.NAIPES) {
      const cards = (mao || []).filter((c) => c[1] === s);
      const pts = cards.reduce((acc, c) => acc + E.VALOR[c[0]], 0);
      // Valoriza comprimento no naipe + pontos + bónus por poder chamar o Ás ou 7 que falta nesse naipe!
      const missingAce = !handSet.has("A" + s) ? 10 : 0;
      const missing7 = !handSet.has("7" + s) ? 7 : 0;
      const sc = cards.length * 14 + pts * 1.15 + missingAce + missing7;
      if (sc > bestScore) {
        bestScore = sc;
        bestSuit = s;
      }
    }
    // Escolher a carta mais forte que falta no naipe de trunfo (ou Ás de outro naipe se tiver todos os trunfos altos!)
    let partnerCard = null;
    for (const r of E.ORDEM) {
      const cand = r + bestSuit;
      if (!handSet.has(cand)) {
        partnerCard = cand;
        break;
      }
    }
    if (!partnerCard) {
      for (const s of E.NAIPES) {
        for (const r of E.ORDEM) {
          const cand = r + s;
          if (!handSet.has(cand)) {
            partnerCard = cand;
            break;
          }
        }
        if (partnerCard) break;
      }
    }
    return { suit: bestSuit, card: partnerCard || "A" + bestSuit };
  }

  function decideBidItaliana(vista) {
    const mao = vista.mao || [];
    const call = decideCallItaliana(mao);
    const tr = call.suit;
    const trCards = mao.filter((c) => c[1] === tr);
    const totalPts = mao.reduce((acc, c) => acc + E.VALOR[c[0]], 0);
    const sideAces = mao.filter((c) => c[1] !== tr && c[0] === "A").length;
    const voids = E.NAIPES.filter((n) => n !== tr && !mao.some((c) => c[1] === n)).length;
    const partnerCardVal = E.VALOR[call.card[0]];

    // Estimativa realista de pontos da dupla (Apostador + Parceiro com a carta chamada)
    const expected = 44 + trCards.length * 6.5 + totalPts * 0.48 + sideAces * 5 + voids * 3.5 + partnerCardVal * 0.65;
    const maxWilling = Math.min(102, Math.floor(expected));
    const minB = vista.minBid || 60;
    if (maxWilling < minB) return null;
    // Sobe de forma natural (1 a 3 pontos acima do mínimo, sem saltar demasiado)
    const jump = maxWilling - minB >= 12 ? 3 : maxWilling - minB >= 6 ? 2 : 1;
    return Math.min(maxWilling, minB === 60 && vista.atual === null ? Math.min(maxWilling, 60 + (maxWilling >= 72 ? 5 : 0)) : minB + jump - 1);
  }

  function decidePlayItaliana(vista) {
    const mao = vista.mao || [];
    const tr = vista.trunfo;
    const mesa = (vista.mesa || []).map(([seat, card]) => ({ seat, card }));
    const legais = E.legais(mao, mesa);
    if (legais.length <= 1) return legais[0];

    const byValAsc = (a, b) => E.VALOR[a[0]] - E.VALOR[b[0]] || E.PESO[a] - E.PESO[b];
    const byValDesc = (a, b) => E.VALOR[b[0]] - E.VALOR[a[0]] || E.PESO[b] - E.PESO[a];

    const iAmAttack = vista.eu === vista.apostador || vista.eu === vista.knownPartner;
    const isAlly = (s) => {
      if (s === vista.eu) return true;
      if (iAmAttack) return s === vista.apostador || (vista.knownPartner && s === vista.knownPartner);
      // Como defensor: quem NÃO é o apostador nem o parceiro revelado é provavelmente aliado
      if (s === vista.apostador) return false;
      if (vista.partnerRevealed && s === vista.knownPartner) return false;
      return true;
    };

    // 1. Saída
    if (mesa.length === 0) {
      if (vista.eu === vista.apostador) {
        // Apostador puxa trunfo para arrancar trunfos ou encontrar o parceiro se tiver boa força
        const trunfos = legais.filter((c) => c[1] === tr);
        if (trunfos.length >= 3) return trunfos.sort(byValDesc)[0];
      }
      const asesNaoTr = legais.filter((c) => c[0] === "A" && c[1] !== tr);
      if (asesNaoTr.length) return asesNaoTr[0];
      const zeros = legais.filter((c) => c[1] !== tr && E.VALOR[c[0]] === 0);
      if (zeros.length) return zeros.sort(byValAsc)[0];
      return legais.slice().sort(byValAsc)[0];
    }

    // 2. Meio / Fim da vaza (5 cartas)
    const curWinner = E.ganhar(mesa, tr);
    const allyWinning = isAlly(curWinner);
    const trickPts = mesa.reduce((s, p) => s + E.VALOR[p.card[0]], 0);
    const isLast = mesa.length === 4;
    const winCard = mesa.find((p) => p.seat === curWinner).card;
    const safeAlly = allyWinning && (isLast || winCard[0] === "A" || (winCard[1] === tr && (winCard[0] === "7" || winCard[0] === "K")));

    if (safeAlly) {
      const naoTr = legais.filter((c) => c[1] !== tr);
      if (naoTr.length) return naoTr.sort(byValDesc)[0];
      return legais.slice().sort(byValDesc)[0];
    }

    const winners = legais.filter((c) => E.ganhar(mesa.concat({ seat: vista.eu, card: c }), tr) === vista.eu);
    if (winners.length) {
      const leadSuit = mesa[0].card[1];
      const sameSuitWins = winners.filter((c) => c[1] === leadSuit);
      if (sameSuitWins.length) {
        return trickPts >= 10 || isLast
          ? sameSuitWins.sort(byValDesc)[0]
          : sameSuitWins.sort(byValAsc)[0];
      }
      if (trickPts >= 10 || (isLast && trickPts >= 4) || (!allyWinning && trickPts >= 6)) {
        return winners.sort(byValAsc)[0];
      }
    }

    const naoTr = legais.filter((c) => c[1] !== tr);
    if (naoTr.length) return naoTr.sort(byValAsc)[0];
    return legais.slice().sort(byValAsc)[0];
  }

  function decidePlay(botType, vista) {
    return jogarCarta(vista);
  }

  global.SuecaBots = {
    BOT_NAME_BANK,
    BOT_CATALOG,
    PERFIS,
    botStyleLabel,
    formatBotName,
    pickBotName,
    avaliar,
    planos,
    escolherTrunfo,
    escolherDescartes,
    licitarFixo,
    jogarCarta,
    extrairFeatures,
    distribuicaoNormalDiscreta,
    probCumprirDeTv,
    decideBid,
    decideRaise,
    decideTrump,
    decideExchange,
    decidePlay,
    decidePlay2v2,
    decideCallItaliana,
    decideBidItaliana,
    decidePlayItaliana,
    avaliarJogadasCarta,
    pontuarDescartes,
    analisarLeilao,
    analisarSubida,
    probabilidadesMarcador,
  };
})(window);
