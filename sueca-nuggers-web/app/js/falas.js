/* Sueca Nuggers — Deck de falas: cada jogador escolhe 8 falas e manda-as com um toque ou com as teclas 1 a 8. */
(function (global) {
  "use strict";

  const I = global.SuecaI18n;
  const T = I.T;

  const U = global.SuecaUI;
  const L = global.SuecaLook;
  const A = global.SuecaAudio;
  const $ = (id) => document.getElementById(id);

  const SLOTS = 8;
  const DECK_KEY = "sueca_nuggers_falas_v1";

  // Para juntar falas, basta acrescentar aqui (máximo de 40 caracteres, o limite que passa na rede).
  const CATALOG = [
    { name: "Clássicas", lines: [
      "Boa jogada! 👏", "Ui, bisca! 🔥", "Ai o monte... 😬", "Coragem! 💪", "Que sorte! 🍀", "Bem jogado!",
      "Obrigado!", "Desculpa, parceiro!", "Confia em mim", "Boa defesa! 🛡️", "Bora, bora!", "GG",
    ] },
    { name: "Trashtalk", lines: [
      "Skill issue", "ez 😴", "GG, próximo!", "Chora mais 😭", "Até o bot jogava melhor 🤖", "Já podes desistir",
      "Obrigado pelos pontos 💸", "Quem te ensinou a jogar?", "A minha avó joga melhor 👵", "Volta para o modo treino",
      "Tão previsível 🥱", "Isso foi de propósito?", "Queres que te explique?", "Estás a jogar às escuras?",
      "Pagas tu o jantar 🍗", "Queres um lencinho? 🤧", "Essa mão é lixo 🗑️", "Fica para a próxima, craque",
      "Estou a jogar só com uma mão", "Desinstala",
    ] },
    { name: "Drama", lines: [
      "Que roubo!! 😡", "O monte odeia-me 💀", "Não acredito...", "Eu tinha o Ás...", "Foi sem querer!",
      "Isto está viciado!", "Uff, por pouco!", "Ahh almost", "Preciso de um milagre 🙏", "Estou tramado", "Vou chamar o árbitro",
    ] },
    { name: "Crazy", lines: [
      "FAHHH!!! 🗣️", "HUSS HUSS HUSS", "SIUUUUU!", "NUGGEEEETS 🍗", "É O ZAIDUUU!", "BULLSEYEEE 🎯",
      "LUCKY LUCKY LUCKY 🍀", "KA-CHOW! ⚡", "AAAAAAAAH 😱", "6-7! 6-7!", "BRRR BRRR BRRR", "COCOROCÓÓÓ 🐔",
      "VAMOOOOS!", "Miau.", "LEBRON!!!", "Say wallahi", "BOMBOCLAT", "Bruhh", "What the sigma?", "Emotional damage! 💔",
    ] },
    { name: "Brawl", secret: "brawl", lines: ["EL PRIMOOO! 👑", "HA HA HA, BOBO! 🃏", "Doce derrota 🍬"] },
    { name: "Nugget dourado", secret: "nugger", lines: ["NUGGER! 🍗"] },
    { name: "Nugger Pass", pass: true, lines: [
      "ABSOLUTELY COOKED 🍳", "CHAMEM O VAR! 📺", "NÃO CHORES, LENDÁRIO 👑",
      "DEUS DO LEILÃO! 🔨", "NEM DEU SUOR 🧊", "ESTOU A COZINHAR! 👨‍🍳",
    ] },
  ];

  const DEFAULT_DECK = [
    "Boa jogada! 👏", "Ui, bisca! 🔥", "Skill issue", "Obrigado pelos pontos 💸",
    "Que roubo!! 😡", "O monte odeia-me 💀", "FAHHH!!! 🗣️", "HUSS HUSS HUSS",
  ];

  const known = new Set(CATALOG.flatMap((c) => c.lines));
  let deck = DEFAULT_DECK.slice();
  try {
    const saved = JSON.parse(localStorage.getItem(DECK_KEY));
    if (Array.isArray(saved)) deck = saved.filter((x) => known.has(x)).slice(0, SLOTS);
  } catch (_) {}

  function saveDeck() {
    try { localStorage.setItem(DECK_KEY, JSON.stringify(deck)); } catch (_) {}
  }

  // --- Mandar falas (com travão ao spam) ---

  const LIMIT = 4;
  const WINDOW_MS = 8000;
  let sent = [];

  function send(text) {
    const now = Date.now();
    sent = sent.filter((t) => now - t < WINDOW_MS);
    if (sent.length >= LIMIT) {
      U.showToast(T("Calma, tagarela! Espera ") + Math.ceil((WINDOW_MS - (now - sent[0])) / 1000) + " s.", true);
      return;
    }
    sent.push(now);
    U.sendEmote(text);
  }

  // --- Barra durante o jogo ---

  function renderBar() {
    $("emote-bar").innerHTML =
      '<div class="falas-grid">' +
        deck.map((t, i) =>
          '<button type="button" class="emote-chip" data-slot="' + i + '"><kbd>' + (i + 1) + "</kbd>" + U.escapeHtml(T(t)) + "</button>"
        ).join("") +
      "</div>" +
      T('<button type="button" class="btn-ghost btn-sm" id="btn-edit-falas">Mudar o deck de falas</button>');
  }

  function toggleBar(show) {
    if (show) renderBar();
    $("emote-bar").classList.toggle("hidden", !show);
  }

  // --- Editor ---

  function renderEditor() {
    const slots = [];
    for (let i = 0; i < SLOTS; i++) {
      slots.push(deck[i]
        ? '<button type="button" class="fala-slot" data-remove="' + i + T('" title="Tirar do deck"><kbd>') + (i + 1) + "</kbd><span>" + U.escapeHtml(T(deck[i])) + "</span></button>"
        : '<div class="fala-slot empty"><kbd>' + (i + 1) + T("</kbd><span>vazio</span></div>"));
    }
    $("falas-deck").innerHTML = slots.join("");
    $("falas-count").textContent = deck.length + "/" + SLOTS;

    const P = global.SuecaPasse;
    $("falas-body").innerHTML = CATALOG.filter((c) => !c.secret || L.prefs[c.secret]).map((c) => {
      const visibleLines = c.pass
        ? c.lines.filter((t) => P && P.isUnlocked && P.isUnlocked("fala", t))
        : c.lines;
      if (!visibleLines.length) return "";
      return "<h4>" + T(c.name) + '</h4><div class="opt-row">' +
        visibleLines.map((t) => {
          const on = deck.includes(t);
          return '<button type="button" class="opt-btn' + (on ? " active" : "") + '" aria-pressed="' + on + '" data-fala="' + U.escapeHtml(t) + '"><span>' + U.escapeHtml(T(t)) + "</span></button>";
        }).join("") +
      "</div>";
    }).join("");
  }

  function openEditor() {
    toggleBar(false);
    renderEditor();
    $("modal-falas").classList.remove("hidden");
  }

  function closeEditor() {
    $("modal-falas").classList.add("hidden");
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("btn-home-falas").addEventListener("click", openEditor);
    $("btn-close-falas").addEventListener("click", closeEditor);
    $("modal-falas").addEventListener("click", (e) => {
      if (e.target === $("modal-falas")) closeEditor();
    });
    $("btn-falas-reset").addEventListener("click", () => {
      deck = DEFAULT_DECK.slice();
      saveDeck();
      renderEditor();
    });

    $("falas-deck").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-remove]");
      if (!btn) return;
      deck.splice(Number(btn.dataset.remove), 1);
      saveDeck();
      renderEditor();
    });
    $("falas-body").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-fala]");
      if (!btn) return;
      const text = btn.dataset.fala;
      if (deck.includes(text)) {
        deck = deck.filter((t) => t !== text);
      } else if (deck.length >= SLOTS) {
        U.showToast(T("O deck está cheio. Tira uma fala primeiro."), true);
        return;
      } else {
        deck.push(text);
        A.sfx.emote(text);
      }
      saveDeck();
      const body = $("falas-body");
      const top = body.scrollTop;
      renderEditor();
      body.scrollTop = top;
    });

    // Abrir e fechar a barra; um toque fora fecha-a
    document.addEventListener("click", (e) => {
      const bar = $("emote-bar");
      if (e.target.closest("#btn-emote-toggle, #btn-res-talk")) {
        toggleBar(bar.classList.contains("hidden"));
        return;
      }
      if (e.target.closest("#btn-edit-falas")) {
        openEditor();
        return;
      }
      const chip = e.target.closest("[data-slot]");
      if (chip) send(deck[Number(chip.dataset.slot)]);
      if (chip || !e.target.closest("#emote-bar")) toggleBar(false);
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        toggleBar(false);
        closeEditor();
        return;
      }
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || !U.atTable()) return;
      if (e.target.matches("input:not([type=range]), select, textarea")) return;
      if (document.querySelector(".modal-backdrop:not(.hidden):not(#modal-round-end)")) return;
      const i = Number(e.key) - 1;
      if (Number.isInteger(i) && deck[i]) {
        send(deck[i]);
        toggleBar(false);
      }
    });
  });

  global.SuecaFalas = { CATALOG, SLOTS };
})(window);
