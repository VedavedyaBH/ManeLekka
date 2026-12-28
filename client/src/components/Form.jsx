import { useState } from "react";

/** A password box with an eye button that shows or hides what was typed. */
export function PasswordField({ name, label, value, autoFocus, autoComplete }) {
    const [shown, setShown] = useState(false);
    return (
        <span className="pw">
            <input
                name={name}
                placeholder={label}
                aria-label={label}
                type={shown ? "text" : "password"}
                defaultValue={value}
                autoFocus={autoFocus}
                autoComplete={autoComplete ?? (/new|10\+/i.test(label) ? "new-password" : "current-password")}
            />
            <button
                type="button"
                className="eye"
                aria-label={shown ? "Hide password" : "Show password"}
                aria-pressed={shown}
                title={shown ? "Hide password" : "Show password"}
                onClick={() => setShown(!shown)}
            >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
                    <circle cx="12" cy="12" r="3" />
                    {shown && <path d="M4 4l16 16" />}
                </svg>
            </button>
        </span>
    );
}

/**
 * A row of inputs with one submit button.
 * fields: [name, placeholder, options?, inputType?, defaultValue?]. With `options` the field is a dropdown of [value, label] pairs.
 * onSubmit gets the values as an object; throwing shows the message next to the button.
 * toggle: optional label. The inputs then stay hidden behind a button with that label, open with a
 * Cancel button, and close again after a successful submit.
 * onCancel: optional; shows a Cancel button (without `toggle`) that calls it.
 * Save and Cancel always sit side by side.
 */
export default function Form({ fields, action, onSubmit, toggle, onCancel }) {
    const [error, setError] = useState("");
    const [open, setOpen] = useState(!toggle);
    const [busy, setBusy] = useState(false);
    if (!open)
        return (
            <button className="ghost reveal" onClick={() => setOpen(true)}>
                {toggle}
            </button>
        );
    return (
        <form
            onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return; // Enter pressed again while it is being saved
                setBusy(true);
                const form = e.target;
                setError("");
                try {
                    await onSubmit(Object.fromEntries(new FormData(form)));
                    form.reset();
                    if (toggle) setOpen(false);
                } catch (x) {
                    setError(x.message);
                }
                setBusy(false);
            }}
        >
            {fields.map(([name, label, options, type, value], i) =>
                options ? (
                    <select
                        key={name}
                        name={name}
                        aria-label={label}
                        defaultValue={value}
                        autoFocus={!!toggle && i === 0}
                    >
                        {options.map(([v, t]) => (
                            <option key={v} value={v}>
                                {t}
                            </option>
                        ))}
                    </select>
                ) : type === "password" ? (
                    <PasswordField key={name} name={name} label={label} value={value} autoFocus={!!toggle && i === 0} />
                ) : (
                    <input
                        key={name}
                        name={name}
                        placeholder={label}
                        aria-label={label}
                        type={type || "text"}
                        defaultValue={value}
                        autoFocus={!!toggle && i === 0}
                        step="any"
                    />
                ),
            )}
            <div className="form-actions">
                <button aria-busy={busy} disabled={busy}>{action}</button>
                {(toggle || onCancel) && (
                    <button
                        type="button"
                        className="ghost"
                        onClick={() => {
                            setError("");
                            if (onCancel) onCancel();
                            else setOpen(false);
                        }}
                    >
                        Cancel
                    </button>
                )}
            </div>
            <span className="error">{error}</span>
        </form>
    );
}
