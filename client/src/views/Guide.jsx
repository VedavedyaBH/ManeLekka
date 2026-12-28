// "Getting started": a plain-English walkthrough of what to do after signing in, from setting up
// houses to bringing in family members and sharing with another family. Opened from the menu
// and from the hint on the Overview. Static text: what each person can do is still decided by the server.
import { useState } from "react";

const STEPS = [
    ["setup", "Set up your family"],
    ["accounts", "Add bank accounts"],
    ["people", "Bring in family members"],
    ["money", "Record income and expenses"],
    ["reports", "Read the reports"],
    ["share", "Share with another family"],
    ["access", "Let a house owner view another house"],
    ["passwords", "Passwords"],
    ["phone", "Use it on your phone"],
];

/** A label the user will see on screen, shown the same way every time. */
const Ui = ({ children }) => <b className="ui">{children}</b>;

function CopyId({ id, name }) {
    const [copied, setCopied] = useState(false);
    return (
        <p className="guide-id">
            <span>
                ID of <b>{name}</b>:
            </span>
            <code>{id}</code>
            <button
                className="ghost"
                onClick={async () => {
                    await navigator.clipboard?.writeText(id);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1600);
                }}
            >
                {copied ? "Copied" : "Copy"}
            </button>
        </p>
    );
}

