// The page visitors see before signing in: what ManeLekka does, short clips of it in use
// (each shown on a desktop browser and a phone), and a form to request an invite.
// Clips live in public/media as <name>-desktop.mp4 and <name>-phone.mp4, recorded from the real app.
import { useEffect, useRef, useState } from "react";
import Form from "../components/Form.jsx";
import { api } from "../api.js";

const HERO = "quick-add";

const BLOCKS = [
    {
        id: "overview",
        pill: "Overview",
        title: "See where the money went",
        text: "Income, expenses and net for the month, for one house or the whole family.",
        points: [
            ["Six-month trend", "Spot the expensive months at a glance."],
            ["Spending by category", "Groceries, rent, school fees, and the rest."],
            ["Every entry listed", "Filter by month and see who spent what."],
        ],
    },
    {
        id: "roles",
        pill: "Privacy",
        title: "Everyone sees only their part",
        text: "A house owner sees their houses. Members see the house's expenses. Private accounts stay private.",
        points: [
            ["Private, summary or shared", "Choose what others see for each account."],
            ["Family name, not family details", "House owners see where they belong, not everything in it."],
            ["Share totals with another family", "Revenue, costs or net, only what you pick."],
        ],
    },
];

// Shown as text cards, without clips, to keep the page light.
const MORE = [
    {
        id: "houses",
        pill: "Houses and people",
        title: "Run your family like a company group",
        text: "Your family is the group. Add houses under it, add people to each house, and give every person a role.",
        points: [
            ["Houses inside houses", "Main house, farm house, a flat in the city."],
            ["Roles that make sense", "Super Owner, house owner, member and viewer."],
            ["Bank accounts per house", "Personal or joint, each with its own sharing."],
        ],
    },
    {
        id: "report",
        pill: "Statements",
        title: "Statements for the month and the quarter",
        text: "An income statement, category by category, with each person's contribution, and the balance sheet underneath.",
        points: [
            ["Month and quarter", "Side by side, with the change from last month."],
            ["Who contributed", "Income and expenses split by person."],
            ["Print or save as PDF", "Ready for the family meeting."],
        ],
    },
];

// Statement import gets a card of its own above the two-card deck (the deck is built for two).
const IMPORT = {
    id: "import",
    pill: "Bank statements",
    title: "Import your bank and card statements",
    text: "Pick a PDF passbook or credit card statement. ManeLekka reads it, writes each line as a plain sentence and suggests a category. You tick what to keep.",
    points: [
        ["Read on your device", "The PDF and its password never leave your phone or computer. Only the entries you approve are saved."],
        ["HDFC, SBI, ICICI, Karnataka Bank", "Passbooks and card statements, with income, expenses and card bill payments told apart."],
        ["Your own rules", "Tell it once that a Paytm autopay is an investment, and every statement after files it there."],
        ["Fix anything later", "Change an entry's date, account, category or description, or remove a whole import in one go."],
    ],
};

const BALANCE = {
    id: "balance",
    pill: "Balance sheet",
    title: "A balance sheet for your home",
    text: "Cash and bank, investments and borrowings, added up to your net assets, the way a company keeps its books.",
    points: [
        ["Investments and loans that keep up", "Every SIP you record adds to your mutual funds. Every EMI pays the loan down."],
        ["Yours and the family's", "Everyone sees their own balance sheet. Owners also see the whole house's."],
        ["In the monthly report", "The income statement and the balance sheet, ready to print."],
    ],
};

// Open sections (no card): heading and text beside the points, on alternate sides (lp-flip).
const WIDE = [IMPORT, BALANCE];

const NUMBERS = [
    ["4", "roles, from Super Owner to viewer"],
    ["3", "sharing levels for every account"],
    ["1 line", "to add an expense"],
    ["0", "ads, ever"],
];

/** A looping, muted clip. Plays only while on screen, to save data and battery. */
function Clip({ src, poster, label }) {
    const ref = useRef(null);
    useEffect(() => {
        const video = ref.current;
        const watch = new IntersectionObserver(
            ([e]) => (e.isIntersecting ? video.play().catch(() => {}) : video.pause()),
            { threshold: 0.25 },
        );
        watch.observe(video);
        return () => watch.disconnect();
    }, []);
    return <video ref={ref} src={src} poster={poster} muted loop playsInline preload="metadata" aria-label={label} />;
}

