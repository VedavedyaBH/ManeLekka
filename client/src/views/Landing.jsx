// The page visitors see before signing in: what ManeLekka does, short clips of it in use
// (each shown on a desktop browser and a phone), and a form to request an invite.
// Clips live in public/media as <name>-desktop.mp4 and <name>-phone.mp4, stills as <name>-desktop.webp and
// <name>-phone.webp, all taken from the real app with made-up data.
// Look: full-width tiles that alternate light and dark, one blue for everything clickable (landing.css).
import { useEffect, useRef, useState } from "react";
import Form from "../components/Form.jsx";
import { api } from "../api.js";

const STILLS = ["import", "smart", "balance"]; // sections shown with a picture instead of a clip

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

// Shown as two cards, without pictures.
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

const IMPORT = {
    id: "import",
    pill: "Bank statements",
    title: "Import your bank and card statements",
    text: "Pick a PDF passbook or credit card statement. ManeLekka reads it, writes each line as a plain sentence and suggests a category. You tick what to keep.",
    points: [
        ["Read on your device", "The PDF and its password never leave your phone or computer. Only the entries you approve are saved."],
        ["Most Indian banks", "HDFC, SBI, ICICI, Axis, Kotak, IDFC FIRST, Bank of Baroda, PNB, Canara and more. Passbooks and card statements, with income, expenses and card bill payments told apart."],
        ["Your own rules", "Tell it once that a Paytm autopay is an investment, and every statement after files it there."],
        ["Fix anything later", "Change an entry's date, account, category or description, or remove a whole import in one go."],
    ],
};

