import { useState } from "react";

/**
 * A row of inputs with one submit button.
 * fields: [name, placeholder, options?, inputType?, defaultValue?]. With `options` the field is a dropdown of [value, label] pairs.
 * onSubmit gets the values as an object; throwing shows the message next to the button.
 */
export default function Form({ fields, action, onSubmit }) {
    const [error, setError] = useState("");
    return (
        <form
            onSubmit={async (e) => {
                e.preventDefault();
                const form = e.target;
                setError("");
                try {
                    await onSubmit(Object.fromEntries(new FormData(form)));
                    form.reset();
                } catch (x) {
                    setError(x.message);
                }
            }}
        >
            {fields.map(([name, label, options, type, value]) =>
                options ? (
                    <select
                        key={name}
                        name={name}
                        aria-label={label}
                        defaultValue={value}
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
                        step="0.01"
                    />
                ),
            )}
            <button>{action}</button>
            <span className="error">{error}</span>
        </form>
    );
}
