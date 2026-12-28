// The chat at the top of Home. It greets, adds entries from a plain sentence ("veggies 240 and an auto for 80 yesterday")
// and answers questions about the figures. The server has Gemini read the sentence, then looks the figures up itself
// (chatService). Without AI, or when it is busy, simple sentences still work through the rules in quickAdd.js.
import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { day, money, moneyIn, rupees } from "../format.js";
import { findAccount, parseEntry } from "../quickAdd.js";
import { Dots } from "./Loading.jsx";
import DraftCard, { coveredNote } from "./DraftCard.jsx";

const QUESTION = /\?\s*$|^\s*(where|what|how|why|when|which|who|show|compare|did|do|is|are|am|can|list|tell)\b/i;
const localDay = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const hello = () => {
    const h = new Date().getHours();
    return h < 5 ? "Hello" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};

/** One line on the month being shown, from the figures already on screen. */
function monthLine(data, month) {
    const name = new Date(month + "-01").toLocaleDateString("en-IN", { month: "long", timeZone: "UTC" });
    const top = data.spend[0];
    if (!(data.totals.costs > 0) || !top) return `Nothing is recorded as spent in ${name} yet.`;
    const whose = data.scope === "mine" ? "You have" : "The house has";
    return `${whose} spent ${rupees(data.totals.costs)} in ${name}${month === localDay().slice(0, 7) ? " so far" : ""}, most of it on ${top.name} (${rupees(top.amount)}).`;
}

