// "Sort with AI" for entries already saved: the AI suggests a category for each one from its description, the person
// checks the list, and only the ticked changes are saved (PATCH /txns). Suggestions come from POST /orgs/:id/sort.
import { useEffect, useState } from "react";
import { api } from "../api.js";
import { credit, day, money, usedSoFar } from "../format.js";
import Modal from "./Modal.jsx";
import NewCategories from "./NewCategories.jsx";

const MAX = 500; // the server's limit

/** entries: the ones to sort (all editable, all with a description). `from` names their category now. */
export default function Recategorise({ ws, entries, from, skipped, close }) {
    const { data, sel, send } = ws;
    const list = entries.slice(0, MAX);
    const [ai, setAi] = useState(null); // {ready, cost}: cost only for app admins
    const [rows, setRows] = useState(null); // [{t, category, pick, known}] once suggested
    const [ideas, setIdeas] = useState([]); // new categories worth adding (Super Owner)
    const [used, setUsed] = useState(null);
    const [busy, setBusy] = useState("");
    const [error, setError] = useState("");
    const different = new Set(list.map((t) => `${t.direction}|${t.note}`.toLowerCase())).size;
    const loadCost = () => api(`/orgs/${sel}/sort?count=${different}`).then(setAi);
    useEffect(() => {
        loadCost().catch((e) => setError(e.message));
    }, []);

    async function suggest() {
        setBusy("sort");
        setError("");
        try {
            const reply = await api(`/orgs/${sel}/sort`, { month: ws.month, rows: list.map((t) => ({ direction: t.direction, amount: t.amount, text: t.note })) });
            const all = list.map((t, i) => {
                const c = reply.categories[i];
                const known = !!c && c !== t.category;
                return { t, category: known ? c : t.category, pick: known, known };
            });
            setRows([...all.filter((r) => r.known), ...all.filter((r) => !r.known)]);
            setIdeas(reply.ideas ?? []);
            setUsed(reply.used ?? null);
            if (ai?.cost) loadCost().catch(() => {});
        } catch (e) {
            setError(e.message);
        }
        setBusy("");
    }
    async function save() {
        setBusy("save");
        setError("");
        try {
            await send("/txns", { changes: chosen.map((r) => ({ id: r.t.id, category: r.category })) }, "PATCH");
            close();
        } catch (e) {
            setError(e.message);
            setBusy("");
        }
    }
    const edit = (id, patch) => setRows((old) => old.map((r) => (r.t.id === id ? { ...r, ...patch } : r)));
    const chosen = (rows || []).filter((r) => r.pick && r.category !== r.t.category);
    const found = (rows || []).filter((r) => r.known).length;
    const linked = data.linked || [];
    const what = `${list.length} ${list.length === 1 ? "entry" : "entries"}`;

    return (
        <Modal
            title="Sort with AI"
            onClose={close}
            footer={
                <>
                    <button key="cancel" type="button" className="ghost" onClick={close}>Cancel</button>
                    {rows ? (
                        <button key="save" type="button" disabled={!!busy || !chosen.length} onClick={save}>
                            {busy ? "Saving..." : `Change ${chosen.length} ${chosen.length === 1 ? "entry" : "entries"}`}
                        </button>
                    ) : (
                        <button key="sort" type="button" disabled={!!busy || !ai?.ready || !list.length} onClick={suggest}>
                            {busy ? "Sorting..." : "Suggest categories"}
                        </button>
                    )}
                </>
            }
        >
            {!rows ? (
                <>
                    <p>
                        {list.length
                            ? `Suggests a better category for ${what} under "${from}" this month, from your own category list. Nothing changes until you approve it.`
                            : `The entries under "${from}" have no description to go by. Add one to an entry first.`}
                    </p>
                    {entries.length > MAX && <p className="dim">There are {entries.length}, so this takes the first {MAX}.</p>}
                    {list.length > 0 && skipped > 0 && <p className="dim">{skipped} more {skipped === 1 ? "has" : "have"} no description, so {skipped === 1 ? "it is" : "they are"} left out.</p>}
                    {ai && !ai.ready && <p>AI is not switched on for this app yet.</p>}
                    {ai?.cost && list.length > 0 && (
                        <p><b>Uses about {credit(ai.cost.estimate, ai.cost)} of your Claude credit.</b> Used so far: {usedSoFar(ai.cost)}.</p>
                    )}
                    {list.length > 0 && (
                        <p className="dim"><small>
                            Sends the descriptions, amounts and your category names to Anthropic's Claude, without long numbers or UPI addresses. A
                            description can still name a person.{data.canAddCategory && " Descriptions under Other from the past six months go along, to spot a category worth adding."}
                        </small></p>
                    )}
                </>
            ) : (
                <>
                    <p role="status">
                        {found ? `${found} of ${rows.length} can move out of "${from}". Check them, then save.` : `None of the descriptions say clearly what these were for.`}
                        {found < rows.length && " For the rest, choose a category yourself or leave them."}
                        {used != null && ai?.cost && <small className="dim"> That used {credit(used, ai.cost)}.</small>}
                    </p>
                    <NewCategories
                        ws={ws}
                        ideas={ideas}
                        use={(idea, name) => {
                            const ids = new Set(idea.rows.map((i) => list[i].id));
                            setRows((old) => old.map((r) => (ids.has(r.t.id) ? { ...r, category: name, pick: true } : r)));
                        }}
                    />
                    <ul className="recat">
                        {rows.map(({ t, category, pick }) => (
                            <li key={t.id}>
                                <input
                                    type="checkbox"
                                    aria-label={`Change ${t.note}`}
                                    checked={pick && category !== t.category}
                                    disabled={category === t.category}
                                    onChange={(e) => edit(t.id, { pick: e.target.checked })}
                                />
                                <span>
                                    <span>{t.note}</span>
                                    <small className="dim">{day(t.date)}, {t.direction === "in" ? "income " : ""}{money(t.amount)}</small>
                                </span>
                                <select aria-label="Category" value={category} onChange={(e) => edit(t.id, { category: e.target.value, pick: true })}>
                                    {!data.categories[t.direction].includes(category) && <option>{category}</option>}
                                    {data.categories[t.direction].map((c) => (
                                        <option key={c} value={c}>{c}{linked.includes(c) ? " (balance sheet)" : ""}</option>
                                    ))}
                                </select>
                            </li>
                        ))}
                    </ul>
                    {chosen.some((r) => linked.includes(r.category)) && (
                        <p className="dim"><small>Entries in a balance sheet category are not counted as income or expense.</small></p>
                    )}
                </>
            )}
            {error && <p className="error">{error}</p>}
        </Modal>
    );
}
