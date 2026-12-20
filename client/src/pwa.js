// Installing ManeLekka as an app on a phone or computer.
// Android and desktop Chrome/Edge fire `beforeinstallprompt`, which we keep so the menu can offer
// "Install app". iPhone Safari has no prompt: people use Share -> Add to Home Screen instead.
let deferred = null;
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn());

if ("serviceWorker" in navigator && import.meta.env.PROD)
    window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js"));

window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e;
    notify();
});
window.addEventListener("appinstalled", () => {
    deferred = null;
    notify();
});

/** True when already running as an installed app. */
export const installed = () =>
    matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
/** True on iPhone/iPad, where installing is done from Safari's Share menu. */
export const isIOS = () =>
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
/** True when the browser can show its install prompt right now. */
export const canPrompt = () => !!deferred;
/** Shows the browser's install prompt. */
export async function promptInstall() {
    if (!deferred) return;
    deferred.prompt();
    await deferred.userChoice;
    deferred = null;
    notify();
}
/** Calls fn whenever install availability changes; returns an unsubscribe function. */
export function onInstallChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}
