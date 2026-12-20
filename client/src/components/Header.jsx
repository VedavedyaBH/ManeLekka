import { useEffect, useState } from "react";
import { logout } from "../api.js";
import { canPrompt, installed, isIOS, onInstallChange, promptInstall } from "../pwa.js";

/** Top bar: the ManeLekka brand with the family group's name, the tabs, and a ☰ menu with the user's name, role,
 *  Getting started, Invitations (app admins only, kept out of the tabs so they fit on phones), Install app and Sign out. */
export default function Header({ title, views, view, setView, me, role, admin }) {
    const [menu, setMenu] = useState(false);
    const [, refresh] = useState(0);
    useEffect(() => onInstallChange(() => refresh((n) => n + 1)), []);
    const [iosHelp, setIosHelp] = useState(false);
    return (
        <header>
            <strong className="brand">
                <img src="/favicon.svg" alt="" width="20" height="20" />
                ManeLekka
            </strong>
            {title && <span className="family">{title}</span>}
            <div className="tabs">
                {views.map((v) => (
                    <button
                        key={v}
                        className={view === v ? "tab on" : "tab"}
                        onClick={() => setView(v)}
                    >
                        {v}
                    </button>
                ))}
            </div>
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
                        <button className="ghost" onClick={logout}>
                            Sign out
                        </button>
                    </div>
                </>
            )}
        </header>
    );
}
