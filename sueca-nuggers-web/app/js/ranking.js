/* Sueca Nuggers — Ranking Global e de Amigos (% de Vitórias, Pontos Totais e Vitórias All-Time).
 * Lê a tabela pública leaderboard_stats (alimentada automaticamente por trigger no Supabase). */
(function (global) {
  "use strict";

  const I = global.SuecaI18n;
  const T = I ? I.T : (s) => s;
  const U = global.SuecaUI;
  const Cloud = global.SuecaCloud;
  const $ = (id) => document.getElementById(id);

  let scope = "all"; // "all" | "friends"
  let metric = "elo_online"; // "elo_online" | "elo_practice" | "wins" | "win_rate" | "total_points"
  let filterMode = "online"; // "online" | "all" (para wins / win_rate / total_points)
  let loading = false;
  let errorMsg = "";
  let rows = [];
  let reqSeq = 0;

  const MIN_WINRATE_GAMES = 5;

  function metricLabel(m) {
    if (m === "elo_online") return T("ELO Online");
    if (m === "elo_practice") return T("ELO Treino");
    if (m === "luck_score") return T("Índice de Borrado");
    if (m === "win_rate") return T("% Vitórias");
    if (m === "total_points") return T("Pontos Totais");
    return T("Vitórias");
  }

  function tierOf(elo) {
    if (global.SuecaConta && global.SuecaConta.tierForElo) return global.SuecaConta.tierForElo(elo);
    return { icon: "🥉", name: "Bronze", color: "#d98b4c" };
  }

  function statPair(row) {
    const useOn = filterMode === "online" && metric !== "elo_practice";
    return {
      played: useOn ? (row.online_played || 0) : (row.matches_played || 0),
      wins: useOn ? (row.online_wins || 0) : (row.wins || 0),
      points: useOn ? (row.online_points || 0) : (row.total_points || 0),
      rate: useOn ? Number(row.online_win_rate || 0) : Number(row.win_rate || 0),
    };
  }

  function formatPrimary(row, m) {
    if (m === "elo_online") {
      const v = Number.isFinite(row.elo_online) ? row.elo_online : 1000;
      const tr = tierOf(v);
      return '<span style="color:' + tr.color + '">' + tr.icon + " " + v + "</span>";
    }
    if (m === "elo_practice") {
      const v = Number.isFinite(row.elo_practice) ? row.elo_practice : 1000;
      const tr = tierOf(v);
      return '<span style="color:' + tr.color + '">' + tr.icon + " " + v + "</span>";
    }
    if (m === "luck_score") {
      const sc = Number.isFinite(row.luck_score) ? row.luck_score : null;
      const lt = global.SuecaConta && global.SuecaConta.luckTierFor ? global.SuecaConta.luckTierFor(sc) : { icon: "🍀", label: "—", color: "#52e58c" };
      return sc !== null ? '<span style="color:' + lt.color + '">' + lt.icon + " " + sc + "</span>" : "—";
    }
    const st = statPair(row);
    if (m === "win_rate") {
      return st.played > 0 ? st.rate.toFixed(1).replace(/\.0$/, "") + "%" : "—";
    }
    if (m === "total_points") {
      return String(st.points) + " pts";
    }
    return String(st.wins) + (I && I.en ? "W" : "V");
  }

  function medalHtml(idx) {
    if (idx === 0) return '<span class="rank-pos top1">🥇</span>';
    if (idx === 1) return '<span class="rank-pos top2">🥈</span>';
    if (idx === 2) return '<span class="rank-pos top3">🥉</span>';
    return '<span class="rank-pos">#' + (idx + 1) + "</span>";
  }

  function myCanon() {
    const acc = global.SuecaConta && global.SuecaConta.current ? global.SuecaConta.current() : null;
    if (!acc || !acc.name) return "";
    return Cloud && Cloud.canonicalName ? Cloud.canonicalName(acc.name) : acc.name.toLowerCase();
  }

  function render() {
    const body = $("ranking-body");
    if (!body) return;

    const acc = global.SuecaConta && global.SuecaConta.current ? global.SuecaConta.current() : null;
    const meKey = myCanon();

    const scopeTabs =
      '<div class="puzzles-tabs ranking-scope-tabs">' +
        [["all", "🌍 " + T("Todos")], ["friends", "👥 " + T("Amigos")]].map(([id, label]) =>
          '<button type="button" class="chip-btn' + (scope === id ? " active" : "") + '" data-rk-scope="' + id + '">' + label + "</button>"
        ).join("") +
        '<button type="button" class="btn-ghost btn-sm ranking-refresh" id="btn-ranking-refresh" title="' + T("Atualizar") + '">↻</button>' +
      "</div>";

    const metricTabs =
      '<div class="opt-row conta-filter ranking-metric-tabs">' +
        [
          ["elo_online", "⚡ " + T("ELO Online")],
          ["elo_practice", "🤖 " + T("ELO Treino")],
          ["wins", "🏆 " + T("Vitórias")],
          ["win_rate", "📈 " + T("% Vitórias")],
          ["total_points", "⭐ " + T("Pontos Totais")],
          ["luck_score", "🍀 " + T("Borrados")],
        ].map(([id, label]) =>
          '<button type="button" class="opt-btn' + (metric === id ? " active" : "") + '" aria-pressed="' + (metric === id) + '" data-rk-metric="' + id + '"><span>' + label + "</span></button>"
        ).join("") +
      "</div>";

    const showModeFilter = metric === "wins" || metric === "win_rate" || metric === "total_points";
    const modeFilterHtml = showModeFilter
      ? '<div class="ranking-subfilter">' +
          '<button type="button" class="chip-btn' + (filterMode === "online" ? " active" : "") + '" data-rk-mode="online">🌐 ' + T("Só Online") + "</button>" +
          '<button type="button" class="chip-btn' + (filterMode === "all" ? " active" : "") + '" data-rk-mode="all">📋 ' + T("Tudo (Online + Treino)") + "</button>" +
        "</div>"
      : "";

    let content = "";
    if (scope === "friends" && (!acc || !acc.cloudId)) {
      content =
        '<p class="conta-note">' +
          T("Entra na tua Conta na Nuvem para veres o ranking entre ti e os teus amigos!") +
        "</p>";
    } else if (loading) {
      content = '<p class="conta-note">' + T("A carregar classificação...") + "</p>";
    } else if (errorMsg) {
      content = '<p class="conta-error">' + U.escapeHtml(errorMsg) + "</p>";
    } else if (!rows.length) {
      content =
        '<p class="conta-note">' +
          (scope === "friends"
            ? T("Ainda não há dados de amigos no ranking. Adiciona amigos na janela Conta → Amigos!")
            : T("Ainda não há jogadores registados no ranking.")) +
        "</p>";
    } else {
      const renderRow = (r, idx, rowIndex, unranked) => {
        const isMe = !!(meKey && r.username_key === meKey);
        const nameHtml = U.renderStyledName
          ? U.renderStyledName(r.display_name, { nameColor: r.name_color, dev: !!r.is_dev })
          : U.escapeHtml(r.display_name);
        const titleHtml = r.title && U.titleTagHtml ? " " + U.titleTagHtml(r.title) : "";
        const st = statPair(r);
        const rateStr = st.played > 0 ? st.rate.toFixed(1).replace(/\.0$/, "") + "%" : "—";
        const subLine =
          st.wins + (I && I.en ? "W" : "V") + " / " + st.played + (I && I.en ? "G" : "J") +
          " · " + rateStr + " · " + st.points + " pts";
        const activeTier = metric === "elo_online"
          ? tierOf(r.elo_online)
          : metric === "elo_practice"
          ? tierOf(r.elo_practice)
          : metric === "luck_score" && global.SuecaConta && global.SuecaConta.luckTierFor
          ? { name: global.SuecaConta.luckTierFor(Number.isFinite(r.luck_score) ? r.luck_score : null).label }
          : null;
        const frameCls = r.frame && ["gelo", "chamas", "diamante", "ouro"].includes(r.frame) ? " frame-" + r.frame : "";
        return (
          '<li class="rank-row rank-clickable' + (isMe ? " me" : "") + (!unranked && idx < 3 ? " podium" : "") + (unranked ? " unranked" : "") + frameCls + '" data-rk-idx="' + rowIndex + '" tabindex="0" role="button" title="' + T("Ver perfil público") + '">' +
            (unranked ? '<span class="rank-pos">—</span>' : medalHtml(idx)) +
            '<div class="rank-main">' +
              '<div class="rank-name">' + nameHtml + titleHtml + (isMe ? ' <span class="rank-me-tag">' + T("Tu") + "</span>" : "") + "</div>" +
              '<small class="rank-sub">' + subLine + "</small>" +
            "</div>" +
            '<div class="rank-val">' +
              "<strong>" + formatPrimary(r, metric) + "</strong>" +
              "<small>" + (activeTier ? T(activeTier.name) : metricLabel(metric)) + "</small>" +
            "</div>" +
          "</li>"
        );
      };

      if (metric === "win_rate") {
        const qualified = [];
        const provisional = [];
        rows.forEach((r, origIdx) => {
          if (statPair(r).played >= MIN_WINRATE_GAMES) qualified.push({ r, origIdx });
          else provisional.push({ r, origIdx });
        });
        const qHtml = qualified.length
          ? '<ol class="ranking-list">' + qualified.map((x, i) => renderRow(x.r, i, x.origIdx, false)).join("") + "</ol>"
          : '<p class="conta-note">' + T("Ainda ninguém completou 5 partidas neste filtro para entrar no pódio de % Vitórias.") + "</p>";
        const pHtml = provisional.length
          ? '<div class="ranking-divider">' + T("Menos de 5 partidas (em qualificação)") + "</div>" +
            '<ol class="ranking-list">' + provisional.map((x, i) => renderRow(x.r, i, x.origIdx, true)).join("") + "</ol>"
          : "";
        content = qHtml + pHtml;
      } else {
        content = '<ol class="ranking-list">' + rows.map((r, i) => renderRow(r, i, i, false)).join("") + "</ol>";
      }

      const extraHint = scope === "friends" && acc && (acc.friends || []).filter((f) => f.ok).length === 0
        ? '<p class="conta-note">' + T("Dica: adiciona os teus amigos em Conta → Amigos para aparecerem aqui lado a lado contigo!") + "</p>"
        : '<p class="conta-note" style="margin-top:8px">' + T("Toca em qualquer jogador para ver o perfil, ELO, conquistas e frente a frente.") + "</p>";
      content += extraHint;
    }

    body.innerHTML = scopeTabs + metricTabs + modeFilterHtml + content;
  }

  async function load() {
    if (!Cloud || !Cloud.fetchLeaderboard) {
      errorMsg = T("Ranking indisponível.");
      loading = false;
      render();
      return;
    }
    const acc = global.SuecaConta && global.SuecaConta.current ? global.SuecaConta.current() : null;
    if (scope === "friends" && (!acc || !acc.cloudId)) {
      rows = [];
      loading = false;
      errorMsg = "";
      render();
      return;
    }
    const seq = ++reqSeq;
    loading = true;
    errorMsg = "";
    render();
    try {
      const friendCodes = [];
      if (acc) {
        if (acc.friendCode) friendCodes.push(acc.friendCode);
        for (const f of acc.friends || []) if (f.ok && f.code) friendCodes.push(f.code);
      }
      const data = await Cloud.fetchLeaderboard({
        scope,
        metric,
        filterMode,
        friendCodes,
        myUsername: acc ? acc.name : "",
      });
      if (seq !== reqSeq) return;
      rows = data;
    } catch (err) {
      if (seq !== reqSeq) return;
      errorMsg = (err && err.message) || T("Não foi possível carregar o ranking agora.");
    } finally {
      if (seq === reqSeq) {
        loading = false;
        render();
      }
    }
  }

  function open(initialScope) {
    if (initialScope === "all" || initialScope === "friends") scope = initialScope;
    const modal = $("modal-ranking");
    if (!modal) return;
    modal.classList.remove("hidden");
    load();
  }

  function close() {
    const modal = $("modal-ranking");
    if (modal) modal.classList.add("hidden");
  }

  document.addEventListener("DOMContentLoaded", () => {
    const btn = $("btn-home-ranking");
    if (btn) btn.addEventListener("click", () => open());
    const closeBtn = $("btn-close-ranking");
    if (closeBtn) closeBtn.addEventListener("click", close);
    const modal = $("modal-ranking");
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) close();
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const pf = $("modal-perfil");
        if (pf && !pf.classList.contains("hidden")) return;
        close();
      }
    });
    const body = $("ranking-body");
    if (body) {
      body.addEventListener("click", (e) => {
        const sc = e.target.closest("[data-rk-scope]");
        const mt = e.target.closest("[data-rk-metric]");
        const md = e.target.closest("[data-rk-mode]");
        const rowEl = e.target.closest("[data-rk-idx]");
        if (sc) {
          scope = sc.dataset.rkScope;
          load();
        } else if (mt) {
          metric = mt.dataset.rkMetric;
          load();
        } else if (md) {
          filterMode = md.dataset.rkMode;
          load();
        } else if (rowEl) {
          const r = rows[Number(rowEl.dataset.rkIdx)];
          if (r && global.SuecaPerfil && global.SuecaPerfil.openPublic) {
            global.SuecaPerfil.openPublic(r);
          }
        } else if (e.target.id === "btn-ranking-refresh") {
          load();
        }
      });
    }
  });

  global.SuecaRanking = { open, close, load };
})(window);
