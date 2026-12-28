// New categories the AI thinks are worth adding, because the same kind of entry keeps landing under Other. One click
// adds the category to the family's list and puts the matching entries in it (`use`, given by the screen).
import { useState } from "react";
import { rupees } from "../format.js";

/** ideas: [{name, direction, rows, count, amount, months}]; use(idea, name) is called once the category exists. */
export default function NewCategories({ ws, ideas, use }) {
    const [names, setNames] = useState({});
    const [done, setDone] = useState({}); // position -> the name it was added as
    const [busy, setBusy] = useState(null); // the position of the one being added
    const [error, setError] = useState("");
    if (!ideas?.length) return null;
    const add = async (idea, i) => {
        const name = (names[i] ?? idea.name).replace(/\s+/g, " ").trim();
        if (!name) return;
        setBusy(i);
        setError("");
        try {
            await ws.send(`/orgs/${ws.sel}/categories`, { name, direction: idea.direction });
            use(idea, name);
            setDone((d) => ({ ...d, [i]: name }));
        } catch (e) {
            setError(e.message);
        }
        setBusy(null);
    };
    return (
        <div className="new-cats">
            <b>Worth a category of its own</b>
            {ideas.map((x, i) => (
                <div key={i} className="new-cat">
                    {done[i] ? (
                        <span role="status">Added "{done[i]}" and used it for {x.rows.length} {x.rows.length === 1 ? "entry" : "entries"} below.</span>
                    ) : (
                        <>
                            <input aria-label="Category name" value={names[i] ?? x.name} maxLength={40} onChange={(e) => setNames((n) => ({ ...n, [i]: e.target.value }))} />
                            <button type="button" className="ghost" aria-busy={busy === i} disabled={busy !== null} onClick={() => add(x, i)}>Add and use it</button>
                            <small className="dim">
                                {x.count} similar {x.direction === "in" ? "income entries" : "expenses"} with no category of their own, {rupees(x.amount)} over {x.months} {x.months === 1 ? "month" : "months"}.
                            </small>
                        </>
                    )}
                </div>
            ))}
            {error && <p className="error">{error}</p>}
        </div>
    );
}
