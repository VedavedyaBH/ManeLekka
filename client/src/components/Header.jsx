import { useEffect, useState } from "react";
import { logout } from "../api.js";
import { canPrompt, installed, isIOS, onInstallChange, promptInstall } from "../pwa.js";
import { getTheme, setTheme } from "../theme.js";

const THEMES = [["dark", "Dark"], ["light", "Light"], ["system", "Device"]];

// Tab icons (inline SVG, drawn with the text colour). On phones the tabs become a floating tray at the bottom
// of the screen, iOS style, with the icon over a short label; on wider screens the icons are hidden.
const ICON = {
    Overview: "M3 11.5 12 4l9 7.5M5.5 10v9.5h13V10",
    Insights: "M9 18.5h6M10 21.5h4M12 2.5a6.5 6.5 0 0 0-3.8 11.8c.6.5.8 1 .8 1.7h6c0-.7.2-1.2.8-1.7A6.5 6.5 0 0 0 12 2.5z",
    "Balance sheet": "M12 4v16M5 20h14M4 9h16M7 9l-3 6a3 3 0 0 0 6 0zM17 9l-3 6a3 3 0 0 0 6 0z",
    Report: "M7 3.5h7l4 4v13H7zM14 3.5v4h4M10 12h5M10 15.5h5",
    Rules: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
    Settings: "M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1",
};
const SHORT = { Overview: "Home", "Balance sheet": "Balance" };

/** Top bar: the ManeLekka brand with the family group's name, the tabs, and a ☰ menu with the user's name, role,
 *  Getting started, Invitations (app admins only, kept out of the tabs so they fit on phones), the theme, Install app and Sign out. */
export default function Header({ title, views, view, setView, me, role, admin }) {
    const [menu, setMenu] = useState(false);
    const [, refresh] = useState(0);
    useEffect(() => onInstallChange(() => refresh((n) => n + 1)), []);
    const [iosHelp, setIosHelp] = useState(false);
    const [theme, pickTheme] = useState(getTheme);
    return (
        <header>
            <strong className="brand">
                <img src="/favicon.svg" alt="" width="20" height="20" />
                ManeLekka
            </strong>
            {title && <span className="family">{title}</span>}
            <nav className="tabs" aria-label="Screens">
                {views.map((v) => (
                    <button
                        key={v}
                        className={view === v ? "tab on" : "tab"}
                        aria-current={view === v ? "page" : undefined}
                        onClick={() => setView(v)}
                    >
                        {ICON[v] && (
                            <svg className="tab-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d={ICON[v]} />
                            </svg>
                        )}
                        <span className="tab-long">{v}</span>
                        <span className="tab-short" aria-hidden="true">{SHORT[v] ?? v}</span>
                    </button>
                ))}
            </nav>
            <button
                className="ghost burger"
                aria-label="Menu"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
            >
                ☰
            </button>
            {menu && (
                <>
                    <div className="scrim" onClick={() => setMenu(false)} />
                    <div className="menu">
                        <b>{me}</b>
                        {role && <span className="badge">{role}</span>}
                        <button
                            className="ghost"
                            onClick={() => {
                                setMenu(false);
                                setView("Guide");
                                scrollTo(0, 0);
                            }}
                        >
                            Getting started
                        </button>
                        {admin && (
                            <button
                                className={view === "Invitations" ? "ghost on" : "ghost"}
                                onClick={() => {
                                    setMenu(false);
                                    setView("Invitations");
                                    scrollTo(0, 0);
                                }}
                            >
                                Invitations
                            </button>
                        )}
                        {!installed() && canPrompt() && (
                            <button className="ghost" onClick={promptInstall}>
                                Install app
                            </button>
                        )}
                        {!installed() && isIOS() && (
                            <button className="ghost" onClick={() => setIosHelp(!iosHelp)}>
                                Install app
                            </button>
                        )}
                        {iosHelp && (
                            <small>
                                In Safari, tap Share (the square with an arrow), then "Add to Home
                                Screen".
                            </small>
                        )}
                        <div className="menu-theme">
                            <span>Theme</span>
                            <div className="segmented" role="group" aria-label="Theme">
                                {THEMES.map(([value, name]) => (
                                    <button
                                        key={value}
                                        type="button"
                                        aria-pressed={theme === value}
                                        onClick={() => {
                                            setTheme(value);
                                            pickTheme(value);
                                        }}
                                    >
                                        {name}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <button className="ghost" onClick={logout}>
                            Sign out
                        </button>
                    </div>
                </>
            )}
        </header>
    );
}
