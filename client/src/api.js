// The only place that talks to the server. Every request carries the login token.
let open = 0;
const listeners = new Set();
const count = (n) => {
    open += n;
    listeners.forEach((f) => f());
};
/** Whether any request is under way, for the bar along the top (components/Loading.jsx). */
export const requests = { any: () => open > 0, subscribe: (f) => (listeners.add(f), () => listeners.delete(f)) };

export async function api(...args) {
    count(1);
    try {
        return await call(...args);
    } finally {
        count(-1);
    }
}

async function call(path, body, method = body ? "POST" : "GET") {
    const res = await fetch("/api" + path, {
        method,
        body: body && JSON.stringify(body),
        headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + localStorage.token,
        },
    });
    // A reply that isn't JSON means the request never reached our API: a server still running older code,
    // a proxy or network page. Say so plainly instead of showing a JSON parse error.
    const data = (res.headers.get("content-type") || "").includes("application/json")
        ? await res.json()
        : { error: res.status === 404 ? "The server doesn't know this action yet. Try again in a minute, or reload the page." : "Couldn't reach the server. Check your connection and try again." };
    // Signed out elsewhere (for example after a password change): go back to the sign-in page.
    if (res.status === 401 && !path.startsWith("/auth") && localStorage.token) logout();
    if (!res.ok) throw new Error(data.error); // the server always answers errors as { error: 'message' }
    return data;
}

export const hasToken = () => !!localStorage.token;
export const saveToken = (token) => {
    localStorage.token = token;
};
export const logout = () => {
    localStorage.removeItem("token");
    location.reload();
};
