/** A description made safe to send to the AI: no account, card, phone or reference numbers, no UPI or email addresses. */
export const scrub = (text, max = 80) =>
    String(text ?? "").replace(/\S+@\S+/g, "").replace(/[\dxX*]*\d{4,}/g, "").replace(/\s+/g, " ").trim().slice(0, max) || null;
