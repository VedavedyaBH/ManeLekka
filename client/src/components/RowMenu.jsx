import { useState } from "react";

/**
 * A ⋯ button that opens a small menu of actions for one row (a person, an account, a share).
 * items: [label, onClick, danger?] entries; falsy entries are skipped. Renders nothing if empty.
 */
export default function RowMenu({ label, items }) {
    const [open, setOpen] = useState(false);
    const list = items.filter(Boolean);
    if (!list.length) return null;
    return (
        <span className="rowmenu">
            <button
                type="button"
                className="ghost dots"
                aria-label={label}
                aria-expanded={open}
                onClick={() => setOpen(!open)}
            >
                ⋯
            </button>
            {open && (
                <>
                    <div className="scrim" onClick={() => setOpen(false)} />
                    <div className="menu">
                        {list.map(([text, onClick, danger]) => (
                            <button
                                key={text}
                                type="button"
                                className={danger ? "ghost danger-text" : "ghost"}
                                onClick={() => {
                                    setOpen(false);
                                    onClick();
                                }}
                            >
                                {text}
                            </button>
                        ))}
                    </div>
                </>
            )}
        </span>
    );
}
