/**
 * The organisation tree. Orgs marked `locked` (a family above the user's houses) show as a plain label:
 * only their name is known here. Orgs whose parent isn't in the list are shown at the top level.
 * The vertical line beside each level shows a tip on hover: which house the indented ones sit under.
 */
export default function Tree({ orgs, parent, sel, pick }) {
    const visible = new Set(orgs.map((o) => o.id));
    const children = orgs.filter((o) =>
        parent ? o.parentId === parent : !visible.has(o.parentId),
    );
    if (!children.length) return null;
    const owner = parent && orgs.find((o) => o.id === parent);
    const tip = owner
        ? `${children.length === 1 ? "This house sits" : "These houses sit"} under ${owner.name}`
        : "Your family and the houses inside it";
    return (
        <ul>
            <span className="tree-line" data-tip={tip} aria-hidden="true">
                <i />
            </span>
            {children.map((o) => (
                <li key={o.id}>
                    {o.locked ? (
                        <span
                            className="locked"
                            title="Only the Super Owner sees this family's totals"
                        >
                            {o.name}
                            <svg width="11" height="12" viewBox="0 0 11 12" aria-hidden="true">
                                <rect x="1" y="5" width="9" height="7" rx="1.5" fill="currentColor" />
                                <path d="M3 5V3.5a2.5 2.5 0 0 1 5 0V5" fill="none" stroke="currentColor" strokeWidth="1.4" />
                            </svg>
                        </span>
                    ) : (
                        <button
                            className={sel === o.id ? "on" : ""}
                            onClick={() => pick(o.id)}
                        >
                            {o.name}
                        </button>
                    )}
                    <Tree orgs={orgs} parent={o.id} sel={sel} pick={pick} />
                </li>
            ))}
        </ul>
    );
}