export default function Guide({ ws }) {
    const { org, sel, data, setView } = ws;
    const go = (id) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    return (
        <div className="guide">
            <section className="card guide-intro">
                <h1>Getting started</h1>
                <p>
                    ManeLekka works like a company group. Your <b>family</b> is the group at the top. Under it are{" "}
                    <b>houses</b>, each with its own people, bank accounts and entries. Everything you do applies to
                    whatever is selected in the <Ui>Organisation</Ui> list on the left (on a phone, at the top).
                </p>
                <p>
                    You are signed in as <b>{data?.role || "a member"}</b>
                    {org ? (
                        <>
                            {" "}
                            in <b>{org.name}</b>
                        </>
                    ) : null}
                    . Some steps below are only for the Super Owner or house owners; you only see the buttons you
                    can use.
                </p>
                <nav className="guide-toc" aria-label="Steps">
                    {STEPS.map(([id, title], i) => (
                        <button key={id} className="ghost" onClick={() => go(id)}>
                            <span>{i + 1}</span>
                            {title}
                        </button>
                    ))}
                </nav>
            </section>

            <section className="card" id="setup">
                <h2>
                    <span className="step">1</span>Set up your family
                </h2>
                <p className="who">Super Owner</p>
                <ol>
                    <li>
                        When you create an account you get a family group called "My family" and become its{" "}
                        <b>Super Owner</b>. Select it, open <Ui>Settings</Ui>, and under <Ui>Name</Ui> choose{" "}
                        <Ui>Rename</Ui> to give it your family's name.
                    </li>
                    <li>
                        Under <Ui>Houses</Ui>, choose <Ui>Add a house under this</Ui> for each home: Main house, Farm
                        house, a flat in the city. Select a house and do the same to put a house inside it.
                    </li>
                    <li>
                        Under <Ui>Categories</Ui>, add any spending or income types you need beyond the defaults, like
                        "Temple" or "Rent received".
                    </li>
                </ol>
            </section>

            <section className="card" id="accounts">
                <h2>
                    <span className="step">2</span>Add bank accounts
                </h2>
                <p className="who">Super Owner, house owners, members</p>
                <ol>
                    <li>
                        Select a house, open <Ui>Settings</Ui>, and under <Ui>Bank accounts</Ui> choose{" "}
                        <Ui>Add an account</Ui>.
                    </li>
                    <li>
                        Pick whose it is: yours, <b>joint</b> (the house's), or, for the Super Owner, another person's.
                    </li>
                    <li>Pick who sees it:</li>
                </ol>
                <table className="guide-table">
                    <tbody>
                        <tr>
                            <th>Private</th>
                            <td>Only the holder sees it, and it is left out of everyone else's totals.</td>
                        </tr>
                        <tr>
                            <th>Summary</th>
                            <td>Counts in the house totals, but its entries are not listed.</td>
                        </tr>
                        <tr>
                            <th>Shared</th>
                            <td>Its entries are listed for everyone who can see the house.</td>
                        </tr>
                    </tbody>
                </table>
                <p>A joint account cannot be private. Change these later from the account's ⋯ menu.</p>
                <p>
                    <b>Money in another currency</b> (a dollar or dirham account): pick its <Ui>Currency</Ui> when adding
                    the account. Its entries are typed in that currency and converted to the family's home currency at that
                    day's rate, which is filled in for you and can be changed. Totals, reports and the balance sheet are all in
                    the home currency (INR unless the Super Owner chose another under <Ui>Home currency</Ui> in Settings,
                    which is only possible before the first entry). An account's currency can only change while it has no
                    entries.
                </p>
            </section>

            <section className="card" id="people">
                <h2>
                    <span className="step">3</span>Bring in family members
                </h2>
                <p className="who">Super Owner, house owners</p>
                <p>A person needs their own ManeLekka account before you can add them.</p>
                <ol>
                    <li>
                        <b>They create an account.</b> Give them the invite code, or ask them to use{" "}
                        <Ui>Request an invite</Ui> on the ManeLekka home page. Once approved, they get a personal code
                        by email. They then choose <Ui>Sign in</Ui>, then <Ui>Create an account</Ui>.
                    </li>
                    <li>
                        <b>You add them.</b> Select the house they belong to (or the family, for everything), open{" "}
                        <Ui>Settings</Ui>, and under <Ui>People</Ui> choose <Ui>Add a person</Ui>. Enter the email
                        they signed up with and pick a role.
                    </li>
                    <li>
                        <b>They sign in again</b> (or refresh) and see your family's name with a lock above the houses
                        you gave them. Their own empty "My family" disappears.
                    </li>
                </ol>
                <table className="guide-table">
                    <thead>
                        <tr>
                            <th>Role</th>
                            <th>What they can do</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <th>Super Owner</th>
                            <td>Everything: houses, people, categories, all income and expenses.</td>
                        </tr>
                        <tr>
                            <th>House owner</th>
                            <td>
                                Runs their houses: adds people, adds income and expenses, sees the house's expenses and
                                their own income. Only the Super Owner can make someone a house owner.
                            </td>
                        </tr>
                        <tr>
                            <th>Member</th>
                            <td>Adds expenses and sees the house's expenses.</td>
                        </tr>
                        <tr>
                            <th>Viewer</th>
                            <td>Sees the house's expenses. Cannot add anything.</td>
                        </tr>
                    </tbody>
                </table>
                <p>
                    To take someone out, use the ⋯ next to their name under <Ui>People</Ui>.
                </p>
            </section>

            <section className="card" id="money">
                <h2>
                    <span className="step">4</span>Record income and expenses
                </h2>
                <p className="who">Everyone except viewers</p>
                <ol>
                    <li>
                        At the top of <Ui>Overview</Ui>, tell the chat what you spent, in your own words: "vegetables 240 and an auto
                        for 80 yesterday", "paid 1.5k for electricity from HDFC on Friday". It fills in a card for each one. Check
                        it, then save. Ask it questions too, like "Where am I spending a lot this month?" or "How much did we spend on
                        groceries in October?": the answer comes from your entries, with the entries behind it. Google's Gemini reads what you type there, so leave out
                        anything private. Your figures are not sent.
                    </li>
                    <li>
                        Or use <Ui>Add expense</Ui> and <Ui>Add income</Ui> to fill in the form yourself. Income can
                        only be added by the Super Owner and house owners.
                    </li>
                    <li>
                        In the form, pick <Ui>Own transfer</Ui> for money moved between your own accounts, and{" "}
                        <Ui>Between houses</Ui> for money one house sends another. Neither counts as spending.
                    </li>
                    <li>
                        Above the list, switch between <Ui>All</Ui>, <Ui>Income</Ui> and <Ui>Expenses</Ui>, pick a category,
                        or search the descriptions. The line under the filters adds up what is shown.
                    </li>
                    <li>
                        Tap any entry in the list to see all its details. Choose <Ui>Edit</Ui> there to change its date, account,
                        category or description, or <Ui>Delete</Ui> to remove it. If too much sits under Other,{" "}
                        <Ui>Sort "Other" with AI</Ui> above the list suggests better categories from the descriptions. Pick another
                        category in the filter to sort that one instead. Nothing changes until you approve it. If the
                        same kind of entry keeps landing under Other, the Super Owner is offered a new category for it: one click adds it.
                        <Ui>Sort every month</Ui> does all the entries you can change, over all months, in one go, without a check, and can be undone on the same device.
                    </li>
                    <li>
                        To add a whole month at once, choose <Ui>Import a statement</Ui> and pick a PDF passbook or credit card
                        statement (HDFC, SBI, ICICI, Axis, Kotak, IDFC FIRST, Bank of Baroda, PNB, Canara and most other Indian banks). It is read on your device; the file and its
                        password are never uploaded. Check the list, untick what you don't want, and add the rest. Entries
                        already in the account are skipped. <Ui>Sort categories with AI</Ui> can suggest the categories; you still
                        check them before anything is saved.
                        Import your bank's statement and your card's, in any order. A card statement asks what should
                        count as your expense: its purchases, each in its own category, or the bill payment. The other one is not counted.
                        The app matches the payment to the statement's total due, and Insights shows any part of it that is not in the app.
                        <Ui>Import a statement</Ui> also takes Amazon's Order History.csv (ask Amazon for your data to get it): each order divides its
                        payment between the categories of its items. Only you see the items, in Insights, Orders. When a payment is close to an order but not equal, the app asks there whether they belong together. With only the bank statement, the bill itself is counted.
                    </li>
                    <li>
                        Imported entries carry an <Ui>Imported</Ui> tag. If a statement was read wrongly, choose{" "}
                        <Ui>Undo this import</Ui> right away, or open any of its entries later and choose <Ui>Delete whole import</Ui>.
                    </li>
                </ol>
            </section>

            <section className="card" id="reports">
                <h2>
                    <span className="step">5</span>Read the reports
                </h2>
                <ol>
                    <li>
                        <Ui>Overview</Ui> shows the month's revenue, expenses and net, a trend (switch between <Ui>Weekly</Ui>, <Ui>Monthly</Ui> and <Ui>Quarterly</Ui>), where the
                        money went, and each person's contribution. Change the month at the top.
                    </li>
                    <li>
                        <Ui>Insights</Ui>: <Ui>Monthly summary</Ui> is a short AI
                        write-up of where the money went, what changed and what is worth trying. Everyone gets their own, from what they
                        may see, and can rewrite each month's once. Before the first one, or the first sorting run, the app tells you what goes to Google
                        and asks if you agree. You can change that in <Ui>Settings</Ui>, AI and your data. For those who run a house, it also comes with the monthly statement email. <Ui>Credit cards</Ui> shows card spending by
                        the month it belongs to: a bill paid by the 15th counts for the month before. The menu next to a bill
                        corrects its month, or whether it counts. Your totals elsewhere still go by the payment date.
                    </li>
                    <li>
                        <Ui>Report</Ui> is a statement for the month and the calendar quarter, category by category.
                        Use your browser's Print to save it as a PDF.
                    </li>
                    <li>
                        If you hold accounts of your own, switch between <Ui>Mine</Ui> and <Ui>Whole house</Ui> at the top of
                        the Overview, Report and Balance sheet. Mine shows only accounts you hold (not joint ones), with your own
                        investments and loans.
                    </li>
                    <li>
                        <Ui>Balance sheet</Ui> shows net assets (book value): cash and bank, plus investments, minus
                        borrowings. Link each investment or loan to its own category: anything filed under that category moves
                        money between cash and the investment or loan, and is not counted as income or expense (those entries
                        carry a Balance sheet tag). Everyone with an account sees their own; only owners see the whole house's. The Report
                        adds it under the income statement, at the end of the month and the quarter. Set each account's starting balance there, then add investments and loans and link each to
                        a category. Money put in under the linked category (for example Investments or Loan payment) moves into
                        that investment or pays off that loan. When you add one, enter what it is worth (or what you owe) today:
                        the entries already in its category are part of that figure, so they are not counted twice. If entries
                        in a category like Investments are not linked to anything yet, the Balance sheet lists them under Not
                        on the balance sheet yet, with a button to add one. To track several kinds of investment (or several
                        loans) separately, add a category for each in Settings, link one to each, and set up rules to file
                        each payment under the right one.
                    </li>
                    <li>
                        When you import a bank statement into your own (or a joint) account, tick Set this account's balance
                        from the statement: the account then shows the statement's closing balance, plus anything you add
                        after it. Undoing the import puts the balance back.
                    </li>
                    <li>
                        <Ui>Statements by email</Ui> (Settings): your monthly statement, and the quarterly one in January,
                        April, July and October, emailed on the day you choose (the 5th unless you change it). A Super Owner
                        gets the whole family, a house owner their house (or only their own accounts), everyone else their
                        own accounts. Send me one now sends last month's straight away.
                    </li>
                    <li>
                        <Ui>Rules</Ui> file statement lines you see every month automatically: for example, when money goes
                        out, the description contains "paytm" and the amount is 5,000, file it under Investments. A rule can
                        look at the description, the amount, or both. The Super Owner adds rules for the whole family, and
                        house owners add rules for the accounts they use (choose the account under <Ui>Applies to</Ui>). When
                        you import into an account, its own rules are tried first, then the family's.
                    </li>
                    <li>Select the family to see everything together, or a house to see just that house.</li>
                </ol>
            </section>

            <section className="card" id="share">
                <h2>
                    <span className="step">6</span>Share with another family
                </h2>
                <p className="who">Super Owner, house owners</p>
                <p>
                    You can show another ManeLekka family the totals of your family or of one house, without any
                    entries, for example for a business you run together. Each organisation has an <b>ID</b>.
                </p>
                <ol>
                    <li>
                        The family that wants to <b>see</b> the totals sends you their ID. They find it in{" "}
                        <Ui>Settings</Ui> under <Ui>Associates</Ui>, or on this page.
                    </li>
                    <li>
                        You select what you want to share (the family or a house), open <Ui>Settings</Ui>, and under{" "}
                        <Ui>Associates</Ui> choose <Ui>Share totals with a family</Ui>. Paste their ID and choose
                        whether to share revenue, costs and net.
                    </li>
                    <li>
                        They now see your totals at the bottom of their <Ui>Overview</Ui>. Stop at any time from the ⋯
                        next to their name.
                    </li>
                </ol>
                {sel && org && !org.locked && <CopyId id={sel} name={org.name} />}
            </section>

            <section className="card" id="access">
                <h2>
                    <span className="step">7</span>Let a house owner view another house
                </h2>
                <p className="who">Super Owner</p>
                <p>
                    Select the house, open <Ui>Settings</Ui>, and under <Ui>Other house owners who can view</Ui> choose{" "}
                    <Ui>Give a house owner access</Ui>. Choose whether they see only expenses, or expenses and income.
                    They can look but not change anything.
                </p>
            </section>

            <section className="card" id="passwords">
                <h2>
                    <span className="step">8</span>Passwords
                </h2>
                <ol>
                    <li>
                        Change yours in <Ui>Settings</Ui> under <Ui>Your password</Ui>.
                    </li>
                    <li>
                        Forgot it? On the sign-in page choose <Ui>Forgot password?</Ui> to get a code by email.
                    </li>
                    <li>
                        The Super Owner can also make a one-time reset code for a family member: the ⋯ next to their
                        name under <Ui>People</Ui>, then <Ui>Reset password</Ui>. Give them the code in person or by
                        phone.
                    </li>
                </ol>
            </section>

            <section className="card" id="phone">
                <h2>
                    <span className="step">9</span>Use it on your phone
                </h2>
                <p>
                    Open ManeLekka in your phone's browser, then choose <Ui>Install app</Ui> from the ☰ menu. On an
                    iPhone, in Safari tap Share, then "Add to Home Screen". It then opens like any other app.
                </p>
                <p>
                    <button onClick={() => setView("Overview")}>Go to Overview</button>
                </p>
            </section>
        </div>
    );
}
