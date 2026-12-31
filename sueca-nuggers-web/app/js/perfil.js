/* Sueca Nuggers — Perfil dos outros jogadores da mesa: conquistas, pedido de amizade, silenciar e tirar da mesa.
 * Os perfis e os pedidos chegam por net.js, cifrados com a chave da sala. */
(function (global) {
  "use strict";

  const T = global.SuecaI18n.T;
  const U = global.SuecaUI;
  const F = global.SuecaAmigos;
  const K = global.SuecaConta;
  const $ = (id) => document.getElementById(id);

  let seat = ""; // perfil aberto
  let asked = {}; // seat -> nome de quem já recebeu um pedido meu nesta sala
  let incoming = {}; // seat -> { name, code } de quem me pediu amizade
  let friend = false; // a pessoa do perfil aberto já é minha amiga

  const nameOf = (s) => U.state().seats[s].name;
  const isOpen = () => !$("modal-perfil").classList.contains("hidden");

  function close() {
    $("modal-perfil").classList.add("hidden");
    seat = "";
  }

  function friendHtml(profile) {
    const note = (text) => '<p class="conta-note">' + text + "</p>";
    const mine = K.current();
    const request = incoming[seat];
    if (!mine) return note(T("Para pedires amizade, entra primeiro na tua conta."));
    if (friend) return note(T("Já são amigos."));
    if (request && request.name === nameOf(seat) && (mine.requests || []).some((r) => r.code === request.code)) {
      return '<button type="button" class="btn-primary" data-act="accept">' + T("Aceitar amizade") + "</button>";
    }
    if (!profile || !profile.acc) return note(T("Esta pessoa está a jogar sem conta."));
    const sent = asked[seat] === nameOf(seat);
    return '<button type="button" class="btn-primary" data-act="ask"' + (sent ? " disabled" : "") + ">" + (sent ? T("Pedido enviado") : T("Pedir amizade")) + "</button>";
  }

  function render() {
    const state = U.state();
    const profile = U.profileOf(seat);
    const muted = U.isMuted(seat);
    if (U.styledSeat) $("perfil-title").innerHTML = U.styledSeat(state, seat);
    else $("perfil-title").textContent = nameOf(seat);
    let html =
      '<div class="perfil-actions">' + friendHtml(profile) +
        '<button type="button" class="btn-secondary" data-act="mute" aria-pressed="' + muted + '">' + (muted ? T("Deixar de silenciar") : T("Silenciar")) + "</button>" +
        (state.mode === "ONLINE_HOST" ? '<button type="button" class="btn-ghost" data-kick="' + seat + '">' + T("Tirar da mesa") + "</button>" : "") +
      "</div>";
    if (profile && profile.acc) {
      const got = {};
      for (const id of profile.got) got[id] = true;
      const mine = (K.current() || {}).unlocked || {};
      const tOn = K.tierForElo ? K.tierForElo(profile.eloOnline || 1000) : { icon: "🥉", name: "Bronze", color: "#d98b4c" };
      const titleLine = profile.title && U.titleTagHtml ? '<div class="perfil-title-line">' + U.titleTagHtml(profile.title) + "</div>" : "";
      html +=
        titleLine +
        '<p class="conta-note">' +
          '⚡ ELO Online: <strong style="color:' + tOn.color + '">' + tOn.icon + " " + (profile.eloOnline || 1000) + " (" + T(tOn.name) + ")</strong> · " +
          profile.wins + T(" vitórias em ") + profile.played + T(" partidas") +
        "</p>" +
        K.conquistasList(got, (a, has) => (has && mine[a.id] ? T("Também tens") : ""), null, mine);
    }
    const body = $("perfil-body");
    if (body.dataset.html === html) return;
    body.dataset.html = html;
    body.innerHTML = html;
  }

  /** Vê se já somos amigos sem ninguém mostrar o código: comparam-se marcas que só valem nesta sala. */
  async function checkFriend() {
    const s = seat;
    const profile = U.profileOf(s);
    const mine = K.current();
    let found = false;
    if (profile && profile.tag && mine) {
      for (const f of mine.friends || []) if (f.ok && (await F.tagFor(f.code, U.state().roomCode)) === profile.tag) found = true;
    }
    if (seat !== s || found === friend) return;
    friend = found;
    render();
  }

  function open(s) {
    const state = U.state();
    if (!state || !state.seats[s] || state.seats[s].isBot || s === state.viewerSeat) return;
    seat = s;
    friend = false;
    render();
    $("perfil-body").scrollTop = 0;
    $("modal-perfil").classList.remove("hidden");
    checkFriend();
  }

  /** Abre um cartão de perfil público a partir de uma linha do Ranking (ELO, Título, Frente a Frente e Conquistas). */
  function openPublic(row) {
    if (!row) return;
    seat = "";
    const titleEl = $("perfil-title");
    titleEl.innerHTML = U.renderStyledName
      ? U.renderStyledName(row.display_name, { nameColor: row.name_color, dev: !!row.is_dev })
      : U.escapeHtml(row.display_name);

    const eloOn = Number.isFinite(row.elo_online) ? row.elo_online : 1000;
    const eloPr = Number.isFinite(row.elo_practice) ? row.elo_practice : 1000;
    const pkOn = Number.isFinite(row.elo_peak_online) ? row.elo_peak_online : eloOn;
    const pkPr = Number.isFinite(row.elo_peak_practice) ? row.elo_peak_practice : eloPr;
    const tOn = K.tierForElo ? K.tierForElo(eloOn) : { icon: "🥉", name: "Bronze", color: "#d98b4c" };
    const tPr = K.tierForElo ? K.tierForElo(eloPr) : { icon: "🥉", name: "Bronze", color: "#d98b4c" };

    const titleLine = row.title && U.titleTagHtml ? '<div class="perfil-title-line">' + U.titleTagHtml(row.title) + "</div>" : "";
    const frameCls = row.frame && ["gelo", "chamas", "diamante", "ouro"].includes(row.frame) ? " frame-" + row.frame : "";

    // Frente a frente direto contra mim (se eu tiver conta e já tivermos jogado)
    let h2hHtml = "";
    const mine = K.current ? K.current() : null;
    if (mine && mine.matches && K.computeHeadToHead) {
      const same = (x) => String(x || "").normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
      const targetKey = same(row.display_name);
      if (targetKey && targetKey !== same(mine.name)) {
        const list = K.computeHeadToHead(mine.matches);
        const hit = list.find((r) => !r.isBot && same(r.name) === targetKey);
        if (hit) {
          h2hHtml =
            '<div class="public-h2h-box">' +
              "<strong>⚔️ " + T("Frente a Frente contra ti") + ":</strong> " +
              "<span>" + hit.wins + T("V – ") + hit.losses + T("D") + " (" + hit.rate + "%) · " + hit.played + " " + (hit.played === 1 ? T("partida") : T("partidas")) + "</span>" +
            "</div>";
        }
      }
    }

    const got = {};
    for (const id of Array.isArray(row.unlocked_ids) ? row.unlocked_ids : []) got[id] = true;
    const myUnlocked = (mine && mine.unlocked) || {};

    const xrayHtml = K.computeXRayFromRaw && K.renderXRayHtml
      ? K.renderXRayHtml(K.computeXRayFromRaw(row.xray, row))
      : "";
    const recordsHtml = K.computeRecordsFromRaw && K.renderRecordsHtml
      ? K.renderRecordsHtml(K.computeRecordsFromRaw(row.xray, null))
      : "";

    const body = $("perfil-body");
    body.dataset.html = "";
    body.innerHTML =
      titleLine +
      '<div class="elo-dual-grid' + frameCls + '">' +
        '<div class="elo-card" style="--tier-c:' + tOn.color + '">' +
          '<span class="elo-card-label">⚡ ' + T("ELO Online") + "</span>" +
          '<div class="elo-card-main"><strong>' + eloOn + '</strong><span class="elo-tier-pill">' + tOn.icon + " " + T(tOn.name) + "</span></div>" +
          '<small class="elo-card-peak">🏔️ ' + T("Recorde:") + " " + pkOn + "</small>" +
        "</div>" +
        '<div class="elo-card" style="--tier-c:' + tPr.color + '">' +
          '<span class="elo-card-label">🤖 ' + T("ELO Treino") + "</span>" +
          '<div class="elo-card-main"><strong>' + eloPr + '</strong><span class="elo-tier-pill">' + tPr.icon + " " + T(tPr.name) + "</span></div>" +
          '<small class="elo-card-peak">🏔️ ' + T("Recorde:") + " " + pkPr + "</small>" +
        "</div>" +
      "</div>" +
      xrayHtml +
      recordsHtml +
      '<div class="stat-grid">' +
        '<div class="stat-box"><strong>' + (row.online_wins || 0) + "/" + (row.online_played || 0) + "</strong><span>" + T("Vitórias Online") + "</span></div>" +
        '<div class="stat-box"><strong>' + (row.online_played > 0 ? Number(row.online_win_rate || 0).toFixed(1).replace(/\.0$/, "") + "%" : "—") + "</strong><span>" + T("% Online") + "</span></div>" +
        '<div class="stat-box"><strong>' + (row.total_points || 0) + "</strong><span>" + T("Pontos Totais") + "</span></div>" +
      "</div>" +
      h2hHtml +
      K.conquistasList(got, (a, has) => (has && myUnlocked[a.id] ? T("Também tens") : ""), null, myUnlocked);

    body.scrollTop = 0;
    $("modal-perfil").classList.remove("hidden");
  }

  function refresh() {
    if (!isOpen()) return;
    render();
    checkFriend();
  }

  /** Fecha quando é a minha vez, para não tapar a jogada, e quando a pessoa sai. */
  function onState(prev, state) {
    if (!state || !prev || prev.roomCode !== state.roomCode) {
      asked = {};
      incoming = {};
      close();
      return;
    }
    if (!isOpen()) return;
    const cfg = state.seats[seat];
    const myTurn = state.phase !== "LOBBY" && state.currentTurn === state.viewerSeat && prev.currentTurn !== state.viewerSeat;
    if (cfg.isBot || !cfg.connected || cfg.name !== prev.seats[seat].name || myTurn) close();
  }

  function onFriend(from, body) {
    if (U.isMuted(from) || !U.state()) return;
    const code = F.receive(Object.assign({}, body, { name: nameOf(from) }));
    if (!code) return;
    const again = incoming[from] && incoming[from].code === code;
    incoming[from] = { name: nameOf(from), code };
    if (!again) U.showToast(nameOf(from) + T(" quer ser teu amigo. Carrega no nome para aceitar."));
    refresh();
  }

  async function act(kind) {
    const s = seat;
    const name = nameOf(s);
    if (kind === "mute") {
      U.setMuted(s, !U.isMuted(s));
      render();
    } else if (kind === "ask") {
      await K.ensureCode();
      if (!(await U.sendFriend(s, F.ask()))) {
        U.showToast(T("O pedido não foi enviado. Tenta outra vez."), true);
        return;
      }
      asked[s] = name;
      refresh();
    } else if (kind === "accept") {
      const { code } = incoming[s];
      await K.ensureCode();
      F.accept(code);
      delete incoming[s];
      friend = true;
      U.showToast(T("Tu e ") + name + T(" já são amigos!"));
      if (seat === s) render();
    }
  }

  document.addEventListener("click", (e) => {
    const link = e.target.closest("[data-profile]");
    const kick = e.target.closest("[data-kick]");
    const button = e.target.closest("#perfil-body [data-act]");
    if (link) open(link.dataset.profile);
    else if (button) act(button.dataset.act);
    else if (kick) {
      const s = kick.dataset.kick;
      if (!confirm(T("Tirar esta pessoa da mesa? Não vai poder voltar a esta sala.") + " (" + nameOf(s) + ")")) return;
      U.removePlayer(s);
      close();
    } else if (e.target.id === "modal-perfil" || e.target.closest("#btn-close-perfil")) close();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });

  global.SuecaPerfil = { onState, refresh, onFriend, openPublic };
})(window);
