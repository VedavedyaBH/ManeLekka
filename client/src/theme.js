// The app's colour theme: "dark" (the default), "light", or "system" (follow the device). Kept in localStorage.theme.
// index.html applies it before the page first draws (so there is no flash); this module applies changes.
const media = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: light)") : null;

export const getTheme = () => localStorage.theme || "dark";

/** Sets data-theme="light" on <html> when the theme (or, for "system", the device) is light. */
export function applyTheme(theme = getTheme()) {
    const light = theme === "light" || (theme === "system" && !!media?.matches);
    if (light) document.documentElement.dataset.theme = "light";
    else delete document.documentElement.dataset.theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", light ? "#f9fcfb" : "#0a1211");
}

export function setTheme(theme) {
    localStorage.theme = theme;
    applyTheme(theme);
}

// "system" follows the device as it switches between light and dark
media?.addEventListener?.("change", () => getTheme() === "system" && applyTheme());
