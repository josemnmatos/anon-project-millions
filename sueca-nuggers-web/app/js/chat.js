/* Sueca Nuggers — Conversa de texto cifrada (funciona no Lobby E durante toda a partida online).
 * As falas rápidas continuam separadas como pop-ups divertidos por cima das cartas! */
(function (global) {
  "use strict";

  const I = global.SuecaI18n;
  const T = I.T;

  const U = global.SuecaUI;
  const E = global.SuecaEngine;
  const $ = (id) => document.getElementById(id);

  const MAX_LINES = 100;
  const LIMIT = 5; // mensagens por janela (o anfitrião aplica o mesmo limite)
  const WINDOW_MS = 6000;
  let room = "";
  let sent = [];
  let unread = 0;

  function updateUnreadBadge() {
    const badge = $("chat-unread");
    if (!badge) return;
    badge.textContent = unread > 9 ? "9+" : String(unread);
    badge.classList.toggle("hidden", unread <= 0);
  }

  function isTableChatOpen() {
    const m = $("modal-table-chat");
    return !!(m && !m.classList.contains("hidden"));
  }

  function openTableChat() {
    const m = $("modal-table-chat");
    if (!m) return;
    unread = 0;
    updateUnreadBadge();
    m.classList.remove("hidden");
    const log = $("table-chat-log");
    if (log) log.scrollTop = log.scrollHeight;
    const inp = $("table-chat-input");
    if (inp && !inp.disabled) inp.focus();
  }

  function closeTableChat() {
    const m = $("modal-table-chat");
    if (m) m.classList.add("hidden");
  }

  function appendLine(log, whoHtml, text, mine) {
    if (!log) return;
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const line = document.createElement("li");
    line.className = mine ? "mine" : "";
    const who = document.createElement("strong");
    who.innerHTML = whoHtml;
    const what = document.createElement("span");
    what.textContent = text;
    line.append(who, what);
    log.append(line);
    while (log.children.length > MAX_LINES) log.firstChild.remove();
    if (atEnd || mine) log.scrollTop = log.scrollHeight;
  }

  /** Chamado a cada estado da sala/mesa e quando a chave da conversa chega. */
  function render(state) {
    const tableBtn = $("btn-table-chat");
    const isOnline = !!(state && state.mode !== "LOCAL" && state.roomCode);
    if (tableBtn) {
      tableBtn.classList.toggle("hidden", !isOnline || state.phase === "LOBBY");
    }
    if (!isOnline) {
      if (room) {
        room = "";
        sent = [];
        unread = 0;
        updateUnreadBadge();
        if ($("chat-log")) $("chat-log").replaceChildren();
        if ($("table-chat-log")) $("table-chat-log").replaceChildren();
      }
      closeTableChat();
      return;
    }

    if (state.roomCode !== room) {
      room = state.roomCode;
      sent = [];
      unread = 0;
      updateUnreadBadge();
      if ($("chat-log")) $("chat-log").replaceChildren();
      if ($("table-chat-log")) $("table-chat-log").replaceChildren();
    }

    const company =
      E.JOGADORES.some((s) => s !== state.viewerSeat && !state.seats[s].isBot && state.seats[s].connected) ||
      (state.spectators && state.spectators.length > 0);
    const ready = U.chatReady();
    const off = !company || !ready;
    const placeholder = !company ? T("À espera de um amigo...") : ready ? T("Escreve uma mensagem") : T("Conversa indisponível");

    for (const [inpId, btnId] of [["chat-input", "chat-send"], ["table-chat-input", "table-chat-send"]]) {
      const inp = $(inpId);
      const btn = $(btnId);
      if (inp) { inp.disabled = off; inp.placeholder = placeholder; }
      if (btn) btn.disabled = off;
    }
  }

  function add(state, seat, text, senderName, style) {
    if (!state || state.mode === "LOCAL") return;
    if (seat !== "SPEC" && (!state.seats[seat] || U.isMuted(seat))) return;
    const mine = seat !== "SPEC" ? seat === state.viewerSeat : (state.isSpectator && senderName && $("input-player-name") && senderName === $("input-player-name").value.trim());
    const displayName =
      mine
        ? T("Tu")
        : seat === "SPEC"
        ? (senderName || T("Espectador")) + " (👀)"
        : state.seats[seat].name;

    let resolvedStyle = style;
    if (!resolvedStyle) {
      if (mine) {
        resolvedStyle = {
          nameColor: (global.SuecaLook && global.SuecaLook.prefs.nameColor) || "branco",
          dev: !!(global.SuecaConta && global.SuecaConta.isDev && global.SuecaConta.isDev()),
        };
      } else if (seat !== "SPEC" && U.seatStyle) {
        resolvedStyle = U.seatStyle(state, seat);
      }
    }
    const whoHtml = U.renderStyledName
      ? U.renderStyledName(displayName, Object.assign({ compact: true }, resolvedStyle || {}))
      : U.escapeHtml(displayName);

    appendLine($("chat-log"), whoHtml, text, mine);
    appendLine($("table-chat-log"), whoHtml, text, mine);

    if (mine) return;
    global.SuecaAudio.sfx.click();

    if (state.phase === "LOBBY") {
      const log = $("chat-log");
      if (log && log.getBoundingClientRect().bottom > global.innerHeight) {
        U.showToast("💬 " + displayName + ": " + text);
      }
    } else if (!isTableChatOpen()) {
      unread += 1;
      updateUnreadBadge();
      U.showToast("💬 " + displayName + ": " + text);
    }
  }

  function bindForm(formId, inputId) {
    const form = $(formId);
    const input = $(inputId);
    if (!form || !input) return;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      const now = Date.now();
      sent = sent.filter((t) => now - t < WINDOW_MS);
      if (sent.length >= LIMIT) {
        U.showToast(T("Calma, tagarela! Espera uns segundos."), true);
        return;
      }
      const meta = {
        nameColor: (global.SuecaLook && global.SuecaLook.prefs.nameColor) || "branco",
        dev: !!(global.SuecaConta && global.SuecaConta.isDev && global.SuecaConta.isDev()),
      };
      if (!U.sendChat(text, meta)) {
        U.showToast(T("A mensagem não foi enviada. Tenta outra vez."), true);
        return;
      }
      sent.push(now);
      input.value = "";
      input.focus();
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    bindForm("chat-form", "chat-input");
    bindForm("table-chat-form", "table-chat-input");

    if ($("btn-table-chat")) {
      $("btn-table-chat").addEventListener("click", () => {
        if (isTableChatOpen()) closeTableChat();
        else openTableChat();
      });
    }
    if ($("btn-close-table-chat")) {
      $("btn-close-table-chat").addEventListener("click", closeTableChat);
    }
    if ($("modal-table-chat")) {
      $("modal-table-chat").addEventListener("click", (e) => {
        if (e.target === $("modal-table-chat")) closeTableChat();
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeTableChat();
    });
  });

  global.SuecaChat = { render, add, openTableChat, closeTableChat };
})(window);
