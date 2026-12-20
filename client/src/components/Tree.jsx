/** The organisation tree. Orgs whose parent the user cannot see are shown as top-level entries. */
export default function Tree({ orgs, parent, sel, pick }) {
    const visible = new Set(orgs.map((o) => o.id));
    const children = orgs.filter((o) =>
        parent ? o.parentId === parent : !visible.has(o.parentId),
    );
    return (
        <ul>
            {children.map((o) => (
                <li key={o.id}>
                    <button
                        className={sel === o.id ? "on" : ""}
                        onClick={() => pick(o.id)}
                    >
                        {o.name}
                    </button>
                    <Tree orgs={orgs} parent={o.id} sel={sel} pick={pick} />
                </li>
            ))}
        </ul>
    );
}
