// Settings card: connect Gmail so bank and card alert emails become entries, and the alerts that need a decision.
// Everyone can connect their own Gmail; what gets added follows the same rules as adding by hand (the server checks).
import { useEffect, useState } from "react";
import { api } from "../../api.js";
import { day, money } from "../../format.js";

const when = (d) => new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default function GmailSection({ ws }) {
    const [g, setG] = useState(null);
    const [alerts, setAlerts] = useState([]);
    const [note, setNote] = useState(ws.gmailNote || "");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [editSenders, setEditSenders] = useState(false);
    const load = async () => {
        try {
            const s = await api("/gmail");
            setG(s);
            setAlerts(s.connected ? await api("/gmail/alerts") : []);
        } catch (e) {
            setError(e.message);
        }
    };
    useEffect(() => {
        load();
    }, []);
    const run = async (fn) => {
        setNote("");
        setError("");
        setBusy(true);
        try {
            await fn();
        } catch (e) {
            setError(e.message);
        } finally {
            setBusy(false);
        }
    };
    if (!g) return error ? <section className="card"><h2>Bank alerts from Gmail</h2><p className="error">{error}</p></section> : null;
    const accounts = (ws.data.accounts || []).filter((a) => a.usable);
    const numbered = accounts.filter((a) => a.alertDigits);
    return (
        <section className="card gmail">
            <h2>Bank alerts from Gmail</h2>
            {!g.ready ? (
                <p className="dim">Not set up on this server yet.</p>
            ) : !g.connected ? (
                <>
                    <p>
                        Connect your Gmail and the debit and credit alerts your bank and card send are added as entries for you. ManeLekka
                        only reads emails from banks, keeps just the amount, date and who was paid, and never sends email from your account.
                    </p>
                    <button type="button" disabled={busy} onClick={() => run(async () => (location.href = (await api("/gmail/connect", {})).url))}>
                        Connect Gmail
                    </button>
                </>
            ) : (
                <>
                    <p>
                        Reading alerts in {g.email}
                        {g.lastSyncAt ? `, last checked ${when(g.lastSyncAt)}.` : "."} New alerts are checked when you open the app and once a day.
                    </p>
                    {g.error && <p className="error">{g.error}</p>}
                    {!numbered.length && (
                        <p className="dim">
                            Tell it which account is which: edit an account under Accounts and enter the number the alerts show (2007 for
                            "Card XX2007"). Alerts for other numbers wait below.
                        </p>
                    )}
                    <div className="form-actions">
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                                run(async () => {
                                    const r = await api("/gmail/sync", { force: true });
                                    await load();
                                    if (r.added) await ws.send("/gmail"); // refresh the overview
                                    setNote(
                                        r.error
                                            ? ""
                                            : `Read ${r.read} new email${r.read === 1 ? "" : "s"}: ${r.added} added, ${r.duplicates} already there, ${r.review} to check.`,
                                    );
                                })
                            }
                        >
                            Check now
                        </button>
                        {g.error && (
                            <button type="button" className="ghost" disabled={busy} onClick={() => run(async () => (location.href = (await api("/gmail/connect", {})).url))}>
                                Connect again
                            </button>
                        )}
                        <button type="button" className="ghost" onClick={() => setEditSenders(!editSenders)}>
                            Bank senders
                        </button>
                        <button
                            type="button"
                            className="ghost danger-text"
                            disabled={busy}
                            onClick={() => ws.confirmDo("Stop reading Gmail? Entries already added stay.", () => run(async () => { await api("/gmail/disconnect", {}); await load(); }))}
                        >
                            Disconnect
                        </button>
                    </div>
                    {editSenders && (
                        <form
                            className="senders"
                            onSubmit={(e) => {
                                e.preventDefault();
                                const senders = new FormData(e.target).get("senders");
                                run(async () => {
                                    await api("/gmail/senders", { senders }, "PATCH");
                                    await load();
                                    setEditSenders(false);
                                    setNote("Saved. The next check reads these too.");
                                });
                            }}
                        >
                            <p className="dim">
                                Alerts from most Indian banks and card issuers are read already. If yours is missing, add the address its
                                alerts come from, or just its domain (one per line).
                            </p>
                            <textarea name="senders" rows={3} defaultValue={g.senders.join("\n")} placeholder="alerts@mybank.com" aria-label="Extra bank senders" />
                            <div className="form-actions">
                                <button disabled={busy}>Save</button>
                                <button type="button" className="ghost" onClick={() => setEditSenders(false)}>Cancel</button>
                            </div>
                        </form>
                    )}
                    {!!g.senders.length && !editSenders && <p className="dim">Also reading: {g.senders.join(", ")}</p>}
                    {!!alerts.length && (
                        <>
                            <h3>To check ({alerts.length})</h3>
                            {alerts.map((a) => (
                                <Pending key={a.id} a={a} accounts={accounts} ws={ws} run={run} reload={load} />
                            ))}
                        </>
                    )}
                </>
            )}
            {note && <p className="ok">{note}</p>}
            {error && <p className="error">{error}</p>}
        </section>
    );
}

/** One alert waiting for a decision: pick the account and category, or dismiss it. */
function Pending({ a, accounts, ws, run, reload }) {
    const names = ws.data.categories?.[a.direction] || [];
    const usable = accounts.filter((x) => a.direction === "out" || x.canRules); // income needs a house owner
    return (
        <form
            className="row pending-alert"
            onSubmit={(e) => {
                e.preventDefault();
                const v = Object.fromEntries(new FormData(e.target));
                run(async () => {
                    await ws.send(`/gmail/alerts/${a.id}`, v);
                    await reload();
                });
            }}
        >
            <span>
                {day(a.date)} · <strong>{a.direction === "in" ? "+" : "−"}{money(a.amount)}</strong> · {a.description}
                <small className="dim"> {a.reason}</small>
            </span>
            <select name="accountId" aria-label="Account" required defaultValue="">
                <option value="" disabled>Account</option>
                {usable.map((x) => (
                    <option key={x.id} value={x.id}>{x.name}</option>
                ))}
            </select>
            <select name="category" aria-label="Category" defaultValue={names.includes("Other") ? "Other" : names[0]}>
                {names.map((n) => (
                    <option key={n}>{n}</option>
                ))}
            </select>
            <button>Add</button>
            <button
                type="button"
                className="ghost"
                onClick={() => run(async () => { await api(`/gmail/alerts/${a.id}`, null, "DELETE"); await reload(); })}
            >
                Dismiss
            </button>
        </form>
    );
}
