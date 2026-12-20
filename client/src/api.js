// The only place that talks to the server. Every request carries the login token.
export async function api(path, body, method = body ? "POST" : "GET") {
    const res = await fetch("/api" + path, {
        method,
        body: body && JSON.stringify(body),
        headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + localStorage.token,
        },
    });
    const data = await res.json();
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
