/* Sueca Nuggers — Janela "Personalizar": mesa, baralho, música e som. Cada jogador vê as suas escolhas. */
(function (global) {
  "use strict";

  const I = global.SuecaI18n;
  const T = I.T;

  const L = global.SuecaLook;
  const A = global.SuecaAudio;
  const $ = (id) => document.getElementById(id);

  function tableThumb(patternId, colorId) {
    const cv = document.createElement("canvas");
    cv.width = 32;
    cv.height = 22;
    L.paintTable(cv.getContext("2d"), cv.width, cv.height, patternId, colorId, 20, 2.4);
    return "url(" + cv.toDataURL() + ")";
  }

  /** Fila de botões de escolha. thumb(id) devolve o CSS background da miniatura (ou null). */
  function choiceRow(label, pref, options, thumb, shape) {
    const P = global.SuecaPasse;
    const buttons = Object.keys(options).filter((id) => {
      if (options[id].secret && !L.prefs[options[id].secret]) return false;
      if (options[id].pass && !(P && P.isUnlocked && P.isUnlocked(pref, id))) return false;
      return true;
    }).map((id) => {
      const active = L.prefs[pref] === id;
      const bg = thumb && thumb(id);
      return (
        '<button type="button" class="opt-btn' + (active ? " active" : "") + '" aria-pressed="' + active +
          '" data-pref="' + pref + '" data-value="' + id + '">' +
          (bg ? '<span class="opt-thumb ' + (shape || "") + "\" style='background-image:" + bg + "'></span>" : "") +
          "<span>" + T(options[id].name) + "</span>" +
        "</button>"
      );
    }).join("");
    return '<div class="opt-group"><div class="field-label">' + label + '</div><div class="opt-row">' + buttons + "</div></div>";
  }

  function flat(color) {
    return "linear-gradient(" + color + "," + color + ")";
  }

  function toggleRow(pref, label, hint) {
    return (
      '<label class="check-row"><input type="checkbox" data-check="' + pref + '"' + (L.prefs[pref] ? " checked" : "") + " />" +
      "<span><strong>" + label + "</strong><small>" + hint + "</small></span></label>"
    );
  }

  function volumeRow(pref, label) {
    const v = Math.round(L.prefs[pref] * 100);
    return (
      '<label class="volume-row"><span>' + label + '</span><input type="range" min="0" max="100" step="5" value="' + v +
      '" data-volume="' + pref + '" /><output>' + v + "%</output></label>"
    );
  }

  function render() {
    const card = global.SuecaUI.buildCardHtml;
    const p = L.prefs;
    const K = global.SuecaConta;
    const C = global.SuecaConquistas;
    const acc = K && K.current ? K.current() : null;
    const isDev = !!(K && K.isDev && K.isDev());
    const equippedTitle = (K && K.currentTitle && K.currentTitle()) || "";
    const equippedFrame = (K && K.currentFrame && K.currentFrame()) || "";
    const P = global.SuecaPasse;
    const sampleName = ($("input-player-name") && $("input-player-name").value.trim()) || T("Jogador");
    const styledSample = global.SuecaUI.renderStyledName
      ? global.SuecaUI.renderStyledName(sampleName, { nameColor: p.nameColor, dev: isDev, forceSpan: true })
      : global.SuecaUI.escapeHtml(sampleName);
    const titlePreviewHtml = equippedTitle
      ? '<div class="title-preview">' + global.SuecaUI.titleTagHtml(equippedTitle) + "</div>"
      : "";

    let titlePickerHtml = "";
    if (C && C.unlockedTitles) {
      const unlocked = acc ? C.unlockedTitles(acc.unlocked, isDev, acc) : [];
      const totalTitles = C.TITLES ? C.TITLES.filter((t) => !t.devOnly || isDev).length : unlocked.length;
      if (!acc) {
        titlePickerHtml =
          '<div class="opt-group"><div class="field-label">' + T("Título de Maestria") + "</div>" +
          '<p class="conta-note">' + T("Entra na tua Conta para desbloquear e equipar títulos de conquistas (estilo Brawl Stars)!") + "</p></div>";
      } else {
        const btns =
          '<button type="button" class="opt-btn' + (!equippedTitle ? " active" : "") + '" aria-pressed="' + (!equippedTitle) + '" data-title=""><span>' + T("Sem título") + "</span></button>" +
          unlocked.map((t) => {
            const on = equippedTitle === t.label;
            return '<button type="button" class="opt-btn' + (on ? " active" : "") + '" aria-pressed="' + on + '" data-title="' + global.SuecaUI.escapeHtml(t.label) + '"><span>«' + global.SuecaUI.escapeHtml(T(t.label)) + "»</span></button>";
          }).join("");
        titlePickerHtml =
          '<div class="opt-group"><div class="field-label">' + T("Título de Maestria") + " (" + unlocked.length + "/" + totalTitles + ")</div>" +
          '<div class="opt-row">' + btns + "</div>" +
          (unlocked.length < totalTitles ? '<p class="conta-note">' + T("Ganha conquistas ou avança no Nugger Pass para desbloquear mais títulos!") + "</p>" : "") +
          "</div>";
      }
    }

    let framePickerHtml = "";
    if (P && P.unlockedFrames && acc) {
      const frames = P.unlockedFrames(acc);
      if (frames.length > 0) {
        const fBtns =
          '<button type="button" class="opt-btn' + (!equippedFrame ? " active" : "") + '" aria-pressed="' + (!equippedFrame) + '" data-frame=""><span>' + T("Sem moldura") + "</span></button>" +
          frames.map((f) => {
            const on = equippedFrame === f.id;
            return '<button type="button" class="opt-btn' + (on ? " active" : "") + '" aria-pressed="' + on + '" data-frame="' + f.id + '"><span>' + f.icon + " " + T(f.name) + "</span></button>";
          }).join("");
        framePickerHtml =
          '<div class="opt-group"><div class="field-label">' + T("Moldura (Nugger Pass)") + '</div><div class="opt-row">' + fBtns + "</div></div>";
      }
    }

    $("customize-preview").innerHTML =
      '<div class="pcard preview-back"></div>' +
      ["KC", "QO", "JE", "7P"].map((c) => card(c, {})).join("");

    $("customize-body").innerHTML =
      T("<h4>Nome</h4>") +
      '<div class="name-preview-card' + (equippedFrame ? " frame-" + equippedFrame : "") + '">' +
        '<div><div class="name-preview-sample">' + styledSample + "</div>" + titlePreviewHtml + "</div>" +
        '<span class="name-preview-hint' + (isDev ? " dev-on" : "") + '">' +
          (isDev
            ? T("✨ Criador verificado: tag DEV dourada + cor metalizada ativa!")
            : T("Estilo Brawl Stars — todos na mesa e no chat veem a tua cor.")) +
        "</span>" +
      "</div>" +
      choiceRow(T("Cor do nome"), "nameColor", L.NAME_COLORS, (id) => flat(L.NAME_COLORS[id].hex), "name-swatch") +
      titlePickerHtml +
      framePickerHtml +
      T("<h4>Mesa</h4>") +
      choiceRow(T("Cor"), "tableColor", L.TABLE_COLORS, (id) => tableThumb(p.tablePattern, id)) +
      choiceRow(T("Padrão"), "tablePattern", L.TABLE_PATTERNS, (id) => tableThumb(id, p.tableColor)) +
      toggleRow("crt", T("Efeito de ecrã antigo"), T("Linhas de televisão por cima do jogo")) +
      T("<h4>Baralho</h4>") +
      choiceRow(T("Cor do verso"), "backColor", L.BACK_COLORS, (id) => "url(" + L.drawBack(p.backPattern, id) + ")", "back") +
      choiceRow(T("Desenho do verso"), "backPattern", L.BACK_PATTERNS, (id) => "url(" + L.drawBack(id, p.backColor) + ")", "back") +
      (p.brawl
        ? choiceRow(T("Figuras"), "figures", L.FIGURE_SETS) +
          T('<p class="conta-note">Baralho Brawl: arte de fãs, sem ligação à Supercell nem aprovação dela.</p>')
        : "") +
      choiceRow(T("Papel das cartas"), "paper", L.PAPERS, (id) => flat(L.PAPERS[id].bg)) +
      choiceRow(T("Estilo Holográfico"), "holoStyle", L.HOLO_STYLES, (id) => flat(L.HOLO_STYLES[id].hex), "name-swatch") +
      toggleRow("holoAll", T("Holográfico em todas as cartas"), T("Desligado = só nos Ases e 7s (Biscas); Ligado = baralho inteiro")) +
      choiceRow(T("Efeito ao ganhar vaza"), "trickFx", L.TRICK_FX) +
      choiceRow(T("Ordenação da mão"), "handSort", L.HAND_SORTS) +
      toggleRow("fourColors", T("Naipes com 4 cores"), T("Ouros a azul e Paus a verde, para não confundir")) +
      T("<h4>Som</h4>") +
      choiceRow(T("Música"), "track", A.TRACKS) +
      choiceRow(T("Som ao cortar Ás / 7"), "cutSound", L.CUT_SOUNDS) +
      volumeRow("music", T("Volume da música")) +
      volumeRow("sfx", T("Volume dos efeitos")) +
      toggleRow("memeSfx", T("Sons de meme (Bullseye / Unlucky)"), T("Airhorn no Bullseye e trompete triste quando a Unlucky Card trai")) +
      toggleRow("turnVibrate", T("Alerta e vibração na tua vez"), T("Toque mais nítido + vibração curta no telemóvel quando chega o teu turno")) +
      '<div class="opt-row" style="margin-top:6px">' +
        T('<button type="button" class="btn-secondary" id="btn-test-lucky">Ouvir a Lucky Card</button>') +
        T('<button type="button" class="btn-secondary" id="btn-test-airhorn">📣 Airhorn</button>') +
        T('<button type="button" class="btn-secondary" id="btn-test-trombone">🎺 Trompete Triste</button>') +
      "</div>";
  }

  function open() {
    $("modal-sheet").classList.add("hidden");
    render();
    $("modal-customize").classList.remove("hidden");
  }

  function close() {
    $("modal-customize").classList.add("hidden");
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("btn-home-customize").addEventListener("click", open);
    $("btn-table-customize").addEventListener("click", open);
    $("btn-close-customize").addEventListener("click", close);
    $("modal-customize").addEventListener("click", (e) => {
      if (e.target === $("modal-customize")) close();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") close();
    });

    // Segredos: 5 cliques seguidos nos nomes dos criadores dão o baralho Brawl, 20 dão o nugget dourado.
    // A janela só abre quando a pessoa para de clicar, para não tapar os nomes a quem vai a caminho dos 20.
    let clicks = 0;
    let lastClick = 0;
    let openTimer = null;
    const celebrate = (text) => {
      global.SuecaUI.showToast(text);
      A.sfx.slam();
      setTimeout(() => A.sfx.verdict(true, true), 350);
      global.SuecaConta.foundSecret();
    };
    $("creators").addEventListener("click", (e) => {
      if (!e.target.closest("b")) return;
      const now = Date.now();
      clicks = now - lastClick < 1500 ? clicks + 1 : 1;
      lastClick = now;
      clearTimeout(openTimer);
      if (clicks < 5) return;
      if (clicks === 5 && !L.prefs.brawl) {
        L.setPref("brawl", true);
        L.setPref("figures", "brawl");
        L.setPref("backPattern", "estrela");
        celebrate(T("Baralho secreto desbloqueado: Brawl!"));
      }
      if (clicks < 20) {
        openTimer = setTimeout(() => { clicks = 0; open(); }, 1500);
        return;
      }
      clicks = 0;
      if (!L.prefs.nugger) {
        L.setPref("nugger", true);
        L.setPref("backPattern", "dourado");
        celebrate(T("Verso e fala secretos desbloqueados: NUGGER! 🍗"));
      }
      open();
    });

    const body = $("customize-body");
    body.addEventListener("click", (e) => {
      const titleBtn = e.target.closest("[data-title]");
      if (titleBtn) {
        if (global.SuecaConta && global.SuecaConta.setTitle) {
          global.SuecaConta.setTitle(titleBtn.dataset.title || "");
        }
        render();
        return;
      }
      const frameBtn = e.target.closest("[data-frame]");
      if (frameBtn) {
        if (global.SuecaConta && global.SuecaConta.setFrame) {
          global.SuecaConta.setFrame(frameBtn.dataset.frame || "");
        }
        render();
        return;
      }
      const btn = e.target.closest("[data-pref]");
      if (btn) {
        const { pref, value } = btn.dataset;
        L.setPref(pref, value);
        if (pref === "figures" || pref === "holoStyle" || pref === "handSort") global.SuecaUI.redrawCards();
        if (pref === "cutSound" && value !== "nenhum") A.sfx.cutMeme(value);
        if (pref === "trickFx" && global.SuecaUI.shareProfile) global.SuecaUI.shareProfile();
        if (pref === "nameColor") {
          if (global.SuecaConta && global.SuecaConta.setNameColor) global.SuecaConta.setNameColor(value);
          if (global.SuecaUI.refreshActiveView) global.SuecaUI.refreshActiveView();
        }
        render();
        body.querySelector('[data-pref="' + pref + '"][data-value="' + value + '"]').focus({ preventScroll: true });
      } else if (e.target.id === "btn-test-lucky") {
        A.sfx.slam();
        setTimeout(() => A.sfx.verdict(true, false), 350);
      } else if (e.target.id === "btn-test-airhorn") {
        A.sfx.airhorn();
      } else if (e.target.id === "btn-test-trombone") {
        A.sfx.sadTrombone();
      }
    });
    body.addEventListener("input", (e) => {
      const pref = e.target.dataset.volume;
      if (!pref) return;
      L.setPref(pref, Number(e.target.value) / 100);
      e.target.nextElementSibling.textContent = e.target.value + "%";
      A.syncVolumes();
    });
    body.addEventListener("change", (e) => {
      if (e.target.dataset.check) {
        L.setPref(e.target.dataset.check, e.target.checked);
        if (e.target.dataset.check === "holoAll" && global.SuecaUI.redrawCards) global.SuecaUI.redrawCards();
        A.sfx.select(e.target.checked);
      } else if (e.target.dataset.volume === "sfx") {
        A.sfx.trickWon();
      }
    });
  });

  global.SuecaCustomize = { open, close };
})(window);
