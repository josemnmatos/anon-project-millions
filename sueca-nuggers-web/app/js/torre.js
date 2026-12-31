/* Sueca Nuggers — Modo "Torre dos Bosses" (5 Andares Solo contra Bosses + XP Nugger Pass & Título Exclusivo) */
(function (global) {
  "use strict";

  const I = global.SuecaI18n;
  const T = I ? I.T : (s) => s;
  const $ = (id) => document.getElementById(id);
  const LOCAL_KEY = "sueca_nuggers_tower_v1";

  const FLOORS = [
    {
      num: 1,
      icon: "🐐",
      name: "O Portão do Zaidu",
      diff: "Normal",
      botB: "HA-B",
      botC: "HA-C",
      bossBName: "Zaidu (Boss)",
      bossCName: "McQueen (Boss)",
      meta: 5,
      fast: true,
      arcade: false,
      fixedArcadeMod: null,
      handicap: 0,
      xp: 20,
      desc: "Partida rápida até aos 5 pts para aquecer os motores.",
    },
    {
      num: 2,
      icon: "🔥",
      name: "Arena do Caos",
      diff: "Médio",
      botB: "HA-A",
      botC: "HA-B",
      bossBName: "El Primo (Boss)",
      bossCName: "Shrek (Boss)",
      meta: 5,
      fast: true,
      arcade: true,
      fixedArcadeMod: null,
      handicap: 0,
      xp: 30,
      desc: "Modo Arcade ligado! Cada ronda traz um modificador surpresa.",
    },
    {
      num: 3,
      icon: "🚫",
      name: "Muralha Sem Trunfo",
      diff: "Difícil",
      botB: "HA-DAG",
      botC: "HA-P2-DAG",
      bossBName: "Trubin (Boss)",
      bossCName: "Gandalf (Boss)",
      meta: 5,
      fast: false,
      arcade: false,
      fixedArcadeMod: "NO_TRUMP",
      handicap: 0,
      xp: 40,
      desc: "Sem Trunfo em todas as rondas (+1 pt extra se cumprires)!",
    },
    {
      num: 4,
      icon: "💎",
      name: "Desafio do Grande Mestre",
      diff: "Muito Difícil",
      botB: "HA-P2-DAG",
      botC: "HA-P2-DAG",
      bossBName: "Magnus Carlsen (Boss)",
      bossCName: "Mr Beast (Boss)",
      meta: 7,
      fast: false,
      arcade: false,
      fixedArcadeMod: null,
      handicap: 2,
      xp: 55,
      desc: "2 Mestres que já arrancam com 2 pontos de avanço! Meta: 7 pts.",
    },
    {
      num: 5,
      icon: "👑",
      name: "Trono dos Criadores",
      diff: "Lendário",
      botB: "HA-P2-DAG",
      botC: "HA-P2-DAG",
      bossBName: "BOSS Zemi (Mestre)",
      bossCName: "BOSS Jicardo (Mestre)",
      meta: 10,
      fast: false,
      arcade: true,
      fixedArcadeMod: null,
      handicap: 3,
      xp: 100,
      title: "Matador de Bosses",
      desc: "Os Criadores começam a ganhar 3–0 + Modo Arcade! Limpar dá +100 XP e o título «Matador de Bosses».",
    },
  ];

  function readLocalCleared() {
    try {
      const arr = JSON.parse(localStorage.getItem(LOCAL_KEY) || "[]");
      return Array.isArray(arr) ? arr.filter((n) => Number.isInteger(n) && n >= 1 && n <= FLOORS.length) : [];
    } catch (_) {
      return [];
    }
  }

  function writeLocalCleared(list) {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(list)); } catch (_) {}
  }

  function clearedFloors(acc) {
    const a = acc || (global.SuecaConta && global.SuecaConta.current ? global.SuecaConta.current() : null);
    const accList = a && Array.isArray(a.towerCleared) ? a.towerCleared : [];
    const merged = new Set(readLocalCleared().concat(accList));
    return [...merged].filter((n) => Number.isInteger(n) && n >= 1 && n <= FLOORS.length).sort((x, y) => x - y);
  }

  function isFloorUnlocked(num, acc) {
    if (num <= 1) return true;
    return clearedFloors(acc).includes(num - 1);
  }

  function personalizeFloor(floor, playerName) {
    const copy = Object.assign({}, floor);
    if (floor.num === 5) {
      const clean = String(playerName || "").trim().toLowerCase();
      if (clean === "zemi") copy.bossBName = "BOSS Vasco (Mestre)";
      else if (clean === "jicardo") copy.bossCName = "BOSS Vasco (Mestre)";
    }
    return copy;
  }

  function onMatchEnd(state) {
    if (!state || state.phase !== "MATCH_END" || !state.towerFloor) return null;
    const fNum = state.towerFloor.num;
    const floor = FLOORS.find((f) => f.num === fNum);
    if (!floor) return null;
    const won = Array.isArray(state.winners) && state.winners.includes("A");
    if (!won) {
      return { won: false, floor, firstClear: false, xp: 0, nextFloor: null };
    }

    const before = clearedFloors();
    const firstClear = !before.includes(fNum);
    const nextList = [...new Set(before.concat([fNum]))].sort((x, y) => x - y);
    writeLocalCleared(nextList);

    const K = global.SuecaConta;
    let xpGranted = 0;
    if (K && K.updateQuests && K.current && K.current()) {
      K.updateQuests((acc) => {
        acc.towerCleared = [...new Set((Array.isArray(acc.towerCleared) ? acc.towerCleared : []).concat(nextList))].sort((x, y) => x - y);
        acc.questClaims = acc.questClaims && typeof acc.questClaims === "object" ? acc.questClaims : {};
        const key = "tower:floor_" + fNum;
        if (!acc.questClaims[key]) {
          acc.questClaims[key] = floor.xp;
          xpGranted = floor.xp;
        }
      });
      if (global.SuecaPasse && global.SuecaPasse.renderButton) global.SuecaPasse.renderButton();
    } else if (firstClear) {
      xpGranted = floor.xp;
    }

    const nextFloor = FLOORS.find((f) => f.num === fNum + 1) || null;
    renderButton();
    return {
      won: true,
      floor,
      firstClear,
      xp: xpGranted,
      title: floor.title || "",
      nextFloor,
    };
  }

  function startFloor(num) {
    const floor = FLOORS.find((f) => f.num === num);
    if (!floor || !isFloorUnlocked(num)) return false;
    const U = global.SuecaUI;
    if (!U || !U.startBossFloor) return false;
    const nameInput = $("input-player-name");
    const playerName = (nameInput && nameInput.value.trim()) || T("Tu");
    close();
    U.startBossFloor(personalizeFloor(floor, playerName));
    return true;
  }

  function renderButton() {
    const btn = $("btn-home-torre");
    if (!btn) return;
    const n = clearedFloors().length;
    btn.textContent = "🐉 " + T("Torre") + (n > 0 ? " (" + n + "/5)" : "");
  }

  function render() {
    const body = $("torre-body");
    if (!body) return;
    const U = global.SuecaUI;
    const esc = U ? U.escapeHtml : (s) => String(s);
    const cleared = clearedFloors();
    const pct = Math.round((100 * cleared.length) / FLOORS.length);
    const nameInput = $("input-player-name");
    const pName = (nameInput && nameInput.value.trim()) || "";

    const heroHtml =
      '<div class="pass-hero torre-hero">' +
        '<div class="pass-hero-top">' +
          '<div><strong class="pass-lvl">🐉 ' + T("Torre dos Bosses") + " (" + cleared.length + "/5)</strong>" +
          '<small class="pass-xp-note">' +
            (cleared.length === 5
              ? "👑 " + T("Conquistaste todos os 5 andares! Título «Matador de Bosses» desbloqueado!")
              : T("Derrota os 5 andares seguidos contra Bosses especiais para ganhar +245 XP e um título exclusivo!")) +
          "</small></div>" +
        "</div>" +
        '<div class="win-bar pass-bar"><i style="width:' + pct + '%"></i></div>' +
      "</div>";

    const listHtml = FLOORS.map((raw) => {
      const f = personalizeFloor(raw, pName);
      const done = cleared.includes(f.num);
      const open = isFloorUnlocked(f.num);
      const cls = done ? "claimed" : open ? "ready" : "locked";
      const modTag = f.fixedArcadeMod
        ? '<span class="torre-tag">🚫 ' + T("Sem Trunfo") + "</span>"
        : f.arcade
        ? '<span class="torre-tag">🎲 ' + T("Arcade") + "</span>"
        : "";
      const handiTag = f.handicap
        ? '<span class="torre-tag danger">⚠️ Bosses +' + f.handicap + " pts</span>"
        : "";
      const titleTag = f.title
        ? '<span class="torre-tag gold">🏅 «' + esc(T(f.title)) + "»</span>"
        : "";
      return (
        '<li class="torre-floor ' + cls + '">' +
          '<div class="torre-num"><span>' + f.icon + "</span><b>" + T("Andar ") + f.num + "</b><small>" + esc(T(f.diff)) + "</small></div>" +
          '<div class="torre-info">' +
            '<div class="torre-title-row"><strong>' + esc(T(f.name)) + '</strong><span class="quest-xp-pill">+' + f.xp + " XP</span></div>" +
            '<small class="torre-vs">⚔️ ' + esc(f.bossBName) + " &amp; " + esc(f.bossCName) + " · " + T("Meta:") + " " + f.meta + " pts</small>" +
            '<p class="torre-desc">' + esc(T(f.desc)) + "</p>" +
            '<div class="torre-tags">' + modTag + handiTag + titleTag + "</div>" +
          "</div>" +
          '<div class="torre-action">' +
            (open
              ? '<button type="button" class="' + (done ? "btn-secondary" : "btn-primary") + ' btn-sm" data-tower-start="' + f.num + '">' + (done ? "↻ " + T("Rejogar") : "⚔️ " + T("Lutar")) + "</button>"
              : '<span class="pass-status-tag">🔒 ' + T("Andar ") + (f.num - 1) + "</span>") +
            (done ? '<span class="pass-status-tag ok">✓ ' + T("Vencido") + "</span>" : "") +
          "</div>" +
        "</li>"
      );
    }).join("");

    body.innerHTML = heroHtml + '<ol class="torre-list">' + listHtml + "</ol>";
  }

  function open() {
    const modal = $("modal-torre");
    if (!modal) return;
    render();
    modal.classList.remove("hidden");
  }

  function close() {
    const modal = $("modal-torre");
    if (modal) modal.classList.add("hidden");
  }

  document.addEventListener("DOMContentLoaded", () => {
    renderButton();
    const btn = $("btn-home-torre");
    if (btn) btn.addEventListener("click", open);
    const closeBtn = $("btn-close-torre");
    if (closeBtn) closeBtn.addEventListener("click", close);
    const modal = $("modal-torre");
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) close();
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") close();
    });
    const body = $("torre-body");
    if (body) {
      body.addEventListener("click", (e) => {
        const b = e.target.closest("[data-tower-start]");
        if (b) startFloor(Number(b.dataset.towerStart));
      });
    }
  });

  global.SuecaTorre = {
    FLOORS,
    clearedFloors,
    isFloorUnlocked,
    personalizeFloor,
    onMatchEnd,
    startFloor,
    renderButton,
    render,
    open,
    close,
  };
})(window);
