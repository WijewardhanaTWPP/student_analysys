// Centralised auth-token storage + a one-time global fetch interceptor.
//
// The interceptor attaches the Bearer token to same-origin /api requests so the
// existing pages don't each have to manage headers, and it surfaces 401s so the
// app can sign the user out automatically when a session expires.

const TOKEN_KEY = "eduanalyst_token";

let unauthorizedHandler = null;

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    /* Storage can throw in private mode — auth still works for the session. */
  }
}

// Lets AuthContext react to expired/invalid sessions detected by any request.
export function onUnauthorized(handler) {
  unauthorizedHandler = handler;
}

function resolvePathname(input) {
  const url = typeof input === "string" ? input : input && input.url;
  if (!url) return "";
  try {
    return new URL(url, window.location.origin).pathname;
  } catch {
    return "";
  }
}

export function installFetchInterceptor() {
  if (typeof window === "undefined" || window.__eduAuthFetchInstalled) {
    return;
  }
  window.__eduAuthFetchInstalled = true;

  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input, init = {}) => {
    const pathname = resolvePathname(input);
    const isApi = pathname.startsWith("/api");
    // Pre-auth endpoints: a 401 here is a normal failed attempt, not an expired
    // session, so it must not trigger the global sign-out handler.
    const isPreAuth =
      pathname === "/api/auth/login" || pathname === "/api/auth/lecturer/set-password";

    let nextInit = init;
    if (isApi) {
      const token = getToken();
      if (token) {
        const headers = new Headers(init.headers || undefined);
        if (!headers.has("Authorization")) {
          headers.set("Authorization", `Bearer ${token}`);
        }
        nextInit = { ...init, headers };
      }
    }

    const response = await originalFetch(input, nextInit);

    // A 401 on any API call (other than the login attempt itself) means the
    // session is gone — let the app reset to a signed-out state.
    if (isApi && !isPreAuth && response.status === 401 && typeof unauthorizedHandler === "function") {
      unauthorizedHandler();
    }

    return response;
  };
}
