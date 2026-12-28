// One small component per card on the Settings screen. Settings.jsx decides which ones a user sees;
// the server enforces the same rules, so hiding a card here is only for tidiness.
import { useEffect, useState } from "react";
import Form from "../../components/Form.jsx";
import AccountRow from "../../components/AccountRow.jsx";
import RowMenu from "../../components/RowMenu.jsx";
import { api, saveToken } from "../../api.js";
import { same } from "../../format.js";

/** "21 Dec, 3:05 pm" in local time. */
const until = (d) =>
    new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export const ProfileSection = ({ ws: { data, send } }) => (
    <section className="card">
        <h2>Your username</h2>
        <p>{data.me}</p>
        <Form
            toggle="Change username"
            action="Save"
            onSubmit={(v) => send("/me", v, "PATCH")}
            fields={[["name", "New username", null, null, data.me]]}
        />
    </section>
);

/** Everyone: change your own password. Other devices are signed out; this one stays signed in. */
export const PasswordSection = () => {
    const [done, setDone] = useState("");
    return (
        <section className="card">
            <h2>Your password</h2>
            <Form
                toggle="Change password"
                action="Change password"
                onSubmit={async (v) => {
                    setDone("");
                    saveToken((await api("/me/password", v, "PATCH")).token);
                    setDone("Password changed. You've been signed out on your other devices.");
                }}
                fields={[
                    ["current", "Current password", null, "password"],
                    ["password", "New password (10+ characters)", null, "password"],
                ]}
            />
            {done && <p className="ok">{done}</p>}
        </section>
    );
};