export default function Chat({ ws }) {
    const { data, send, sel, month } = ws;
    const usable = data.canAdd ? data.accounts.filter((a) => a.usable) : [];
    const [text, setText] = useState("");
    const [msgs, setMsgs] = useState([]); // {id, from: "me" | "bot", text, draft?, result?, answer?}
    const [busy, setBusy] = useState(false);
    const list = useRef(null);
    const next = useRef(1);
    useEffect(() => {
        list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" });
    }, [msgs, busy]);
    if (!data.ai && !usable.length) return null;

    const bot = (m) => ({ id: next.current++, from: "bot", ...m });
    // A new message closes any card that is still open, so only the latest ones can be saved.
    const say = (said) =>
        setMsgs((old) => [...old.map((m) => (m.draft && !m.result ? { ...m, result: "Not saved." } : m)), { id: next.current++, from: "me", text: said }]);
    const reply = (...more) => setMsgs((old) => [...old, ...more]);
    // Closes a card and puts the answer right after it, even if more was typed meanwhile.
    const finish = (id, result, after) =>
        setMsgs((old) => old.flatMap((m) => (m.id === id ? [{ ...m, result }, ...(after ? [bot({ text: after })] : [])] : [m])));

    /** The rules: one entry with an amount, or a hint. */
    const byRules = (said) => {
        if (!usable.length || QUESTION.test(said)) return bot({ text: data.ai ? "I can't answer questions just now. Try again in a minute." : "I can only add entries here. AI is not switched on for this app." });
        const r = parseEntry(said, { categories: data.categories, accounts: usable, canIncome: data.canIncome, lastAccountId: localStorage.lastAccount });
        if (r.error) return bot({ text: r.error });
        return bot({ text: r.categoryGuessed ? "Here's what I got. I couldn't tell the category, so please pick one:" : "Here's what I got. Check it and save:", draft: r });
    };

    /** An entry the AI read, as a card: with an account, and the amount in that account's currency. */
    const toCard = (e) => {
        const named = e.account && findAccount(e.account, usable);
        const other = e.foreign;
        const account = named ?? (other && usable.find((a) => a.currency === other.currency)) ?? usable.find((a) => a.id === localStorage.lastAccount) ?? usable[0];
        const names = data.categories[e.direction];
        const same = other && account.currency === other.currency;
        const hints = [
            !e.category && "I couldn't tell the category, so please pick one.",
            e.account && !named && `I don't know an account called "${e.account}", so check the account.`,
            other && !same && (other.home ? `${moneyIn(other.amount, other.currency)} is about ${money(other.home)}.` : `The amount is in ${other.currency}. Enter what it comes to in ${data.currency}.`),
        ].filter(Boolean);
        return {
            hints,
            draft: {
                amount: same || !other ? e.amount : other.home ?? "",
                direction: e.direction,
                category: e.category ?? (names.includes("Other") ? "Other" : names[0]),
                accountId: account.id,
                date: e.date,
                note: other && !same ? `${e.note} (${moneyIn(other.amount, other.currency)})` : e.note,
            },
        };
    };

    const ask = async (said) => {
        said = said.trim();
        if (!said || busy) return;
        setText("");
        const earlier = msgs.filter((m) => m.from === "me").slice(-3).map((m) => m.text);
        say(said);
        if (!data.ai) return reply(byRules(said));
        setBusy(true);
        try {
            const r = await api(`/orgs/${sel}/chat`, { message: said, earlier, today: localDay(), month, scope: data.scope });
            if (r.kind === "ask") reply(...r.answers.map((a) => bot({ text: a.text, answer: a })));
            else if (r.kind === "transfer") reply(bot({ text: "To move money between your own accounts, use Add expense below and choose Own transfer as the type." }));
            else if (r.kind !== "add") reply(bot({ text: "I can add what you spent or received, if you give me an amount, and answer questions about your figures: totals, categories, comparisons, trends, the biggest payments and balances." }));
            else if (!usable.length) reply(bot({ text: data.canAdd ? "Add an account in Settings first, then I can save entries to it." : "You can look at this house but not add to it." }));
            else {
                const income = r.entries.filter((e) => e.direction === "in" && !data.canIncome).length;
                const cards = r.entries.filter((e) => e.direction === "out" || data.canIncome).map(toCard);
                reply(
                    ...(income ? [bot({ text: "You can add expenses only. Ask the house owner to add income." })] : []),
                    ...cards.map(({ hints, draft }, i) =>
                        bot({ text: [i ? "" : cards.length > 1 ? `I read ${cards.length} entries. Check each one and save it.` : "Here's what I got. Check it and save.", ...hints].filter(Boolean).join(" "), draft }),
                    ),
                );
            }
        } catch (e) {
            const m = byRules(said);
            reply(m.draft ? m : bot({ text: e.message }));
        }
        setBusy(false);
    };

    const save = (id) => async (v) => {
        const done = await send("/txns", {
            accountId: v.accountId,
            date: v.date,
            amount: v.amount,
            category: v.category,
            note: v.note,
            direction: v.direction,
            kind: "normal",
            rate: v.rate,
        });
        localStorage.lastAccount = v.accountId;
        const cur = usable.find((a) => a.id === v.accountId)?.currency;
        const shown = cur && cur !== data.currency ? moneyIn(Number(v.amount), cur) : rupees(Number(v.amount));
        finish(id, `Saved: ${shown} ${v.direction === "in" ? "income" : "expense"} for ${v.category}${v.note ? `, "${v.note}"` : ""}.`, done.covered && coveredNote(done.covered));
    };

    const examples = [
        ...(data.ai ? ["Where am I spending a lot this month?", "What went up since last month?"] : []),
        ...(usable.length ? [data.ai ? "Vegetables 240 and an auto for 80 yesterday" : "Spent 300 on groceries", data.canIncome ? "Salary 50000 credited" : "2k petrol yesterday"] : []),
    ];

    return (
        <section className="card chat">
            <h2>{hello()}, {data.me}</h2>
            <p className="chat-line">
                {monthLine(data, month)} {data.ai ? (usable.length ? "Ask me anything about it, or tell me what you spent." : "Ask me anything about it.") : "Tell me what you spent."}
            </p>
            {msgs.length > 0 && (
                <div className="chat-log" ref={list} aria-live="polite">
                    {msgs.map((m) => (
                        <div key={m.id} className={"bubble " + m.from}>
                            {m.text && <p>{m.text}</p>}
                            {m.answer && <Answer a={m.answer} />}
                            {m.draft &&
                                (m.result ? (
                                    <p className="result">{m.result}</p>
                                ) : (
                                    <DraftCard draft={m.draft} data={data} usable={usable} onSave={save(m.id)} onCancel={() => finish(m.id, "Not saved.")} />
                                ))}
                        </div>
                    ))}
                    {busy && <div className="bubble bot"><Dots label="Looking it up" /></div>}
                </div>
            )}
            {msgs.length === 0 && (
                <div className="chips">
                    {examples.map((x) => (
                        <button key={x} type="button" className="ghost" onClick={() => ask(x)}>{x}</button>
                    ))}
                </div>
            )}
            <form className="chat-input" onSubmit={(e) => (e.preventDefault(), ask(text))}>
                <input
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    maxLength={300}
                    aria-label="Message"
                    placeholder={!data.ai ? "Type an expense or income..." : usable.length ? "Ask a question, or type what you spent..." : "Ask a question..."}
                />
                <button aria-label="Send" disabled={!text.trim() || busy}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M5 12h14M13 6l6 6-6 6" />
                    </svg>
                </button>
            </form>
            {data.ai && (
                <p className="chat-privacy"><small>
                    Google's Gemini reads what you type here, and Google may keep and review it, so leave out anything private. Your figures are not sent: the app looks them up itself.
                </small></p>
            )}
        </section>
    );
}

/** The figures behind an answer: bars, the entries, and where they come from. */
function Answer({ a }) {
    const max = Math.max(...a.rows.map((r) => Math.abs(r.amount ?? 0)), 1);
    return (
        <>
            {a.rows.length > 1 && (
                <ul className="answer-rows">
                    {a.rows.map((r) => (
                        <li key={r.label}>
                            <span>{r.label}</span>
                            <b>{r.amount == null ? "Nothing recorded" : rupees(r.amount)}</b>
                            <i aria-hidden="true" style={{ width: (Math.max(0, r.amount ?? 0) * 100) / max + "%" }} />
                        </li>
                    ))}
                </ul>
            )}
            {a.entries.length > 0 && (
                <details className="answer-entries">
                    <summary>{a.entries.length === 1 ? "Show the entry" : `Show ${a.entries.length} entries`}</summary>
                    <ul>
                        {a.entries.map((e) => (
                            <li key={e.id}>
                                <span>{e.what}<small className="dim">{day(e.date)}, {e.category}, {e.account}</small></span>
                                <b>{money(e.amount)}</b>
                            </li>
                        ))}
                    </ul>
                </details>
            )}
            {a.source && <p className="answer-source"><small>{a.source}</small></p>}
        </>
    );
}
