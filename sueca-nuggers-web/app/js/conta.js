/* Sueca Nuggers — Contas locais: nome + palavra-passe, percentagem de vitórias e histórico.
 * Tudo fica no localStorage deste browser (o site não tem servidor). A palavra-passe nunca é guardada:
 * fica só um hash PBKDF2 com sal. Isto separa jogadores no mesmo aparelho; não é segurança a sério. */
(function (global) {
  "use strict";

  const U = global.SuecaUI;
  const E = global.SuecaEngine;
  const C = global.SuecaConquistas;
  const F = global.SuecaAmigos;
  const $ = (id) => document.getElementById(id);

  const ACCOUNTS_KEY = "sueca_nuggers_accounts_v1";
  const SESSION_KEY = "sueca_nuggers_account";
  const ITERATIONS = 150000;
  const MAX_MATCHES = 2000;
  const ROUND_KEY = "sueca_nuggers_round_v1"; // vazas da ronda a decorrer (sobrevive a recarregar a página)
  const TIERS = { 1: "Bronze", 2: "Prata", 3: "Ouro" };

  let creating = false; // formulário: criar conta ou entrar
  let filter = "tudo"; // tudo | online | treino
  let tab = "stats"; // stats | conquistas | amigos
  let invited = {}; // código do amigo -> hora do último convite
  let bannerTimer = null;
  let pending = []; // avisos à espera de a última carta virar: [{ text } ou { conquista }]

  // --- Armazenamento ---

  function readAll() {
    try {
      const data = JSON.parse(localStorage.getItem(ACCOUNTS_KEY));
      if (data && typeof data === "object") return data;
    } catch (_) {}
    return {};
  }

  function writeAll(data) {
    try {
      localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(data));
      return true;
    } catch (_) {
      return false;
    }
  }

  function keyOf(name) {
    return "u:" + name.trim().toLowerCase();
  }

  function currentKey() {
    try { return localStorage.getItem(SESSION_KEY) || ""; } catch (_) { return ""; }
  }

  function current() {
    return readAll()[currentKey()] || null;
  }

  function update(change) {
    const all = readAll();
    const acc = all[currentKey()];
    if (!acc) return false;
    change(acc);
    return writeAll(all);
  }

  function setCurrent(key) {
    try {
      if (key) localStorage.setItem(SESSION_KEY, key);
      else localStorage.removeItem(SESSION_KEY);
    } catch (_) {}
    pending = [];
    invited = {};
    closeInvite();
    renderButton();
    F.start();
    unlock(careerIds());
    announce();
  }

  // --- Palavra-passe ---

  const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const fromHex = (hex) => new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));

  async function hashPassword(password, saltHex, iterations) {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: fromHex(saltHex), iterations }, key, 256
    );
    return toHex(new Uint8Array(bits));
  }

  async function submit(name, password) {
    if (!global.crypto || !crypto.subtle) throw new Error("Este browser só permite contas em sites https.");
    const clean = name.trim();
    const key = keyOf(clean);
    const all = readAll();
    if (creating) {
      if (!/^[\p{L}\p{N}_. -]{3,18}$/u.test(clean)) throw new Error("O nome precisa de 3 a 18 letras ou números.");
      if (password.length < 4) throw new Error("A palavra-passe precisa de pelo menos 4 caracteres.");
      if (all[key]) throw new Error("Esse nome já existe neste aparelho.");
      const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
      const hash = await hashPassword(password, salt, ITERATIONS);
      all[key] = { name: clean, salt, hash, iterations: ITERATIONS, created: Date.now(), matches: [] };
      if (!writeAll(all)) throw new Error("O browser não deixou guardar a conta.");
    } else {
      const acc = all[key];
      if (!acc || (await hashPassword(password, acc.salt, acc.iterations)) !== acc.hash) {
        throw new Error("Nome ou palavra-passe errados (as contas são deste aparelho).");
      }
    }
    setCurrent(key);
    const input = $("input-player-name");
    input.value = readAll()[key].name;
    try { localStorage.setItem("sueca_nuggers_name", input.value); } catch (_) {}
  }

  // --- Conquistas ---

  const careerIds = () => (current() ? C.fromCareer(current().matches).concat(global.SuecaLook.prefs.brawl ? "brawl" : []) : []);

  /** Guarda as conquistas novas e põe-nas na fila de avisos. */
  function unlock(ids) {
    const acc = current();
    if (!acc) return;
    const fresh = ids.filter((id) => !(acc.unlocked || {})[id]);
    if (!fresh.length) return;
    update((a) => {
      a.unlocked = a.unlocked || {};
      for (const id of fresh) a.unlocked[id] = Date.now();
    });
    for (const id of fresh) pending.push({ conquista: C.LIST.find((a) => a.id === id) });
  }

  /** Chamado ao descobrir o baralho Brawl. Sem conta aberta, a conquista fica para quando a pessoa entrar. */
  function foundBrawl() {
    unlock(careerIds());
    announce();
  }

  function roundTricks(state) {
    const key = [currentKey(), state.matchId, state.roundNumber, state.viewerSeat].join("|");
    let data = null;
    try { data = JSON.parse(localStorage.getItem(ROUND_KEY)); } catch (_) {}
    return data && data.key === key ? data : { key, tricks: {} };
  }

  /** Chamado a cada estado da mesa. */
  function track(state) {
    if (!current() || !state.viewerSeat) return;
    if (state.phase === "TRICK_END" && state.lastTrick) {
      const data = roundTricks(state);
      if (data.tricks[state.lastTrick.trickNumber]) return;
      data.tricks[state.lastTrick.trickNumber] = state.lastTrick;
      try { localStorage.setItem(ROUND_KEY, JSON.stringify(data)); } catch (_) {}
      unlock(C.fromTrick(state));
      announce();
    } else if ((state.phase === "ROUND_END" || state.phase === "MATCH_END") && state.resolution) {
      unlock(C.fromRound(state, Object.values(roundTricks(state).tricks)));
      if (state.phase === "MATCH_END") {
        recordMatch(state);
        unlock(C.fromMatch(state).concat(careerIds()));
      }
    }
  }

  // --- Registo de partidas ---

  /** Chamado a cada estado de fim de partida; a mesma partida só conta uma vez. */
  function recordMatch(state) {
    const all = readAll();
    const acc = all[currentKey()];
    const me = state.viewerSeat;
    if (!acc || !me || !state.seats[me]) return;
    const id = state.matchId || JSON.stringify([state.roomCode, state.roundHistory]);
    if (acc.matches.some((m) => m.id === id)) return;

    const mine = (state.roundHistory || []).filter((r) => r.apostador === me);
    acc.matches.push({
      id,
      at: Date.now(),
      online: state.mode !== "LOCAL",
      won: state.winners.includes(me),
      score: state.scores[me],
      rivals: E.JOGADORES.filter((s) => s !== me).map((s) => ({ name: state.seats[s].name, score: state.scores[s] })),
      rounds: state.roundNumber,
      bids: mine.length,
      made: mine.filter((r) => r.ganhou).length,
      bullseyes: mine.filter((r) => r.tipo === "Bullseye").length,
      lucky: mine.filter((r) => r.tipo === "Lucky" && r.ganhou).length,
    });
    if (acc.matches.length > MAX_MATCHES) acc.matches.shift();
    pending.push({
      text: writeAll(all)
        ? "Partida guardada, " + acc.name + ". Vitórias: " + summary(acc.matches).rate + "%"
        : "Sem espaço para guardar a partida.",
    });
  }

  /** Só depois de a última carta virar, para não estragar a surpresa. */
  function announce() {
    for (const p of pending) if (!p.conquista) U.showToast(p.text);
    const won = pending.filter((p) => p.conquista).map((p) => p.conquista);
    if (won.length) {
      global.SuecaAudio.sfx.bid(6);
      // Várias de uma vez vão num só aviso, para não taparem o resultado
      U.showToast(won.length === 1
        ? "Conquista: " + won[0].name + " (" + won[0].desc + ")"
        : won.length + " conquistas: " + won.map((a) => a.name).join(", "), false, "conquista");
    }
    pending = [];
  }

  function summary(matches) {
    const sum = (k) => matches.reduce((n, m) => n + (m[k] || 0), 0);
    let best = 0;
    let run = 0;
    for (const m of matches) {
      run = m.won ? run + 1 : 0;
      best = Math.max(best, run);
    }
    const wins = matches.filter((m) => m.won).length;
    const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
    return {
      total: matches.length, wins, losses: matches.length - wins, rate: pct(wins, matches.length), run, best,
      bids: sum("bids"), bidRate: pct(sum("made"), sum("bids")), bullseyes: sum("bullseyes"), lucky: sum("lucky"),
    };
  }

  // --- Janela ---

  function renderButton() {
    const acc = current();
    $("btn-home-conta").textContent = acc ? acc.name : "Conta";
    const friends = $("btn-home-amigos");
    friends.classList.toggle("hidden", !acc);
    if (!acc) return;
    const requests = (acc.requests || []).length;
    const online = (acc.friends || []).filter((f) => f.ok && F.isOnline(f.code)).length;
    friends.textContent = "Amigos" + (requests ? " (" + requests + (requests === 1 ? " pedido)" : " pedidos)") : online ? " (" + online + " online)" : "");
  }

  function renderForm(error) {
    $("conta-title").textContent = creating ? "Criar conta" : "Entrar na conta";
    $("conta-body").innerHTML =
      '<form id="conta-form" class="conta-form">' +
        '<label class="field-label" for="conta-user">Nome de utilizador</label>' +
        '<input id="conta-user" type="text" maxlength="18" autocomplete="username" autocapitalize="none" required />' +
        '<label class="field-label" for="conta-pass">Palavra-passe</label>' +
        '<input id="conta-pass" type="password" maxlength="60" autocomplete="' + (creating ? "new-password" : "current-password") + '" required />' +
        '<p class="conta-error" role="alert">' + U.escapeHtml(error || "") + "</p>" +
        '<button type="submit" class="btn-primary btn-lg">' + (creating ? "Criar conta" : "Entrar") + "</button>" +
        '<button type="button" class="btn-ghost" id="btn-conta-switch">' + (creating ? "Já tenho conta" : "Criar uma conta nova") + "</button>" +
      "</form>" +
      '<p class="conta-note">A conta, as conquistas e os amigos ficam só neste browser, não passam para outros aparelhos. Não uses uma palavra-passe que uses noutros sítios.</p>';
  }

  function statBox(value, label) {
    return '<div class="stat-box"><strong>' + value + "</strong><span>" + label + "</span></div>";
  }

  function statsHtml(acc) {
    const matches = acc.matches.filter((m) => filter === "tudo" || m.online === (filter === "online"));
    const s = summary(matches);
    const date = new Intl.DateTimeFormat("pt-PT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

    const rows = matches.slice(-50).reverse().map((m) =>
      '<li class="' + (m.won ? "won" : "lost") + '">' +
        '<b>' + (m.won ? "V" : "D") + "</b>" +
        '<span class="hist-main"><strong>' + m.score + " pts</strong> contra " +
          m.rivals.map((r) => U.escapeHtml(r.name) + " " + r.score).join(" e ") +
        "<small>" + date.format(new Date(m.at)) + " · " + (m.online ? "Online" : "Treino") + " · " + m.rounds + (m.rounds === 1 ? " ronda" : " rondas") + "</small></span>" +
      "</li>"
    ).join("");

    return (
      '<div class="opt-row conta-filter">' +
        [["tudo", "Tudo"], ["online", "Online"], ["treino", "Treino"]].map(([id, label]) =>
          '<button type="button" class="opt-btn' + (filter === id ? " active" : "") + '" aria-pressed="' + (filter === id) + '" data-filter="' + id + '"><span>' + label + "</span></button>"
        ).join("") +
      "</div>" +
      '<div class="win-rate"><strong>' + (s.total ? s.rate + "%" : "—") + "</strong><span>vitórias<br>" + s.wins + "V · " + s.losses + "D</span>" +
        (s.total ? '<div class="win-bar">' : '<div class="win-bar empty">') + '<i style="width:' + s.rate + '%"></i></div></div>' +
      '<div class="stat-grid">' +
        statBox(s.total, "partidas") +
        statBox(s.run, "vitórias seguidas") +
        statBox(s.best, "melhor série") +
        statBox(s.bids ? s.bidRate + "%" : "—", "apostas cumpridas") +
        statBox(s.bullseyes, "Bullseyes") +
        statBox(s.lucky, "salvo pela Lucky") +
      "</div>" +
      "<h4>Histórico</h4>" +
      (rows ? '<ul class="hist-list">' + rows + "</ul>" : '<p class="conta-note">Ainda sem partidas aqui. Só contam as que chegam ao fim.</p>')
    );
  }

  function conquistasHtml(acc) {
    const got = acc.unlocked || {};
    const progress = C.progress(acc.matches);
    const date = new Intl.DateTimeFormat("pt-PT", { day: "2-digit", month: "2-digit", year: "numeric" });
    const count = C.LIST.filter((a) => got[a.id]).length;
    // Primeiro as ganhas (mais recentes à frente), depois as que faltam, da mais fácil para a mais difícil
    const list = C.LIST.slice().sort((a, b) => (got[b.id] || 0) - (got[a.id] || 0) || a.tier - b.tier);
    return (
      '<div class="win-rate"><strong>' + count + "/" + C.LIST.length + "</strong><span>conquistas</span>" +
        '<div class="win-bar empty"><i style="width:' + Math.round((100 * count) / C.LIST.length) + '%"></i></div></div>' +
      '<ul class="conq-list">' + list.map((a) => {
        const at = got[a.id];
        const value = progress(a);
        const foot = at
          ? "Conseguida a " + date.format(new Date(at))
          : a.goal > 1 ? value + " de " + a.goal : "";
        return '<li class="tier-' + a.tier + (at ? " got" : "") + '">' + global.SuecaLook.nuggetSvg() +
          "<div><strong>" + a.name + " <small>" + TIERS[a.tier] + "</small></strong><span>" + (a.secret && !at ? "Conquista secreta: descobre como se faz" : a.desc) + "</span>" +
          (!at && a.goal > 1 ? '<div class="win-bar empty"><i style="width:' + (100 * value) / a.goal + '%"></i></div>' : "") +
          (foot ? "<em>" + foot + "</em>" : "") + "</div></li>";
      }).join("") + "</ul>"
    );
  }

  function amigosHtml(acc) {
    return (
      '<p class="conta-note">Envia o teu código a um amigo, ou escreve aqui o dele. Quem tiver o código pode ver quando estás online.</p>' +
      '<div class="amigo-code"><strong>' + F.showCode(acc.friendCode) + '</strong><button type="button" class="btn-secondary" id="btn-code-copy">Copiar</button></div>' +
      '<form id="amigo-form" class="amigo-form"><label class="field-label" for="amigo-input">Código do teu amigo</label>' +
        '<div><input id="amigo-input" type="text" maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX" />' +
        '<button type="submit" class="btn-primary">Adicionar</button></div><p class="conta-error" role="alert"></p></form>' +
      '<div id="amigos-list">' + amigosListHtml(acc) + "</div>"
    );
  }

  function agoText(at) {
    const min = Math.round((Date.now() - at) / 60000);
    if (min < 2) return "agora mesmo";
    if (min < 60) return "há " + min + " min";
    if (min < 1440) return "há " + Math.round(min / 60) + " h";
    const days = Math.round(min / 1440);
    return "há " + days + (days === 1 ? " dia" : " dias");
  }

  function amigosListHtml(acc) {
    const requests = acc.requests || [];
    const friends = (acc.friends || []).map((f) => ({ f, on: f.ok && F.isOnline(f.code) }))
      .sort((a, b) => b.on - a.on || b.f.ok - a.f.ok || a.f.name.localeCompare(b.f.name));
    const row = (code, on, name, info, buttons) =>
      '<li><i class="amigo-dot' + (on ? " on" : "") + '"></i><span class="hist-main"><strong>' + U.escapeHtml(name) + "</strong><small>" + U.escapeHtml(info) + "</small></span>" +
        buttons.map(([act, label, cls]) => '<button type="button" class="' + cls + ' btn-sm" data-amigo="' + act + '" data-code="' + code + '">' + label + "</button>").join("") + "</li>";
    return (
      (F.connected() ? "" : '<p class="conta-note">A ligar ao servidor…</p>') +
      (requests.length
        ? "<h4>Pedidos</h4><ul class=\"hist-list\">" + requests.map((r) => row(r.code, false, r.name, "Quer ser teu amigo", [["accept", "Aceitar", "btn-primary"], ["refuse", "Recusar", "btn-ghost"]])).join("") + "</ul>"
        : "") +
      "<h4>Amigos</h4>" +
      (friends.length
        ? '<ul class="hist-list">' + friends.map(({ f, on }) => row(f.code, on, f.name || F.showCode(f.code),
            !f.ok ? "À espera que aceite" : on ? F.activityOf(f.code) || "Online" : f.seen ? "Visto " + agoText(f.seen) : "Offline",
            [["remove", f.ok ? "Remover" : "Cancelar", "btn-ghost"]])).join("") + "</ul>"
        : '<p class="conta-note">Ainda não tens amigos na lista.</p>')
    );
  }

  /** Chamado sempre que muda alguma coisa nos amigos; não mexe no campo onde a pessoa está a escrever. */
  function refreshAmigos() {
    renderButton();
    renderLobbyFriends();
    const list = $("amigos-list");
    const acc = current();
    if (!list || !acc || $("modal-conta").classList.contains("hidden")) return;
    const html = amigosListHtml(acc);
    if (list.dataset.html !== html) {
      list.dataset.html = html;
      list.innerHTML = html;
    }
  }

  /** Amigos online na sala, para o anfitrião convidar. */
  function renderLobbyFriends() {
    const box = $("lobby-friends");
    const acc = current();
    const online = acc && U.openRoom() ? (acc.friends || []).filter((f) => f.ok && F.isOnline(f.code)) : [];
    box.classList.toggle("hidden", !online.length);
    const html = '<span class="field-label">Amigos online</span><ul class="hist-list">' + online.map((f) => {
      const activity = F.activityOf(f.code);
      const busy = /online/.test(activity); // já está noutra sala ou partida online
      const sent = Date.now() - (invited[f.code] || 0) < 15000;
      return '<li><i class="amigo-dot on"></i><span class="hist-main"><strong>' + U.escapeHtml(f.name) + "</strong><small>" + U.escapeHtml(activity) + "</small></span>" +
        '<button type="button" class="btn-primary btn-sm" data-invite="' + f.code + '"' + (busy || sent ? " disabled" : "") + ">" + (busy ? "Ocupado" : sent ? "Convidado" : "Convidar") + "</button></li>";
    }).join("") + "</ul>";
    if (box.dataset.html !== html) {
      box.dataset.html = html;
      box.innerHTML = html;
    }
  }

  function closeInvite() {
    clearTimeout(bannerTimer);
    $("invite-banner").classList.add("hidden");
  }

  function showInvite(name, room) {
    if (/online/.test(U.activity())) return; // não interrompe quem já está numa sala
    const banner = $("invite-banner");
    banner.dataset.room = room;
    banner.innerHTML = "<strong>" + U.escapeHtml(name) + " convidou-te para jogar</strong>" +
      '<div><button type="button" class="btn-primary" data-answer="yes">Entrar</button><button type="button" class="btn-ghost" data-answer="no">Agora não</button></div>';
    if (banner.classList.contains("hidden")) global.SuecaAudio.sfx.myTurn();
    banner.classList.remove("hidden");
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(closeInvite, 60000);
  }

  function renderProfile(acc) {
    if (tab === "amigos" && !acc.friendCode) {
      update((a) => { a.friendCode = F.newCode(); });
      F.start();
      acc = current();
    }
    $("conta-title").textContent = acc.name;
    const pages = { stats: statsHtml, conquistas: conquistasHtml, amigos: amigosHtml };
    $("conta-body").innerHTML =
      '<div class="opt-row conta-filter conta-tabs">' +
        [["stats", "Vitórias"], ["conquistas", "Conquistas"], ["amigos", "Amigos"]].map(([id, label]) =>
          '<button type="button" class="opt-btn' + (tab === id ? " active" : "") + '" aria-pressed="' + (tab === id) + '" data-tab="' + id + '"><span>' + label + "</span></button>"
        ).join("") +
      "</div>" +
      pages[tab](acc) +
      '<div class="conta-actions"><button type="button" class="btn-secondary" id="btn-conta-logout">Sair da conta</button>' +
      '<button type="button" class="btn-ghost" id="btn-conta-delete">Apagar conta</button></div>';
  }

  function render(error) {
    const acc = current();
    if (acc) renderProfile(acc);
    else renderForm(error);
  }

  function close() {
    $("modal-conta").classList.add("hidden");
  }

  document.addEventListener("DOMContentLoaded", () => {
    F.init({
      get: current,
      update,
      activity: U.activity,
      onChange: refreshAmigos,
      onInvite: showInvite,
      notify: (text) => { if (!U.atTable()) U.showToast(text); },
    });
    renderButton();
    unlock(careerIds()); // partidas de versões anteriores também contam
    announce();
    const openOn = (page) => {
      tab = page;
      creating = Object.keys(readAll()).length === 0;
      render();
      $("modal-conta").classList.remove("hidden");
    };
    $("btn-home-conta").addEventListener("click", () => openOn("stats"));
    $("btn-home-amigos").addEventListener("click", () => openOn("amigos"));
    $("lobby-friends").addEventListener("click", (e) => {
      const button = e.target.closest("[data-invite]");
      if (!button || !U.openRoom()) return;
      invited[button.dataset.invite] = Date.now();
      F.invite(button.dataset.invite, U.openRoom());
      renderLobbyFriends();
    });
    $("invite-banner").addEventListener("click", (e) => {
      const button = e.target.closest("[data-answer]");
      if (!button) return;
      closeInvite();
      if (button.dataset.answer === "yes") {
        close();
        U.joinRoom($("invite-banner").dataset.room);
      }
    });
    // Entrar, sair ou mudar de conta noutro separador
    global.addEventListener("storage", (e) => {
      if (e.key !== SESSION_KEY) return;
      F.start();
      renderButton();
    });
    $("btn-close-conta").addEventListener("click", close);
    $("modal-conta").addEventListener("click", (e) => {
      if (e.target === $("modal-conta")) close();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") close();
    });

    const body = $("conta-body");
    body.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (e.target.id === "amigo-form") {
        const input = $("amigo-input");
        const error = e.target.querySelector(".conta-error");
        error.textContent = "";
        try {
          F.add(input.value);
          input.value = "";
          refreshAmigos();
        } catch (err) {
          error.textContent = err.message;
        }
        return;
      }
      const name = $("conta-user").value;
      const button = e.target.querySelector("[type=submit]");
      button.disabled = true;
      try {
        await submit(name, $("conta-pass").value);
        render();
      } catch (err) {
        render(err.message);
        $("conta-user").value = name;
      }
    });
    body.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-filter]");
      const page = e.target.closest("[data-tab]");
      const friend = e.target.closest("[data-amigo]");
      if (page) {
        tab = page.dataset.tab;
        render();
        body.scrollTop = 0;
      } else if (friend) {
        const { amigo, code } = friend.dataset;
        if (amigo === "remove" && !confirm("Tirar esta pessoa da tua lista de amigos?")) return;
        F[amigo](code);
        refreshAmigos();
      } else if (e.target.id === "btn-code-copy") {
        U.copyText(F.showCode(current().friendCode), "Código copiado!");
      } else if (chip) {
        filter = chip.dataset.filter;
        render();
      } else if (e.target.id === "btn-conta-switch") {
        creating = !creating;
        render();
      } else if (e.target.id === "btn-conta-logout") {
        creating = false;
        setCurrent("");
        render();
      } else if (e.target.id === "btn-conta-delete") {
        if (!confirm("Apagar esta conta, com o histórico, as conquistas e os amigos? Não dá para voltar atrás.")) return;
        const all = readAll();
        delete all[currentKey()];
        writeAll(all);
        setCurrent("");
        render();
      }
    });
  });

  global.SuecaConta = { track, announce, foundBrawl, renderLobbyFriends };
})(window);
