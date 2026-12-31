/* Sueca Nuggers — Sincronização de Contas na Nuvem via Supabase Auth + PostgREST (RLS estrito)
 * Login simples por Nome de Utilizador + Palavra-passe (sem precisar de email visível).
 * Sem dependências externas (usa apenas fetch nativo + chave pública publishable).
 */
(function (global) {
  "use strict";

  const I = global.SuecaI18n;
  const T = I ? I.T : (s) => s;

  const SUPABASE_URL = "https://jyhmwaokchwrzgndzvhj.supabase.co";
  const PUBLISHABLE_KEY = "sb_publishable_ULrtK6dui67At8hnZBWOxg_249fTKCS";
  const SESSION_KEY = "sueca_nuggers_cloud_session_v1";

  function canonicalName(name) {
    return String(name || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]/g, "")
      .toLowerCase();
  }

  async function usernameToInternalEmail(name) {
    const clean = String(name || "").trim();
    const canon = canonicalName(clean) || clean.toLowerCase();
    let hashHex = "";
    if (global.crypto && global.crypto.subtle) {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("sn:" + canon));
      hashHex = Array.from(new Uint8Array(buf).slice(0, 6), (b) => b.toString(16).padStart(2, "0")).join("");
    } else {
      let h = 2166136261 >>> 0;
      for (let i = 0; i < canon.length; i++) { h ^= canon.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
      hashHex = h.toString(16).padStart(8, "0");
    }
    const slug = (canonicalName(clean) || "user").slice(0, 20);
    return "u." + slug + "." + hashHex + "@suecanuggers.app";
  }

  function readSession() {
    try {
      const s = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
      if (s && s.access_token && s.refresh_token && s.user && s.user.id) return s;
    } catch (_) {}
    return null;
  }

  function writeSession(s) {
    try {
      if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      else localStorage.removeItem(SESSION_KEY);
    } catch (_) {}
  }

  function normalizeSession(raw, fallbackName) {
    if (!raw || !raw.access_token || !raw.refresh_token || !raw.user) return null;
    const expiresIn = Number(raw.expires_in) || 3600;
    const displayName =
      (raw.user.user_metadata && raw.user.user_metadata.display_name) ||
      fallbackName ||
      "Jogador";
    return {
      access_token: raw.access_token,
      refresh_token: raw.refresh_token,
      expires_at: Date.now() + expiresIn * 1000,
      user: {
        id: raw.user.id,
        display_name: String(displayName).slice(0, 18),
      },
    };
  }

  function translateAuthError(msg) {
    const m = String(msg || "").toLowerCase();
    if (m.includes("invalid login credentials")) return T("Nome de utilizador ou palavra-passe errados.");
    if (m.includes("email not confirmed")) return T("Falta desligar 'Confirm email' no painel Supabase (Authentication → Providers → Email).");
    if (m.includes("already registered") || m.includes("already exists")) return T("Já existe uma conta com esse nome. Carrega em 'Já tenho conta' para entrar.");
    if (m.includes("password should be at least") || m.includes("weak password")) return T("A palavra-passe precisa de pelo menos 6 caracteres.");
    if (m.includes("rate limit") || m.includes("too many requests")) return T("Muitas tentativas seguidas — espera uns minutos e tenta outra vez.");
    return msg || T("Não foi possível ligar à nuvem. Verifica a internet e tenta novamente.");
  }

  async function apiFetch(path, opts) {
    const res = await fetch(SUPABASE_URL + path, opts);
    let body = null;
    const text = await res.text();
    if (text) {
      try { body = JSON.parse(text); } catch (_) { body = { message: text }; }
    }
    if (!res.ok) {
      const msg = (body && (body.msg || body.error_description || body.message || body.error)) || ("HTTP " + res.status);
      const err = new Error(translateAuthError(msg));
      err.status = res.status;
      err.raw = msg;
      throw err;
    }
    return body;
  }

  function baseHeaders(token) {
    const h = {
      apikey: PUBLISHABLE_KEY,
      "Content-Type": "application/json",
    };
    if (token) h.Authorization = "Bearer " + token;
    return h;
  }

  async function signUp(username, password) {
    const cleanName = String(username || "").trim();
    if (!/^[\p{L}\p{N}_. -]{3,18}$/u.test(cleanName)) {
      throw new Error(T("O nome precisa de 3 a 18 letras ou números."));
    }
    if (String(password || "").length < 6) {
      throw new Error(T("A palavra-passe precisa de pelo menos 6 caracteres."));
    }

    const internalEmail = await usernameToInternalEmail(cleanName);
    const body = await apiFetch("/auth/v1/signup", {
      method: "POST",
      headers: baseHeaders(),
      body: JSON.stringify({
        email: internalEmail,
        password,
        data: { display_name: cleanName },
      }),
    });

    if (body && body.access_token && body.user) {
      const session = normalizeSession(body, cleanName);
      writeSession(session);
      return { session };
    }
    if (body && body.user && Array.isArray(body.user.identities) && body.user.identities.length === 0) {
      throw new Error(T("Já existe uma conta com esse nome. Carrega em 'Já tenho conta' para entrar."));
    }
    throw new Error(T("Falta desligar 'Confirm email' no painel Supabase (Authentication → Providers → Email) para criar contas só com nome!"));
  }

  async function signIn(username, password) {
    const cleanName = String(username || "").trim();
    if (!/^[\p{L}\p{N}_. -]{3,18}$/u.test(cleanName)) {
      throw new Error(T("Escreve o teu nome de utilizador (3 a 18 caracteres)."));
    }
    if (!password) {
      throw new Error(T("Escreve a tua palavra-passe."));
    }
    const internalEmail = await usernameToInternalEmail(cleanName);
    const body = await apiFetch("/auth/v1/token?grant_type=password", {
      method: "POST",
      headers: baseHeaders(),
      body: JSON.stringify({ email: internalEmail, password }),
    });
    const session = normalizeSession(body, cleanName);
    if (!session) throw new Error(T("Não foi possível iniciar sessão."));
    writeSession(session);
    return session;
  }

  async function refreshSession() {
    const cur = readSession();
    if (!cur || !cur.refresh_token) return null;
    try {
      const body = await apiFetch("/auth/v1/token?grant_type=refresh_token", {
        method: "POST",
        headers: baseHeaders(),
        body: JSON.stringify({ refresh_token: cur.refresh_token }),
      });
      const next = normalizeSession(body, cur.user.display_name);
      if (next) {
        writeSession(next);
        return next;
      }
    } catch (err) {
      if (err && (err.status === 400 || err.status === 401)) {
        writeSession(null);
      }
    }
    return null;
  }

  async function getValidSession() {
    const cur = readSession();
    if (!cur) return null;
    if (cur.expires_at - Date.now() > 60000) return cur;
    return (await refreshSession()) || cur;
  }

  async function signOut() {
    const cur = readSession();
    writeSession(null);
    if (cur && cur.access_token) {
      try {
        await fetch(SUPABASE_URL + "/auth/v1/logout", {
          method: "POST",
          headers: baseHeaders(cur.access_token),
        });
      } catch (_) {}
    }
  }

  function sanitizePayload(acc) {
    const out = {
      created: Number(acc.created) || Date.now(),
      matches: Array.isArray(acc.matches) ? acc.matches.slice(-2000) : [],
      unlocked: acc.unlocked && typeof acc.unlocked === "object" ? acc.unlocked : {},
      friendCode: acc.friendCode || "",
      friends: Array.isArray(acc.friends) ? acc.friends : [],
      requests: Array.isArray(acc.requests) ? acc.requests : [],
      blocked: Array.isArray(acc.blocked) ? acc.blocked.slice(-200) : [],
      asked: Array.isArray(acc.asked) ? acc.asked.slice(-50) : [],
    };
    if (typeof acc.nameColor === "string" && /^[a-z]{1,16}$/.test(acc.nameColor)) {
      out.nameColor = acc.nameColor;
      out.nameColorAt = Number(acc.nameColorAt) || 0;
    }
    if (typeof acc.title === "string") {
      out.title = acc.title.trim().slice(0, 28);
      out.titleAt = Number(acc.titleAt) || 0;
    }
    if (typeof acc.frame === "string" && ["", "gelo", "chamas", "diamante", "ouro"].includes(acc.frame)) {
      out.frame = acc.frame;
      out.frameAt = Number(acc.frameAt) || 0;
    }
    if (Array.isArray(acc.passClaimed)) {
      out.passClaimed = [...new Set(acc.passClaimed.filter((n) => Number.isInteger(n) && n >= 1 && n <= 30))].sort((a, b) => a - b);
    }
    if (Array.isArray(acc.towerCleared)) {
      out.towerCleared = [...new Set(acc.towerCleared.filter((n) => Number.isInteger(n) && n >= 1 && n <= 5))].sort((a, b) => a - b);
    }
    if (acc.quests && typeof acc.quests === "object") {
      out.quests = acc.quests;
    }
    if (acc.questClaims && typeof acc.questClaims === "object") {
      const cleanClaims = {};
      for (const [k, v] of Object.entries(acc.questClaims)) {
        if (/^[0-9a-zW-]+:[a-z0-9_]{1,24}$/.test(k) && Number.isFinite(Number(v)) && Number(v) > 0 && Number(v) <= 200) {
          cleanClaims[k] = Math.round(Number(v));
        }
      }
      out.questClaims = cleanClaims;
    }
    if (Number.isFinite(acc.questXpBase) && acc.questXpBase > 0) {
      out.questXpBase = Math.min(100000, Math.round(acc.questXpBase));
    }
    if (Number.isFinite(acc.eloOnline)) {
      out.eloOnline = Math.max(100, Math.min(4000, Math.round(acc.eloOnline)));
    }
    if (Number.isFinite(acc.eloPractice)) {
      out.eloPractice = Math.max(100, Math.min(4000, Math.round(acc.eloPractice)));
    }
    if (Number.isFinite(acc.eloPeakOnline)) {
      out.eloPeakOnline = Math.max(100, Math.min(4000, Math.round(acc.eloPeakOnline)));
    }
    if (Number.isFinite(acc.eloPeakPractice)) {
      out.eloPeakPractice = Math.max(100, Math.min(4000, Math.round(acc.eloPeakPractice)));
    }
    return out;
  }

  async function pullAccount() {
    const session = await getValidSession();
    if (!session) return null;
    const rows = await apiFetch(
      "/rest/v1/player_accounts?select=user_id,display_name,payload,updated_at&user_id=eq." + encodeURIComponent(session.user.id),
      { method: "GET", headers: baseHeaders(session.access_token) }
    );
    if (!Array.isArray(rows) || rows.length === 0) return null;
    return rows[0];
  }

  async function pushAccount(displayName, acc) {
    const session = await getValidSession();
    if (!session) return false;
    const cleanName = String(displayName || session.user.display_name || "Jogador").trim().slice(0, 18);
    const body = {
      user_id: session.user.id,
      username_key: canonicalName(cleanName),
      display_name: cleanName.length >= 3 ? cleanName : (cleanName + "___").slice(0, 3),
      payload: sanitizePayload(acc),
    };
    await apiFetch("/rest/v1/player_accounts?on_conflict=user_id", {
      method: "POST",
      headers: Object.assign(baseHeaders(session.access_token), {
        Prefer: "resolution=merge-duplicates,return=minimal",
      }),
      body: JSON.stringify(body),
    });
    return true;
  }

  async function friendCodeHash(code) {
    const clean = String(code || "").trim().toUpperCase();
    if (!clean) return "";
    if (global.crypto && global.crypto.subtle) {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("seen|" + clean));
      return Array.from(new Uint8Array(buf).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
    }
    return "";
  }

  async function heartbeatPresence(friendCode, keepalive) {
    if (!friendCode) return false;
    const session = keepalive ? readSession() : await getValidSession();
    if (!session) return false;
    const hash = await friendCodeHash(friendCode);
    if (!hash) return false;
    try {
      await fetch(SUPABASE_URL + "/rest/v1/friend_presence?on_conflict=code_hash", {
        method: "POST",
        keepalive: !!keepalive,
        headers: Object.assign(baseHeaders(session.access_token), {
          Prefer: "resolution=merge-duplicates,return=minimal",
        }),
        body: JSON.stringify({
          code_hash: hash,
          user_id: session.user.id,
          last_seen_at: new Date().toISOString(),
        }),
      });
      return true;
    } catch (_) {
      return false;
    }
  }

  async function fetchFriendsLastSeen(codes) {
    const list = (Array.isArray(codes) ? codes : []).filter(Boolean).slice(0, 50);
    if (!list.length) return {};
    const hashToCode = new Map();
    const hashes = [];
    for (const code of list) {
      const h = await friendCodeHash(code);
      if (h) {
        hashToCode.set(h, code);
        hashes.push(h);
      }
    }
    if (!hashes.length) return {};
    try {
      const session = await getValidSession();
      const rows = await apiFetch(
        "/rest/v1/friend_presence?select=code_hash,last_seen_at&code_hash=in.(" + hashes.join(",") + ")",
        { method: "GET", headers: baseHeaders(session ? session.access_token : null) }
      );
      const out = {};
      for (const row of Array.isArray(rows) ? rows : []) {
        const code = hashToCode.get(row.code_hash);
        const ms = Date.parse(row.last_seen_at);
        if (code && Number.isFinite(ms)) out[code] = ms;
      }
      return out;
    } catch (_) {
      return {};
    }
  }

  async function fetchLeaderboard(opts) {
    const o = opts || {};
    const metric =
      o.metric === "elo_online" || o.metric === "elo_practice" || o.metric === "win_rate" || o.metric === "total_points" || o.metric === "luck_score"
        ? o.metric
        : "wins";
    const onlyOnline = o.filterMode === "online";
    const orderParam =
      metric === "elo_online"
        ? "elo_online.desc,online_wins.desc,wins.desc"
        : metric === "elo_practice"
        ? "elo_practice.desc,wins.desc,win_rate.desc"
        : metric === "luck_score"
        ? "luck_score.desc.nullslast,wins.desc"
        : metric === "win_rate"
        ? (onlyOnline ? "online_win_rate.desc,online_played.desc,online_wins.desc" : "win_rate.desc,matches_played.desc,wins.desc")
        : metric === "total_points"
        ? (onlyOnline ? "online_points.desc,online_wins.desc,online_win_rate.desc" : "total_points.desc,wins.desc,win_rate.desc")
        : (onlyOnline ? "online_wins.desc,online_win_rate.desc,online_points.desc" : "wins.desc,win_rate.desc,total_points.desc");
    const select =
      "display_name,username_key,is_dev,name_color,title,frame,code_hash," +
      "matches_played,wins,total_points,win_rate," +
      "online_played,online_wins,online_points,online_win_rate," +
      "elo_online,elo_practice,elo_peak_online,elo_peak_practice,unlocked_ids,xray,luck_score,updated_at";
    let qs = "select=" + select + "&order=" + orderParam + "&limit=100";

    if (o.scope === "friends") {
      const codes = (Array.isArray(o.friendCodes) ? o.friendCodes : []).filter(Boolean).slice(0, 60);
      const hashes = [];
      for (const c of codes) {
        const h = await friendCodeHash(c);
        if (h) hashes.push(h);
      }
      const myKey = o.myUsername ? canonicalName(o.myUsername) : "";
      if (hashes.length && myKey) {
        qs += "&or=(code_hash.in.(" + hashes.join(",") + "),username_key.eq." + encodeURIComponent(myKey) + ")";
      } else if (hashes.length) {
        qs += "&code_hash=in.(" + hashes.join(",") + ")";
      } else if (myKey) {
        qs += "&username_key=eq." + encodeURIComponent(myKey);
      } else {
        return [];
      }
    }

    const session = await getValidSession();
    const rows = await apiFetch("/rest/v1/leaderboard_stats?" + qs, {
      method: "GET",
      headers: baseHeaders(session ? session.access_token : null),
    });
    return Array.isArray(rows) ? rows : [];
  }

  global.SuecaCloud = {
    url: SUPABASE_URL,
    session: readSession,
    isLoggedIn: () => !!readSession(),
    signUp,
    signIn,
    signOut,
    pullAccount,
    pushAccount,
    sanitizePayload,
    usernameToInternalEmail,
    heartbeatPresence,
    fetchFriendsLastSeen,
    fetchLeaderboard,
    friendCodeHash,
    canonicalName,
  };
})(window);
