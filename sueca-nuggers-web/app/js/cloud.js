/* Sueca Nuggers — Sincronização de Contas na Nuvem via Supabase Auth + PostgREST (RLS estrito)
 * Sem dependências externas (usa apenas fetch nativo + chave pública publishable).
 * Cada utilizador autenticado só consegue ler e atualizar a sua própria linha em public.player_accounts.
 */
(function (global) {
  "use strict";

  const I = global.SuecaI18n;
  const T = I ? I.T : (s) => s;

  const SUPABASE_URL = "https://jyhmwaokchwrzgndzvhj.supabase.co";
  const PUBLISHABLE_KEY = "sb_publishable_ULrtK6dui67At8hnZBWOxg_249fTKCS";
  const SESSION_KEY = "sueca_nuggers_cloud_session_v1";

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
      (raw.user.email ? raw.user.email.split("@")[0] : "Jogador");
    return {
      access_token: raw.access_token,
      refresh_token: raw.refresh_token,
      expires_at: Date.now() + expiresIn * 1000,
      user: {
        id: raw.user.id,
        email: raw.user.email || "",
        display_name: String(displayName).slice(0, 18),
      },
    };
  }

  function translateAuthError(msg) {
    const m = String(msg || "").toLowerCase();
    if (m.includes("invalid login credentials")) return T("Email ou palavra-passe errados.");
    if (m.includes("email not confirmed")) return T("Ainda não confirmaste o email! Abre o link que recebeste na caixa de entrada.");
    if (m.includes("already registered") || m.includes("already exists")) return T("Já existe uma conta com esse email. Carrega em 'Já tenho conta' para entrar.");
    if (m.includes("password should be at least") || m.includes("weak password")) return T("A palavra-passe precisa de pelo menos 6 caracteres.");
    if (m.includes("invalid format") || m.includes("unable to validate email")) return T("Escreve um email válido (ex.: nome@gmail.com).");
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

  async function signUp(displayName, email, password) {
    const cleanName = String(displayName || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!/^[\p{L}\p{N}_. -]{3,18}$/u.test(cleanName)) {
      throw new Error(T("O nome precisa de 3 a 18 letras ou números."));
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error(T("Escreve um email válido (ex.: nome@gmail.com)."));
    }
    if (String(password || "").length < 6) {
      throw new Error(T("A palavra-passe precisa de pelo menos 6 caracteres."));
    }

    const body = await apiFetch("/auth/v1/signup", {
      method: "POST",
      headers: baseHeaders(),
      body: JSON.stringify({
        email: cleanEmail,
        password,
        data: { display_name: cleanName },
      }),
    });

    // Quando "Confirm email" está desligado, o Supabase devolve logo access_token
    if (body && body.access_token && body.user) {
      const session = normalizeSession(body, cleanName);
      writeSession(session);
      return { needsConfirmation: false, session };
    }
    // Se já existir conta com o mesmo email (identities vazio no Supabase)
    if (body && body.user && Array.isArray(body.user.identities) && body.user.identities.length === 0) {
      throw new Error(T("Já existe uma conta com esse email. Carrega em 'Já tenho conta' para entrar."));
    }
    return { needsConfirmation: true, email: cleanEmail };
  }

  async function signIn(email, password) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error(T("Escreve um email válido (ex.: nome@gmail.com)."));
    }
    if (!password) {
      throw new Error(T("Escreve a tua palavra-passe."));
    }
    const body = await apiFetch("/auth/v1/token?grant_type=password", {
      method: "POST",
      headers: baseHeaders(),
      body: JSON.stringify({ email: cleanEmail, password }),
    });
    const session = normalizeSession(body);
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
      // Só limpa sessão se o token foi mesmo rejeitado (400/401); em erro de rede mantém para modo offline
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
    return {
      created: Number(acc.created) || Date.now(),
      matches: Array.isArray(acc.matches) ? acc.matches.slice(-2000) : [],
      unlocked: acc.unlocked && typeof acc.unlocked === "object" ? acc.unlocked : {},
      friendCode: acc.friendCode || "",
      friends: Array.isArray(acc.friends) ? acc.friends : [],
      requests: Array.isArray(acc.requests) ? acc.requests : [],
      blocked: Array.isArray(acc.blocked) ? acc.blocked.slice(-200) : [],
      asked: Array.isArray(acc.asked) ? acc.asked.slice(-50) : [],
    };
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
  };
})(window);