const ordinal = (n) => n + (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th");

/** Everyone: monthly and quarterly statements by email, on the day they choose. */
export const StatementsSection = () => {
    const [pref, setPref] = useState(null);
    const [sending, setSending] = useState(false);
    const [note, setNote] = useState("");
    const [error, setError] = useState("");
    const load = () => api("/me/statements").then(setPref, (e) => setError(e.message));
    useEffect(() => {
        load();
    }, []);
    if (!pref) return error ? <section className="card"><h2>Statements by email</h2><p className="error">{error}</p></section> : null;
    const kinds = [pref.monthly && "monthly", pref.quarterly && "quarterly"].filter(Boolean);
    const whose = pref.covers.length ? pref.covers.join(", ") : "your own accounts";
    return (
        <section className="card">
            <h2>Statements by email</h2>
            <p>
                {kinds.length
                    ? `Your ${kinds.join(" and ")} statement${kinds.length > 1 ? "s go" : " goes"} to ${pref.email} on the ${ordinal(pref.day)} of the month, covering ${whose}.`
                    : "Off. Turn on monthly or quarterly statements to get them by email."}
                {pref.quarterly && " Quarterly ones come in January, April, July and October."}
            </p>
            {!pref.ready && <p className="dim">Email is not set up on this server, so nothing is sent yet.</p>}
            <Form
                toggle="Change"
                action="Save"
                onSubmit={async (v) => {
                    setNote("");
                    await api("/me/statements", { monthly: v.monthly === "on", quarterly: v.quarterly === "on", day: Number(v.day), scope: v.scope ?? "" }, "PATCH");
                    await load();
                }}
                fields={[
                    ["monthly", "Monthly statement", [["on", "Monthly: on"], ["off", "Monthly: off"]], null, pref.monthly ? "on" : "off"],
                    ["quarterly", "Quarterly statement", [["on", "Quarterly: on"], ["off", "Quarterly: off"]], null, pref.quarterly ? "on" : "off"],
                    ["day", "Day of the month", Array.from({ length: 28 }, (_, i) => [String(i + 1), `On the ${ordinal(i + 1)}`]), null, String(pref.day)],
                    ...(pref.canHouse
                        ? [["scope", "Whose figures", [["", "The whole house"], ["mine", "Only my accounts"]], null, pref.scope === "mine" ? "mine" : ""]]
                        : []),
                ]}
            />
            {pref.ready && (
                <button
                    type="button"
                    className="ghost"
                    aria-busy={sending}
                    disabled={sending}
                    onClick={async () => {
                        setNote("");
                        setError("");
                        setSending(true);
                        try {
                            const r = await api("/me/statements/test", {});
                            setNote(`Sent last month's and last quarter's statement to ${r.email}.`);
                        } catch (e) {
                            setError(e.message);
                        }
                        setSending(false);
                    }}
                >
                    Send me one now
                </button>
            )}
            {note && <p className="ok">{note}</p>}
            {error && <p className="error">{error}</p>}
        </section>
    );
};

export const RenameSection = ({ ws: { org, sel, send } }) => (
    <section className="card">
        <h2>Name</h2>
        <p>{org?.name}</p>
        <Form
            key={sel}
            toggle="Rename"
            action="Save"
            onSubmit={(v) => send(`/orgs/${sel}`, v, "PATCH")}
            fields={[["name", "New name", null, null, org?.name]]}
        />
    </section>
);

/**
 * The family's home currency: every total, report and balance sheet is in it. The Super Owner can change it only
 * before the family has entries (the server refuses after that); accounts in other currencies are added per account.
 */
export const CurrencySection = ({ ws: { data, sel, send } }) => {
    const name = data.currencies.find(([c]) => c === data.currency)?.[1];
    return (
        <section className="card">
            <h2>Home currency</h2>
            <p>
                {data.currency}
                {name ? `, ${name}` : ""}
            </p>
            <p className="dim">
                Totals, reports and the balance sheet are in this currency. For money held in another currency, add an
                account in that currency under Bank accounts: its entries are converted at each day's rate.
            </p>
            {data.canSetCurrency && (
                <Form
                    key={sel}
                    toggle="Change"
                    action="Save"
                    onSubmit={(v) => send(`/orgs/${sel}/currency`, v, "PATCH")}
                    fields={[["currency", "Home currency", currencyOptions(data)]]}
                />
            )}
        </section>
    );
};

/** Expense and income categories. Only the Super Owner can add or delete custom ones. */
export const CategoriesSection = ({ ws: { data, sel, send, confirmDo } }) => (
    <section className="card">
        <h2>Categories</h2>
        <p>Expenses: {data.categories.out.join(", ")}</p>
        <p>Income: {data.categories.in.join(", ")}</p>
        {data.canAddCategory && (
            <>
                {data.categories.custom.length > 0 && (
                    <p>
                        {data.categories.custom.map((c) => (
                            <span
                                className="badge chip"
                                key={c.direction + c.name}
                            >
                                {c.name} (
                                {c.direction === "in" ? "income" : "expense"})
                                <button
                                    className="x"
                                    aria-label={"Delete " + c.name}
                                    onClick={() =>
                                        confirmDo(
                                            `Delete the category ${c.name}?`,
                                            () =>
                                                send(
                                                    `/orgs/${sel}/categories`,
                                                    c,
                                                    "DELETE",
                                                ),
                                        )
                                    }
                                >
                                    ✕
                                </button>
                            </span>
                        ))}
                    </p>
                )}
                <Form
                    toggle="Add a category"
                    action="Add category"
                    onSubmit={(v) => send(`/orgs/${sel}/categories`, v)}
                    fields={[
                        ["name", "Category name"],
                        [
                            "direction",
                            "Type",
                            [
                                ["out", "Expense"],
                                ["in", "Income"],
                            ],
                        ],
                    ]}
                />
            </>
        )}
    </section>
);

/** [code, "USD, US dollar"] pairs with the home currency first. */
const currencyOptions = (data) => {
    const list = data.currencies.map(([c, name]) => [c, `${c}, ${name}`]);
    return [...list.filter(([c]) => c === data.currency), ...list.filter(([c]) => c !== data.currency)];
};

/** Bank accounts in this org: edit, delete, and add (for yourself, a joint account, or a member). */
export const AccountsSection = ({
    ws: { data, org, sel, send, confirmDo },
}) => (
    <section className="card">
        <h2>Bank accounts in {org?.name}</h2>
        {data.accounts.map((a) => (
            <AccountRow
                key={a.id}
                a={a}
                home={data.currency}
                currencies={data.currencies}
                save={(id, v) => send(`/accounts/${id}`, v, "PATCH")}
                remove={(acc) =>
                    confirmDo(`Delete ${acc.name} and all its entries?`, () =>
                        send(`/accounts/${acc.id}`, null, "DELETE"),
                    )
                }
            />
        ))}
        {data.canAdd && (
            <>
                <Form
                    key={sel}
                    toggle="Add an account"
                    action="Add account"
                    onSubmit={(v) => send(`/orgs/${sel}/accounts`, v)}
                    fields={[
                        ["name", "Bank and account name"],
                        ["type", "Type", [["bank", "Bank account"], ["card", "Credit card"]]],
                        [
                            "sharing",
                            "Sharing",
                            same(["shared", "summary", "private"]),
                        ],
                        [
                            "owner",
                            "Account holder",
                            [
                                ["me", "Mine"],
                                ["joint", "Joint"],
                                ...data.members,
                            ],
                        ],
                        // the family's home currency first; another one converts each entry at that day's rate
                        ["currency", "Currency", currencyOptions(data)],
                    ]}
                />
            </>
        )}
    </section>
);

/** Members added directly to this org. Only the Super Owner can appoint house owners. */
export const PeopleSection = ({ ws: { data, org, sel, send, confirmDo } }) => {
    const [reset, setReset] = useState(null); // { name, code, expiresAt } after creating a reset code
    return (
    <section className="card">
        <h2>People in {org?.name}</h2>
        {data.team.length ? (
            data.team.map((m) => (
                <div className="row" key={m.userId}>
                    <span>{m.name}</span>
                    <span className="badge">{m.role}</span>
                    <RowMenu
                        label={`Actions for ${m.name}`}
                        items={[
                            m.canReset && [
                                "Reset password",
                                () =>
                                    confirmDo(
                                        `Create a one-time password reset code for ${m.name}? Any earlier code stops working.`,
                                        async () => {
                                            setReset(null);
                                            const r = await api(`/orgs/${sel}/members/${m.userId}/reset-code`, {});
                                            setReset({ name: m.name, ...r });
                                        },
                                    ),
                            ],
                            m.canRemove && [
                                `Remove from ${org?.name}`,
                                () =>
                                    confirmDo(`Remove ${m.name} from ${org?.name}?`, () =>
                                        send(`/orgs/${sel}/members/${m.userId}`, null, "DELETE"),
                                    ),
                                true,
                            ],
                        ]}
                    />
                </div>
            ))
        ) : (
            <p>Nobody is added directly here.</p>
        )}
        {reset && (
            <p className="ok">
                Reset code for {reset.name}: <code className="big">{reset.code}</code>{" "}
                (works once, until {until(reset.expiresAt)}). Give it to them in person or by phone.
                They choose "Forgot password?" on the sign-in page and enter it with a new password.
            </p>
        )}
        <Form
            toggle="Add a person"
            action="Add person"
            onSubmit={(v) => send(`/orgs/${sel}/members`, v)}
            fields={[
                ["email", "Their email"],
                [
                    "role",
                    "Role",
                    [
                        ["member", "Member: adds expenses"],
                        ...(data.superOwner
                            ? [
                                  [
                                      "admin",
                                      "House owner: own income, all house expenses",
                                  ],
                              ]
                            : []),
                        ["viewer", "Viewer"],
                    ],
                ],
            ]}
        />
    </section>
    );
};

/** Super Owner only: add a house under the selected org, or move the selected house. */
export const HousesSection = ({ ws: { org, others, sel, send } }) => (
    <section className="card">
        <h2>Houses</h2>
        <Form
            toggle="Add a house under this"
            action="Add house"
            onSubmit={(v) => send("/orgs", { ...v, parentId: sel })}
            fields={[["name", "House name"]]}
        />
        {org?.type === "house" && (
            <Form
                toggle="Move this house"
                action="Move house"
                onSubmit={(v) => send(`/orgs/${sel}/parent`, v, "PATCH")}
                fields={[["parentId", "New parent", others]]}
            />
        )}
    </section>
);

/** Associates: share this org's totals with a separate family by giving them this org's ID. */
export const AssociatesSection = ({ ws: { data, sel, send, confirmDo } }) => {
    const choice = (label) => [
        ["", `Hide ${label}`],
        ["1", `Share ${label}`],
    ];
    return (
        <section className="card">
            <h2>Associates</h2>
            <p>
                This organisation’s ID: <code>{sel}</code>
            </p>
            <Form
                toggle="Share totals with a family"
                action="Share totals"
                onSubmit={(v) => send(`/orgs/${sel}/links`, v)}
                fields={[
                    ["viewerOrgId", "Other organisation ID"],
                    ["revenue", "Revenue", choice("revenue")],
                    ["costs", "Costs", choice("costs")],
                    ["net", "Net", choice("net")],
                ]}
            />
            {data.links.length ? (
                data.links.map((l) => (
                    <div className="row" key={l.viewerOrgId}>
                        <span>{l.name}</span>
                        <span className="badge">
                            {[
                                l.revenue && "Revenue",
                                l.costs && "Costs",
                                l.net && "Net",
                            ]
                                .filter(Boolean)
                                .join(", ") || "Nothing"}
                        </span>
                        <RowMenu
                            label={`Actions for ${l.name}`}
                            items={[
                                [
                                    "Stop sharing",
                                    () =>
                                        confirmDo(`Stop sharing totals with ${l.name}?`, () =>
                                            send(`/orgs/${sel}/links/${l.viewerOrgId}`, null, "DELETE"),
                                        ),
                                    true,
                                ],
                            ]}
                        />
                    </div>
                ))
            ) : (
                <p>Not sharing totals with anyone.</p>
            )}
        </section>
    );
};

/** Super Owner only: let another house owner view this house, read only. */
export const SharedViewsSection = ({
    ws: { data, org, sel, send, confirmDo },
}) => (
    <section className="card">
        <h2>Other house owners who can view {org.name}</h2>
        {data.grants.length ? (
            data.grants.map((g) => (
                <div className="row" key={g.userId}>
                    <span>{g.name}</span>
                    <span className="badge">
                        {g.level === "both"
                            ? "Expenses and income"
                            : "Expenses only"}
                    </span>
                    <RowMenu
                        label={`Actions for ${g.name}`}
                        items={[
                            [
                                "Remove access",
                                () =>
                                    confirmDo(`Stop ${g.name} viewing ${org.name}?`, () =>
                                        send(`/orgs/${sel}/grants/${g.userId}`, null, "DELETE"),
                                    ),
                                true,
                            ],
                        ]}
                    />
                </div>
            ))
        ) : (
            <p>Nobody else can view this house.</p>
        )}
        {data.candidates.length > 0 && (
            <Form
                toggle="Give a house owner access"
                action="Give access"
                onSubmit={(v) => send(`/orgs/${sel}/grants`, v)}
                fields={[
                    ["userId", "House owner", data.candidates],
                    [
                        "level",
                        "Can see",
                        [
                            ["expenses", "Expenses only"],
                            ["both", "Expenses and income"],
                        ],
                    ],
                ]}
            />
        )}
    </section>
);

/** Super Owner only: removes the house and everything under and inside it. */
export const DeleteHouseSection = ({ ws: { org, sel, setSel, confirmDo } }) => (
    <section className="card danger">
        <h2>Delete {org.name}</h2>
        <p>
            This removes the house, any houses under it, and all their accounts
            and entries. It cannot be undone.
        </p>
        <button
            className="ghost"
            onClick={() =>
                confirmDo(
                    `Delete ${org.name} and everything in it?`,
                    async () => {
                        await api(`/orgs/${sel}`, null, "DELETE");
                        setSel(org.parentId);
                    },
                )
            }
        >
            Delete house
        </button>
    </section>
);
