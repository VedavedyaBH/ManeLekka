/** The name shown for a person: their username, or the part of their email before the @. */
export const label = (user) => user.name || user.email.split("@")[0];