/** The desktop clip in a browser window, with the phone clip overlapping its corner. */
function Showcase({ name, title }) {
    return (
        <div className="lp-show lp-reveal lp-reveal-show">
            <div className="lp-browser">
                <div className="lp-browser-bar">
                    <i />
                    <i />
                    <i />
                    <span>manelekka</span>
                </div>
                <Clip src={`/media/${name}-desktop.mp4`} poster={`/media/${name}-desktop.jpg`} label={`${title}, on a computer`} />
            </div>
            <div className="lp-phone">
                <Clip src={`/media/${name}-phone.mp4`} poster={`/media/${name}-phone.jpg`} label={`${title}, on a phone`} />
            </div>
        </div>
    );
}

/**
 * Section animations: elements marked .lp-reveal fade and slide in when they scroll into view.
 * In-page links scroll smoothly and replay the target section's animation.
 * Nothing moves for people who ask their device for reduced motion (see styles.css).
 */
/** A faint double helix drawn behind the feature sections. It runs diagonally, so on wide screens it weaves through
 *  the gap between heading and points in each (those swap sides). Sized to its box with a ResizeObserver. */
function Helix() {
    const box = useRef(null);
    const [size, setSize] = useState(null);
    useEffect(() => {
        const el = box.current;
        const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    let shapes = null;
    if (size && size.h > 0) {
        const { w, h } = size;
        const narrow = w < 820;
        const [x0, x1] = narrow ? [w / 2, w / 2] : [w * 0.44, w * 0.56]; // centre line, top to bottom
        const amp = narrow ? Math.min(70, w * 0.2) : 56;
        const period = narrow ? 260 : 300;
        const at = (y, side) => {
            const t = y / h;
            return x0 + (x1 - x0) * t + side * amp * Math.sin((2 * Math.PI * y) / period);
        };
        const strand = (side) => {
            let d = "";
            for (let y = 0; y <= h; y += 6) d += (y ? "L" : "M") + at(y, side).toFixed(1) + " " + y;
            return d;
        };
        const rungs = [];
        for (let y = 14; y < h; y += 24) {
            const depth = Math.abs(Math.cos((2 * Math.PI * y) / period)); // 1 where the strands are far apart
            rungs.push(<line key={y} x1={at(y, 1)} y1={y} x2={at(y, -1)} y2={y} strokeOpacity={0.25 + 0.75 * depth} />);
        }
        shapes = (
            <>
                <defs>
                    <linearGradient id="lp-helix-fade" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="#fff" stopOpacity="0" />
                        <stop offset=".12" stopColor="#fff" stopOpacity="1" />
                        <stop offset=".88" stopColor="#fff" stopOpacity="1" />
                        <stop offset="1" stopColor="#fff" stopOpacity="0" />
                    </linearGradient>
                    <mask id="lp-helix-mask">
                        <rect width={w} height={h} fill="url(#lp-helix-fade)" />
                    </mask>
                </defs>
                <g mask="url(#lp-helix-mask)">
                    <g className="lp-helix-rungs">{rungs}</g>
                    <path className="lp-helix-a" d={strand(1)} />
                    <path className="lp-helix-b" d={strand(-1)} />
                </g>
            </>
        );
    }
    return (
        <div className="lp-helix" ref={box} aria-hidden="true">
            {size && (
                <svg width={size.w} height={size.h}>
                    {shapes}
                </svg>
            )}
        </div>
    );
}

function useReveal(root) {
    useEffect(() => {
        const items = [...root.current.querySelectorAll(".lp-reveal")];
        if (!("IntersectionObserver" in window)) return items.forEach((el) => el.classList.add("in"));
        const watch = new IntersectionObserver(
            (entries) =>
                entries.forEach((e) => {
                    if (e.isIntersecting) {
                        e.target.classList.add("in");
                        watch.unobserve(e.target);
                    }
                }),
            { threshold: 0.15, rootMargin: "0px 0px -40px 0px" },
        );
        items.forEach((el) => watch.observe(el));
        const jump = (event) => {
            const link = event.target.closest('a[href^="#"]');
            const target = link && root.current.querySelector(link.getAttribute("href"));
            if (!target) return;
            event.preventDefault();
            const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
            target.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
            history.replaceState(null, "", link.getAttribute("href"));
            if (!smooth) return;
            // replay the section's entrance once the scroll has mostly arrived
            const parts = target.matches(".lp-reveal") ? [target] : [...target.querySelectorAll(".lp-reveal")];
            setTimeout(() => {
                parts.forEach((el) => el.classList.remove("in"));
                void target.offsetWidth; // restart the transition
                parts.forEach((el) => el.classList.add("in"));
            }, 350);
        };
        root.current.addEventListener("click", jump);
        const node = root.current;
        return () => {
            watch.disconnect();
            node.removeEventListener("click", jump);
        };
    }, []);
}

/**
 * Phones only: the two text cards start stacked like a deck (the second covers the first, whose top edge peeks
 * out) and slide apart once they are scrolled well into view. Scrolling back up stacks them again.
 * Desktop, and anyone who asks for reduced motion, sees them side by side or one under the other as usual.
 */
function useDeck(grid) {
    useEffect(() => {
        const el = grid.current;
        const phone = matchMedia("(max-width: 820px)");
        const still = matchMedia("(prefers-reduced-motion: reduce)");
        const PEEK = 14; // px of the first card left showing above the second
        let frame = 0;
        const measure = () => {
            // read the spread-out distance between the two cards (no frame passes, so nothing animates)
            const stacked = el.classList.contains("deck");
            el.classList.remove("deck");
            const [first, second] = el.children;
            el.style.setProperty("--lift", `${second.offsetTop - first.offsetTop - PEEK}px`);
            if (stacked) el.classList.add("deck");
        };
        const update = () => {
            frame = 0;
            if (!phone.matches || still.matches) return el.classList.remove("deck");
            const top = el.getBoundingClientRect().top;
            if (top < innerHeight * 0.4) el.classList.remove("deck"); // scrolled down: show both
            else if (top > innerHeight * 0.75) el.classList.add("deck"); // back above: stack again
        };
        const onScroll = () => frame || (frame = requestAnimationFrame(update));
        const onResize = () => (measure(), update());
        measure();
        update();
        // card heights change once the web font arrives, so measure again whenever a card resizes
        const sizes = new ResizeObserver(() => measure());
        [...el.children].forEach((card) => sizes.observe(card));
        addEventListener("scroll", onScroll, { passive: true });
        addEventListener("resize", onResize);
        return () => {
            removeEventListener("scroll", onScroll);
            removeEventListener("resize", onResize);
            sizes.disconnect();
            cancelAnimationFrame(frame);
        };
    }, []);
}

export default function Landing({ onSignIn }) {
    const [sent, setSent] = useState("");
    const root = useRef(null);
    useReveal(root);
    const deck = useRef(null);
    useDeck(deck);
    return (
        <div className="lp" ref={root}>
            <header className="lp-nav">
                <div className="lp-wrap lp-nav-in">
                    <a className="lp-logo" href="#top">
                        <img src="/favicon.svg" alt="" width="26" height="26" />
                        ManeLekka
                    </a>
                    <nav className="lp-links">
                        <a href="#how">How it works</a>
                        <a href="#request">Request an invite</a>
                    </nav>
                    <div className="lp-nav-actions">
                        <button className="lp-btn lp-ghost" onClick={() => onSignIn()}>
                            Sign in
                        </button>
                    </div>
                </div>
            </header>

            <section className="lp-hero" id="top">
                <div className="lp-wrap">
                    <p className="lp-eyebrow">ManeLekka</p>
                    <h1 className="lp-reveal">Household money, run like a company.</h1>
                    <p className="lp-sub lp-reveal lp-d1">
                        Income and expenses across houses, people and bank accounts, with the right view for
                        everyone in the family.
                    </p>
                    <p className="lp-ctas lp-reveal lp-d2">
                        <a className="lp-btn" href="#request">
                            Request an invite
                        </a>
                        <button className="lp-btn lp-ghost" onClick={() => onSignIn()}>
                            Sign in
                        </button>
                    </p>
                    <Showcase name={HERO} title="Adding an expense in one line" />
                    <p className="lp-caption">Type "Spent 300 on food". ManeLekka fills in the rest.</p>
                </div>
            </section>

            <section className="lp-pills" id="how">
                <div className="lp-wrap">
                    <h2 className="lp-reveal">Built for every part of home money</h2>
                    <div className="lp-pill-row lp-reveal lp-d1">
                        <a href="#top">Quick add</a>
                        {[BLOCKS[0], ...WIDE, ...MORE, BLOCKS[1]].map((b) => (
                            <a key={b.id} href={`#${b.id}`}>
                                {b.pill}
                            </a>
                        ))}
                    </div>
                </div>
            </section>

            {BLOCKS.map((b, i) => (
                <section key={b.id} id={b.id} className={i % 2 ? "lp-block lp-alt" : "lp-block"}>
                    <div className="lp-wrap lp-block-in">
                        <div className="lp-copy lp-reveal">
                            <h2>{b.title}</h2>
                            <p className="lp-sub">{b.text}</p>
                            <ul className="lp-points">
                                {b.points.map(([h, t]) => (
                                    <li key={h}>
                                        <b>{h}</b>
                                        <span>{t}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                        <Showcase name={b.id} title={b.title} />
                    </div>
                </section>
            ))}

            <div className="lp-features">
            <Helix />
            {WIDE.map((c, i) => (
                <section key={c.id} id={c.id} className={i % 2 ? "lp-feature lp-flip" : "lp-feature"}>
                    <div className="lp-wrap lp-feature-in lp-reveal">
                        <div>
                            <h2>{c.title}</h2>
                            <p className="lp-sub">{c.text}</p>
                        </div>
                        <ul className="lp-feature-points">
                            {c.points.map(([h, t]) => (
                                <li key={h}>
                                    <b>{h}</b>
                                    <span>{t}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                </section>
            ))}
            </div>

            <section className="lp-more">
                <div className="lp-wrap lp-more-grid deck" ref={deck}>
                    {MORE.map((b, i) => (
                        <article key={b.id} id={b.id} className={`lp-card lp-reveal lp-d${i}`}>
                            <h2>{b.title}</h2>
                            <p className="lp-sub">{b.text}</p>
                            <ul className="lp-points">
                                {b.points.map(([h, t]) => (
                                    <li key={h}>
                                        <b>{h}</b>
                                        <span>{t}</span>
                                    </li>
                                ))}
                            </ul>
                        </article>
                    ))}
                </div>
            </section>

            <section className="lp-numbers">
                <div className="lp-wrap lp-num-row">
                    {NUMBERS.map(([n, t], i) => (
                        <div key={t} className={`lp-reveal lp-d${i}`}>
                            <strong>{n}</strong>
                            <span>{t}</span>
                        </div>
                    ))}
                </div>
            </section>

            <section className="lp-request" id="request">
                <div className="lp-wrap">
                    <div className="lp-card lp-reveal">
                        <h2>Request an invite</h2>
                        <p className="lp-sub">
                            ManeLekka is invite only. Tell us who you are. If your request is approved, you'll get
                            a personal invite code by email.
                        </p>
                        {sent ? (
                            <p className="lp-done">{sent}</p>
                        ) : (
                            <Form
                                action="Request an invite"
                                onSubmit={async (v) => setSent((await api("/invites", v)).message)}
                                fields={[
                                    ["name", "Your name"],
                                    ["email", "Email", null, "email"],
                                    ["message", "A note (optional): who you are, how you'll use it"],
                                    ["website", "Leave this empty", null, "hidden"],
                                ]}
                            />
                        )}
                        <p className="lp-small">
                            Already have a code?{" "}
                            <button className="lp-link" onClick={() => onSignIn("register")}>
                                Create your account
                            </button>
                        </p>
                    </div>
                </div>
            </section>

            <footer className="lp-foot">
                <div className="lp-wrap lp-foot-in">
                    <span className="lp-logo">
                        <img src="/favicon.svg" alt="" width="20" height="20" />
                        ManeLekka
                    </span>
                    <span>Household accounts, run like a company group.</span>
                </div>
            </footer>
        </div>
    );
}
