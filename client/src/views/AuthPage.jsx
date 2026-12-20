import { useState } from "react";
import Form from "../components/Form.jsx";
import { api, saveToken } from "../api.js";

/**
 * Sign in or register (registering needs the invite code and creates the user's own family group),
 * or reset a forgotten password with an emailed code or a one-time code from the Super Owner.
 */
export default function AuthPage({ onDone, onBack }) {
    const [forgot, setForgot] = useState(false);
    const [sent, setSent] = useState("");
    const enter = (path) => async (values) => {
        saveToken((await api("/auth/" + path, values)).token);
        onDone();
    };
    const brand = (
        <h1 className="brand">
            <img src="/favicon.svg" alt="" width="32" height="32" />
            ManeLekka
        </h1>
    );

    if (forgot)
        return (
            <main className="auth">
                <section className="card">
                    {brand}
                    <h2>Forgot your password?</h2>
                    <p>We'll email you a 6-digit code that works for 10 minutes.</p>
                    <Form
                        action="Email me a code"
                        onSubmit={async (v) =>
                            setSent((await api("/auth/forgot", v)).message)
                        }
                        fields={[["email", "Email"]]}
                    />
                    {sent && <p className="ok">{sent}</p>}
                    <h2>Set a new password</h2>
                    <p>
                        Use the code from the email, or a reset code your Super
                        Owner gave you.
                    </p>
                    <Form
                        action="Save and sign in"
                        onSubmit={enter("reset")}
                        fields={[
                            ["email", "Email"],
                            ["code", "Code"],
                            ["password", "New password (10+ characters)", null, "password"],
                        ]}
                    />
                    <button className="ghost" onClick={() => setForgot(false)}>
                        Back to sign in
                    </button>
                </section>
            </main>
        );

    return (
        <main className="auth">
            <section className="card">
                {brand}
                <h2>Sign in</h2>
                <Form
                    action="Sign in"
                    onSubmit={enter("login")}
                    fields={[
                        ["email", "Email"],
                        ["password", "Password", null, "password"],
                    ]}
                />
                <button className="ghost" onClick={() => setForgot(true)}>
                    Forgot password?
                </button>
                <h2>Create an account</h2>
                <Form
                    action="Register"
                    onSubmit={enter("register")}
                    fields={[
                        ["email", "Email"],
                        ["password", "Password", null, "password"],
                        ["name", "Username"],
                        ["code", "Invite code"],
                    ]}
                />
                <p className="small">
                    No invite code?{" "}
                    <button className="link" onClick={() => { onBack(); setTimeout(() => location.assign("#request"), 50); }}>
                        Request an invite
                    </button>
                    .
                </p>
                <button className="ghost" onClick={onBack}>
                    Back to the home page
                </button>
            </section>
        </main>
    );
}
