/* Sueca Nuggers — Conversa na sala de espera. O envio e a cifra estão em net.js; aqui é só o painel. */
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

  /** Chamado a cada estado da sala e quando a chave da conversa chega. */
  function render(state) {
    if (!state || state.phase !== "LOBBY") return;
    if (state.roomCode !== room) {
      room = state.roomCode;
      sent = [];
      $("chat-log").replaceChildren();
    }
    const company = E.JOGADORES.some((s) => s !== state.viewerSeat && !state.seats[s].isBot && state.seats[s].connected);
    const ready = U.chatReady();
    const off = !company || !ready;
    $("chat-input").disabled = off;
    $("chat-send").disabled = off;
    $("chat-input").placeholder = !company ? T("À espera de um amigo...") : ready ? T("Escreve uma mensagem") : T("Conversa indisponível");
  }

  function add(state, seat, text) {
    if (!state || state.phase !== "LOBBY" || !state.seats[seat] || U.isMuted(seat)) return;
    const mine = seat === state.viewerSeat;
    const log = $("chat-log");
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const line = document.createElement("li");
    line.className = mine ? "mine" : "";
    const who = document.createElement("strong");
    who.textContent = mine ? T("Tu") : state.seats[seat].name;
    const what = document.createElement("span");
    what.textContent = text;
    line.append(who, what);
    log.append(line);
    while (log.children.length > MAX_LINES) log.firstChild.remove();
    if (atEnd || mine) log.scrollTop = log.scrollHeight;
    if (mine) return;
    global.SuecaAudio.sfx.click();
    // No telemóvel o painel pode estar fora do ecrã
    if (log.getBoundingClientRect().bottom > global.innerHeight) U.showToast(state.seats[seat].name + ": " + text);
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("chat-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = $("chat-input");
      const text = input.value.trim();
      if (!text) return;
      const now = Date.now();
      sent = sent.filter((t) => now - t < WINDOW_MS);
      if (sent.length >= LIMIT) {
        U.showToast(T("Calma, tagarela! Espera uns segundos."), true);
        return;
      }
      if (!U.sendChat(text)) {
        U.showToast(T("A mensagem não foi enviada. Tenta outra vez."), true);
        return;
      }
      sent.push(now);
      input.value = "";
      input.focus();
    });
  });

  global.SuecaChat = { render, add };
})(window);