const SMART = {
    id: "smart",
    pill: "Smart insights",
    title: "Your money, explained",
    text: "Stop guessing where the month went. ManeLekka spots what changed, sorts the mess and shows you where you could save.",
    points: [
        ["A monthly summary you'll actually read", "What went up, what went down and simple ideas to spend less, in plain words."],
        ["Card spending, counted once", "Add your bank and card statements. ManeLekka matches each bill to its purchases, so you see what you really spent."],
        ["Goodbye, \"Other\"", "Let AI put unsorted expenses in the right place, and suggest a new category when you need one."],
        ["See inside your Amazon orders", "One payment becomes groceries, health and home, item by item. Only you see what you bought."],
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

// The full-width tiles, top to bottom, with their background. The change of colour divides them.
const TILES = [
    [BLOCKS[0], "dark"],
    [IMPORT, "parchment"],
    [SMART, "dark"],
    [BALANCE, "light"],
];
const PRIVACY = BLOCKS[1]; // after the cards
const LINKS = [...TILES.map(([b]) => b), ...MORE, PRIVACY];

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

/** One screen of the app: a clip, or a picture for the sections without one. */
function Screen({ file, label }) {
    if (STILLS.some((s) => file.startsWith(s))) return <img src={`/media/${file}.webp`} alt={label} loading="lazy" />;
    return <Clip src={`/media/${file}.mp4`} poster={`/media/${file}.jpg`} label={label} />;
}

/** The app on a computer, with the phone overlapping its corner. */
function Showcase({ name, title }) {
    return (
        <div className="lp-show lp-reveal lp-reveal-show">
            <div className="lp-screen">
                <Screen file={`${name}-desktop`} label={`${title}, on a computer`} />
            </div>
            <div className="lp-phone">
                <Screen file={`${name}-phone`} label={`${title}, on a phone`} />
            </div>
        </div>
    );
}

/** A full-width section: headline, one line, the product, then what it does. tone: light | parchment | dark. */
function Tile({ b, tone }) {
    return (
        <section id={b.id} className={`lp-tile lp-${tone}`}>
            <div className="lp-wrap">
                <h2 className="lp-reveal">{b.title}</h2>
                <p className="lp-lead lp-reveal lp-d1">{b.text}</p>
                <Showcase name={b.id} title={b.title} />
                <ul className={`lp-points lp-reveal lp-n${b.points.length}`}>
                    {b.points.map(([h, t]) => (
                        <li key={h}>
                            <b>{h}</b>
                            <span>{t}</span>
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
}

/** The house from the app's icon, in the colour of the text around it. */
function Mark() {
    return (
        <svg viewBox="8 8 48 48" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10 31 32 12l22 19M17 30v22h30V30" />
        </svg>
    );
}

/**
 * Section animations: elements marked .lp-reveal fade and slide in when they scroll into view.
 * In-page links scroll smoothly and replay the target section's animation.
 * Nothing moves for people who ask their device for reduced motion (see styles.css).
 */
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
        const phone = matchMedia("(max-width: 833px)");
        const still = matchMedia("(prefers-reduced-motion: reduce)");
        const PEEK = 14; // px of the first card left showing above the second
        let frame = 0;
        const measure = () => {
            // read the spread-out distance between the two cards
            const stacked = el.classList.contains("deck");
            el.classList.remove("deck");
            const [first, second] = el.children;
            second.style.transition = "none"; // or the distance is read halfway through the slide
            el.style.setProperty("--lift", `${second.offsetTop - first.offsetTop - PEEK}px`);
            if (stacked) el.classList.add("deck");
            void second.offsetTop;
            second.style.transition = "";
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
    const [menu, setMenu] = useState(false); // the links on small screens
    const deck = useRef(null);
    useDeck(deck);
    return (
        <div className="lp" ref={root}>
            <header className="lp-nav" id="top">
                <div className="lp-nav-in">
                    <a className="lp-logo" href="#top" aria-label="ManeLekka, top of the page">
                        <Mark />
                    </a>
                    <nav id="lp-links" className={menu ? "lp-links open" : "lp-links"} aria-label="Sections" onClick={() => setMenu(false)}>
                        {LINKS.map((b) => (
                            <a key={b.id} href={`#${b.id}`}>
                                {b.pill}
                            </a>
                        ))}
                    </nav>
                    <button className="lp-nav-btn" onClick={() => onSignIn()}>
                        Sign in
                    </button>
                    <button className="lp-nav-btn lp-menu" aria-label="Menu" aria-expanded={menu} aria-controls="lp-links" onClick={() => setMenu(!menu)}>
                        <svg viewBox="0 0 18 18" width="18" height="18" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true">
                            <path d={menu ? "M4 4l10 10M14 4 4 14" : "M2 6h14M2 12h14"} />
                        </svg>
                    </button>
                </div>
            </header>
            <div className="lp-subnav">
                <div className="lp-subnav-in">
                    <a className="lp-name" href="#top">
                        ManeLekka
                    </a>
                    <button className="lp-link lp-code" onClick={() => onSignIn("register")}>
                        I have an invite code
                    </button>
                    <a className="lp-btn lp-small-btn" href="#request">
                        Request an invite
                    </a>
                </div>
            </div>

            <section className="lp-tile lp-light lp-hero">
                <div className="lp-wrap">
                    <h1 className="lp-reveal">Household money, run like a company.</h1>
                    <p className="lp-lead lp-reveal lp-d1">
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

            {TILES.map(([b, tone]) => (
                <Tile key={b.id} b={b} tone={tone} />
            ))}

            <section className="lp-tile lp-parchment lp-more">
                <div className="lp-wrap lp-more-grid deck" ref={deck}>
                    {MORE.map((b, i) => (
                        <article key={b.id} id={b.id} className={`lp-card lp-reveal lp-d${i}`}>
                            <h2>{b.title}</h2>
                            <p className="lp-sub">{b.text}</p>
                            <ul className="lp-list">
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

            <Tile b={PRIVACY} tone="dark" />

            <section className="lp-tile lp-parchment lp-numbers">
                <div className="lp-wrap lp-num-row">
                    {NUMBERS.map(([n, t], i) => (
                        <div key={t} className={`lp-reveal lp-d${i}`}>
                            <strong>{n}</strong>
                            <span>{t}</span>
                        </div>
                    ))}
                </div>
            </section>

            <section className="lp-tile lp-light lp-request" id="request">
                <div className="lp-wrap">
                    <div className="lp-ask lp-reveal">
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
                    <span>ManeLekka</span>
                    <span>Household accounts, run like a company group.</span>
                </div>
            </footer>
        </div>
    );
}
