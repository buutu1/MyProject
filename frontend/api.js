// ─── API Configuration ────────────────────────────────────────────────────────
const IS_LOCAL = window.location.hostname === "127.0.0.1" ||
    window.location.hostname === "localhost";

export const API_BASE = IS_LOCAL
    ? "http://127.0.0.1:5001/stiam-portfolio-dashboard/us-central1/api"
    : "https://us-central1-stiam-portfolio-dashboard.cloudfunctions.net/api";

// ─── Get Firebase Auth token ──────────────────────────────────────────────────
export async function getToken() {
    const { getAuth } = await import("https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js");
    const auth = getAuth();
    const user = auth.currentUser;
    if (!user) throw new Error("Not authenticated");
    return user.getIdToken();
}
export async function apiFetchCached(path, ttlSeconds = 300) {
    const key = `api_cache_${path}`;
    const cached = sessionStorage.getItem(key);
    if (cached) {
        const { data, timestamp } = JSON.parse(cached);
        if (Date.now() - timestamp < ttlSeconds * 1000) {
            return { success: true, data };
        }
    }
    const result = await apiFetch(path);
    sessionStorage.setItem(key, JSON.stringify({
        data: result.data,
        timestamp: Date.now()
    }));
    return result;
}

// ─── Base fetch wrapper ───────────────────────────────────────────────────────
export async function apiFetch(path, options = {}) {
    const token = await getToken();

    const response = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`,
            ...(options.headers || {}),
        },
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error || "API request failed");
    }

    return data;
}