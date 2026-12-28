// Consent before anything about the household goes to Google's Gemini: asked once per person, and taken back in
// Settings. The server refuses without it, so this only makes sure people are asked in time.
import { useEffect, useState } from "react";
import { api } from "../api.js";
import Modal from "./Modal.jsx";

const TERMS = "https://ai.google.dev/gemini-api/terms";

/** What is sent and what may happen to it. The same words in the dialog and in Settings. */
export const WhatIsSent = () => (
    <>
        <p>
            Summaries and sorting are done by Google's Gemini, on its free plan. It gets the figures of the house by category and month,
            category names, descriptions and amounts of entries, and the names of things you ordered, if you imported orders. That includes
            other people's entries, as far as you can see them.
        </p>
        <p>
            <b>Google may use what is sent to improve its products, and people may read it.</b> Google asks not to send sensitive, confidential
            or personal information on the free plan. ManeLekka leaves out the names of accounts and their holders, long numbers and UPI
            addresses, but a description can still name a person or a shop.{" "}
            <a href={TERMS} target="_blank" rel="noreferrer">Google's terms</a>
        </p>
    </>
);

/**
 * const [consent, dialog] = useAiConsent(); render `dialog`, and before sending anything:
 * if (!(await consent())) return;
 */
export function useAiConsent() {
    const [answer, setAnswer] = useState(null); // set while the question is on screen: call it with true or false
    const [error, setError] = useState("");
    const consent = async () => {
        if ((await api("/me/ai-consent")).agreed) return true;
        setError("");
        return new Promise((resolve) => setAnswer(() => resolve));
    };
    const close = (yes) => {
        answer(yes);
        setAnswer(null);
    };
    const [busy, setBusy] = useState(false);
    const agree = async () => {
        setBusy(true);
        await api("/me/ai-consent", { agree: true }).then(() => close(true), (e) => setError(e.message));
        setBusy(false);
    };
    const dialog = answer && (
        <Modal
            title="Send this to Google's Gemini?"
            onClose={() => close(false)}
            footer={
                <>
                    <button type="button" className="ghost" onClick={() => close(false)}>Not now</button>
                    <button type="button" aria-busy={busy} disabled={busy} onClick={agree}>I agree</button>
                </>
            }
        >
            <WhatIsSent />
            <p>
                If you agree, your monthly statement email can carry a summary too. You are asked only once and can change your mind in
                Settings, under AI and your data. Everything else in the app works without it.
            </p>
            {error && <p className="error">{error}</p>}
        </Modal>
    );
    return [consent, dialog];
}

/** Settings: whether this person agreed, and changing it. */
export function AiSection() {
    const [state, setState] = useState(null); // {ready, agreed}
    const [error, setError] = useState("");
    const load = () => api("/me/ai-consent").then(setState, (e) => setError(e.message));
    useEffect(() => {
        load();
    }, []);
    if (!state?.ready) return null;
    const set = (agree) => api("/me/ai-consent", { agree }).then(load, (e) => setError(e.message));
    return (
        <section className="card">
            <h2>AI and your data</h2>
            <p>
                <b>Summaries and sorting are {state.agreed ? "on" : "off"} for you.</b>{" "}
                {state.agreed ? "Turning them off stops new ones. It does not take back what was already sent." : "They need your agreement first."}
            </p>
            <WhatIsSent />
            <p>
                The chat on Home does not need this. Google gets what you type there and your category names, but none of your figures: the app
                looks those up itself.
            </p>
            <button type="button" className="ghost" onClick={() => set(!state.agreed)}>{state.agreed ? "Turn off" : "I agree, turn on"}</button>
            {error && <p className="error">{error}</p>}
        </section>
    );
}
