import { useState } from "react";

/**
 * A row of inputs with one submit button.
 * fields: [name, placeholder, options?, inputType?, defaultValue?]. With `options` the field is a dropdown of [value, label] pairs.
 * onSubmit gets the values as an object; throwing shows the message next to the button.
 * toggle: optional label. The inputs then stay hidden behind a button with that label, open with a
 * Cancel button, and close again after a successful submit.
 */
export default function Form({ fields, action, onSubmit, toggle }) {
    const [error, setError] = useState("");
    const [open, setOpen] = useState(!toggle);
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
                const form = e.target;
                setError("");
                try {
                    await onSubmit(Object.fromEntries(new FormData(form)));
                    form.reset();
                    if (toggle) setOpen(false);
                } catch (x) {
                    setError(x.message);
                }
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
                ) : (
                    <input
                        key={name}
                        name={name}
                        placeholder={label}
                        aria-label={label}
                        type={type || "text"}
                        defaultValue={value}
                        autoFocus={!!toggle && i === 0}
                        step="0.01"
                    />
                ),
            )}
            <button>{action}</button>
            {toggle && (
                <button
                    type="button"
                    className="ghost"
                    onClick={() => {
                        setError("");
                        setOpen(false);
                    }}
                >
                    Cancel
                </button>
            )}
            <span className="error">{error}</span>
        </form>
    );
}
