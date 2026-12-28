// App admins only (ADMIN_EMAILS on the server): invite requests from the landing page.
// Approve creates a personal one-time code for that email, emails it when Gmail is set up,
// and shows it here once so you can also send it yourself.
import { Loading } from "../components/Loading.jsx";
import { useEffect, useState } from "react";
import { api } from "../api.js";
import RowMenu from "../components/RowMenu.jsx";
import { day } from "../format.js";

const LABEL = { pending: "Waiting", approved: "Invited", used: "Registered", rejected: "Rejected" };

export default function Invitations({ ws }) {
    const [list, setList] = useState(null);
    const [shown, setShown] = useState(null); // { name, email, code, expiresAt, emailed } after approving
    const load = () => api("/admin/invites").then(setList).catch((e) => ws.setError(e.message));
    useEffect(() => {
        load();
    }, []);
    if (!list) return <Loading label="Loading invitations" />;

    const approve = (r) =>
        ws.confirmDo(
            r.status === "approved"
                ? `Send ${r.name} a new invite code? The old one stops working.`
                : `Approve ${r.name} (${r.email}) and send them an invite code?`,
            async () => {
                setShown(null);
                setShown({ ...r, ...(await api(`/admin/invites/${r.id}/approve`, {})) });
                await load();
            },
        );
    const reject = (r) =>
        ws.confirmDo(`Reject the request from ${r.name}?`, async () => {
            await api(`/admin/invites/${r.id}/reject`, {});
            await load();
        });

    return (
        <section className="card">
            <h2>Invite requests</h2>
            {!list.emailReady && (
                <p>
                    Email isn't set up on this server, so codes aren't emailed. Copy each code and send it
                    yourself.
                </p>
            )}
            {shown && (
                <p className="ok">
                    Invite code for {shown.name} ({shown.email}): <code className="big">{shown.code}</code>.{" "}
                    {shown.emailed ? "We emailed it to them. " : "Send it to them yourself. "}
                    It works once, only with that email, until {day(shown.expiresAt)}. This is the only time
                    it is shown.
                </p>
            )}
            {list.requests.length ? (
                list.requests.map((r) => (
                    <div className="invite" key={r.id}>
                        <div className="row">
                            <span>
                                <b>{r.name}</b> <small>{r.email}</small>
                            </span>
                            <span className="badge">
                                {r.expired ? "Code expired" : LABEL[r.status]}
                            </span>
                            <RowMenu
                                label={`Actions for ${r.name}`}
                                items={[
                                    r.status === "pending" && ["Approve and send code", () => approve(r)],
                                    r.status === "approved" && ["Send a new code", () => approve(r)],
                                    ["pending", "approved"].includes(r.status) && ["Reject", () => reject(r), true],
                                ]}
                            />
                        </div>
                        {r.message && <p className="note">"{r.message}"</p>}
                        <small>Asked on {day(r.createdAt)}</small>
                    </div>
                ))
            ) : (
                <p>No requests yet. They appear here when someone uses "Request an invite" on the home page.</p>
            )}
        </section>
    );
}
