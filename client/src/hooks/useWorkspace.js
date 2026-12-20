// Everything the signed-in screens share: the org tree, the selected org, the month, the current
// view, and the data for it. Views read this object and call `send` after changing something.
import { useEffect, useState } from "react";
import { api } from "../api.js";

export const VIEWS = ["Overview", "Balance sheet", "Report", "Rules", "Settings"];

export function useWorkspace(enabled) {
    const [orgs, setOrgs] = useState([]);
    const [sel, setSel] = useState(); // id of the selected org
    const [data, setData] = useState(); // Overview and Settings payload for the selected org
    const [report, setReport] = useState(); // Report payload (only loaded on the Report view)
    const [sheet, setSheet] = useState(); // Balance sheet payload (only loaded on that view)
    const [shared, setShared] = useState([]); // totals other families share with this user
    const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
    const [view, setView] = useState(VIEWS[0]);
    const [error, setError] = useState("");

    /**
     * Reloads the tree and the data for the selected org. On first load it picks the user's own group,
     * else the first org they can open (orgs marked `locked` are only labels in the tree).
     */
    const load = async () => {
        try {
            const tree = await api("/tree");
            setOrgs(tree);
            const open = tree.filter((o) => !o.locked);
            const id =
                sel || open.find((o) => o.type === "group")?.id || open[0]?.id;
            setSel(id);
            if (id) {
                const overview = await api(`/orgs/${id}?month=${month}`);
                setData(overview);
                if (view === "Report")
                    setReport(await api(`/orgs/${id}/report?month=${month}`));
                // owners only: everyone else gets a short note on that screen instead
                if (view === "Balance sheet") setSheet(overview.owner ? await api(`/orgs/${id}/balance-sheet`) : undefined);
            }
            setShared(await api("/shared?month=" + month));
            setError("");
        } catch (e) {
            setData();
            setReport();
            setError(e.message);
        }
    };
    useEffect(() => {
        if (enabled) {
            setReport();
            setSheet();
            load();
        }
    }, [enabled, sel, month, view]);

    /** Calls the API, then refreshes everything on screen. Errors are thrown to the caller (usually <Form>). */
    /** Calls the API, reloads everything, and returns the API's reply. */
    const send = async (...args) => {
        const reply = await api(...args);
        await load();
        return reply;
    };
    /** Asks first, then runs the action; failures show in the error line. */
    const confirmDo = (message, action) => {
        if (window.confirm(message))
            Promise.resolve(action()).catch((e) => setError(e.message));
    };

    const org = orgs.find((o) => o.id === sel);
    const others = orgs
        .filter((o) => o.id !== sel && !o.locked)
        .map((o) => [o.id, o.name]); // [id, name] pairs for dropdowns

    return {
        orgs,
        org,
        others,
        sel,
        setSel,
        data,
        report,
        shared,
        month,
        setMonth,
        view,
        setView,
        error,
        setError,
        send,
        confirmDo,
        sheet,
    };
}
