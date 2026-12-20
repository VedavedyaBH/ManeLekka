import { useState } from "react";
import { VIEWS } from "../hooks/useWorkspace.js";
import { logout } from "../api.js";

/** Top bar: the ManeLekka brand with the family group's name, the three tabs, and a ☰ menu holding the user's name, role and Sign out. */
export default function Header({ title, view, setView, me, role }) {
    const [menu, setMenu] = useState(false);
    return (
        <header>
            <strong className="brand">
                <img src="/favicon.svg" alt="" width="20" height="20" />
                ManeLekka
            </strong>
            {title && <span className="family">{title}</span>}
            <div className="tabs">
                {VIEWS.map((v) => (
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
                        <button className="ghost" onClick={logout}>
                            Sign out
                        </button>
                    </div>
                </>
            )}
        </header>
    );
}
