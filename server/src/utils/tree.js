// Helpers for walking the organisation tree (group -> houses -> sub-houses).
// A household has only a handful of orgs, so the whole tree is loaded and walked in memory.

/** The org with this id, plus everything below it. */
export const below = (orgs, id) => [
    id,
    ...orgs.filter((o) => o.parentId === id).flatMap((o) => below(orgs, o.id)),
];

/** The top-level group an org belongs to. */
export const rootOf = (orgs, id) => {
    const org = orgs.find((o) => o.id === id);
    return org.parentId ? rootOf(orgs, org.parentId) : org;
};

/** The org's own id plus the ids of all its ancestors, nearest first. */
export const withAncestors = (orgs, org) =>
    org
        ? [
              org.id,
              ...withAncestors(
                  orgs,
                  orgs.find((o) => o.id === org.parentId),
              ),
          ]
        : [];
