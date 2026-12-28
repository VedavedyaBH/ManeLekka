// What people see while something is on its way. Four pieces, used everywhere:
//  * Progress: a thin bar along the top while any request takes longer than a blink (api.js counts them)
//  * Loading: grey shapes where a screen or card is about to appear
//  * Dots: the chat's "typing" bubble
//  * a spinner inside a button: just set aria-busy on the button (styles.css)
import { useSyncExternalStore } from "react";
import { requests } from "../api.js";

export function Progress() {
    const busy = useSyncExternalStore(requests.subscribe, requests.any);
    return busy ? <div className="progress" aria-hidden="true"><i /></div> : null;
}

/** `label` is read out by screen readers. home: the tiles of the Overview; otherwise a card with a few `lines`. */
export function Loading({ label, home, lines = 4 }) {
    const card = (n, key) => (
        <div className="card" key={key} aria-hidden="true">
            {Array.from({ length: n }, (_, i) => <span key={i} className="bone" />)}
        </div>
    );
    return (
        <div className="loading" role="status">
            <span className="sr-only">{label}</span>
            {home ? <>{card(3, "chat")}<div className="tiles" aria-hidden="true">{[0, 1, 2, 3].map((i) => <div key={i} className="card tile"><span className="bone" /><span className="bone" /></div>)}</div></> : card(lines)}
        </div>
    );
}

/** The same shapes inside a card or dialog that is already there. */
export const Lines = ({ label, lines = 3 }) => (
    <div role="status">
        <span className="sr-only">{label}</span>
        {Array.from({ length: lines }, (_, i) => <span key={i} className="bone" aria-hidden="true" />)}
    </div>
);

export const Dots = ({ label }) => (
    <span className="dots-typing" role="status"><span className="sr-only">{label}</span><i /><i /><i /></span>
);
