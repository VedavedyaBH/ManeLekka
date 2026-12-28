// Sorts the expenses under Other in every month at once (Super Owner). The AI's answers of more than 70% confidence are
// applied straight away, new categories included. What was changed is kept on this device first, so it can be undone.
import { useEffect, useState } from "react";
import { api } from "../api.js";
import { credit, usedSoFar } from "../format.js";
import Modal from "./Modal.jsx";

const key = (ws) => `sortedAll:${ws.orgs.find((o) => !o.parentId)?.id ?? ws.sel}`;
/** The last run, if it can still be undone: {at, moves: [{id, category}], create: [name]}. */
const lastRun = (ws) => {
    try {
        return JSON.parse(localStorage.getItem(key(ws)));
    } catch {
        return null;
    }
};
const entries = (n) => `${n} ${n === 1 ? "expense" : "expenses"}`;

export default function SortEveryMonth({ ws, close }) {
    const { sel } = ws;
    const [info, setInfo] = useState(null); // {ready, total, readable, cost}
    const [run, setRun] = useState(() => lastRun(ws));
    const [done, setDone] = useState(null); // {moves, create, total, used, changed}
    const [busy, setBusy] = useState("");
    const [error, setError] = useState("");
    const load = () => api(`/orgs/${sel}/sort/all`).then(setInfo);
    useEffect(() => {
        load().catch((e) => setError(e.message));
    }, []);

    /** Saves changes in parts the server accepts; returns how many entries changed. */
    const apply = async (changes) => {
        let changed = 0;
        for (let i = 0; i < changes.length; i += 500) changed += (await api("/txns", { changes: changes.slice(i, i + 500) }, "PATCH")).changed;
        return changed;
    };
    const work = async (label, fn) => {
        setBusy(label);
        setError("");
        try {
            await fn();
        } catch (e) {
            setError(e.message);
        }
        setBusy("");
        ws.refresh();
        load().catch(() => {});
    };
    const start = () =>
        work("Sorting, up to a few minutes...", async () => {
            const r = await api(`/orgs/${sel}/sort/all`, {});
            if (r.moves.length) {
                const before = lastRun(ws); // an earlier run stays undoable together with this one
                const saved = { at: new Date().toISOString(), moves: [...(before?.moves ?? []), ...r.moves], create: [...(before?.create ?? []), ...r.create] };
                localStorage.setItem(key(ws), JSON.stringify(saved));
                setRun(saved);
            }
            for (const name of r.create) await api(`/orgs/${sel}/categories`, { name, direction: "out" });
            setDone({ ...r, changed: await apply(r.moves.map((m) => ({ ...m, from: "Other" }))) });
        });
    const undo = () =>
        window.confirm(`Put ${entries(run.moves.length)} back under Other${run.create.length ? ` and remove ${run.create.join(", ")}` : ""}? Entries you changed since are left alone.`) &&
        work("Undoing...", async () => {
            await apply(run.moves.map((m) => ({ id: m.id, category: "Other", from: m.category })));
            for (const name of run.create) await api(`/orgs/${sel}/categories`, { name, direction: "out" }, "DELETE");
            localStorage.removeItem(key(ws));
            setRun(null);
            setDone(null);
        });
    const counts = done && [...done.moves.reduce((m, x) => m.set(x.category, (m.get(x.category) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);

    return (
        <Modal
            title="Sort every month with AI"
            onClose={() => !busy && close()}
            footer={
                <>
                    {run && <button key="undo" type="button" className="ghost danger-text" disabled={!!busy} onClick={undo}>Undo</button>}
                    <button key="close" type="button" className="ghost" disabled={!!busy} onClick={close}>{done ? "Done" : "Cancel"}</button>
                    {!done && <button key="go" type="button" disabled={!!busy || !info?.ready || !info.readable} onClick={start}>{busy ? "Working..." : "Sort them all"}</button>}
                </>
            }
        >
            {done ? (
                <>
                    <p role="status">
                        Moved {done.changed} of {entries(done.total)} out of Other. {done.total - done.changed > 0 && "The rest were not clear enough, so they stay there."}
                        {done.used != null && info?.cost && <small className="dim"> That used {credit(done.used, info.cost)}.</small>}
                    </p>
                    <ul className="sorted-counts">
                        {counts.map(([name, n]) => (
                            <li key={name}><span>{name}{done.create.includes(name) && <span className="badge rule">New</span>}</span><b>{n}</b></li>
                        ))}
                    </ul>
                </>
            ) : !info ? (
                !error && <p>Counting...</p>
            ) : (
                <>
                    <p>
                        {info.total
                            ? `${entries(info.total)} in all your months ${info.total === 1 ? "is" : "are"} under Other. ${info.readable} ${info.readable === 1 ? "has" : "have"} a description to go by.`
                            : "No expenses are under Other in any month."}
                    </p>
                    {info.readable > 0 && (
                        <>
                            <p>
                                The AI's choice is saved straight away when it is more than 70% sure. When at least three expenses share a purpose that no
                                category covers, it adds a new one. Everything else stays as it is, and you can undo the run on this device.
                            </p>
                            {info.cost && <p><b>Uses about {credit(info.cost.estimate, info.cost)} of your Claude credit.</b> Used so far: {usedSoFar(info.cost)}.</p>}
                            <p className="dim"><small>
                                Sends the descriptions, amounts and category names to Anthropic's Claude, without long numbers or UPI addresses. A description can
                                still name a person. Private accounts of other people are left out.
                            </small></p>
                        </>
                    )}
                    {!info.ready && <p>AI is not switched on for this app yet.</p>}
                </>
            )}
            {busy && <p role="status">{busy} Keep this open.</p>}
            {error && <p className="error">{error}</p>}
        </Modal>
    );
}
