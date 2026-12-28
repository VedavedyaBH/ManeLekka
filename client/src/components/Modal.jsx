// A centred dialog over a dimmed page. Closes with Esc, a click outside, or the close button,
// and puts keyboard focus back where it was. Rendered into <body>, so no card around it can clip or trap it.
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

export default function Modal({ title, onClose, children, footer }) {
    const box = useRef(null);
    useEffect(() => {
        const before = document.activeElement;
        box.current?.focus();
        // of two dialogs on top of each other, only the upper one closes
        const key = (e) => e.key === "Escape" && [...document.querySelectorAll(".modal")].at(-1) === box.current && onClose();
        document.addEventListener("keydown", key);
        const overflow = document.body.style.overflow;
        document.body.style.overflow = "hidden"; // the page behind stays still
        return () => {
            document.removeEventListener("keydown", key);
            document.body.style.overflow = overflow;
            before?.focus?.();
        };
    }, []);
    return createPortal(
        <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
            <div className="modal" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box}>
                <div className="modal-head">
                    <h2>{title}</h2>
                    <button className="ghost modal-x" aria-label="Close" onClick={onClose}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                            <path d="M6 6l12 12M18 6L6 18" />
                        </svg>
                    </button>
                </div>
                <div className="modal-body">{children}</div>
                {footer && <div className="modal-foot">{footer}</div>}
            </div>
        </div>,
        document.body,
    );
}
