// Sign in, create an account, or reset a forgotten password: one screen at a time, in the
// landing page's light style. Registering needs an invite code (the shared one, or a personal
// code from an approved invite request) and creates the user's own family group.
import { useState } from "react";
import Form from "../components/Form.jsx";
import { api, saveToken } from "../api.js";

const SCREENS = {
    signin: { title: "Welcome back", sub: "Sign in to your family's accounts." },
    register: { title: "Create your account", sub: "You'll need the invite code you were sent." },
    forgot: { title: "Reset your password", sub: "We'll email you a 6-digit code that works for 10 minutes." },
    reset: {
        title: "Set a new password",
        sub: "Enter the code from the email, or a reset code your Super Owner gave you.",
    },
};

/** start: which screen to open first ("signin" | "register" | "forgot"). */
export default function AuthPage({ start = "signin", onDone, onBack }) {
    const [screen, setScreen] = useState(start);
    const [sent, setSent] = useState("");
    const go = (next) => () => {
        setSent("");
        setScreen(next);
    };
    const enter = (path) => async (values) => {
        saveToken((await api("/auth/" + path, values)).token);
        onDone();
    };
    const requestInvite = () => {
        onBack();
        setTimeout(() => document.querySelector("#request")?.scrollIntoView({ behavior: "smooth" }), 60);
    };
    const { title, sub } = SCREENS[screen];

    return (
        <div className="lp lp-auth">
            <header className="lp-nav">
                <div className="lp-wrap lp-nav-in">
                    <button className="lp-logo lp-plain" onClick={onBack}>
                        <img src="/favicon.svg" alt="" width="26" height="26" />
                        ManeLekka
                    </button>
                    <button className="lp-btn lp-ghost" onClick={onBack}>
                        Back to home
                    </button>
                </div>
            </header>

            <main className="lp-auth-main">
                <section className="lp-auth-card" key={screen}>
                    <h1>{title}</h1>
                    <p className="lp-sub">{sub}</p>

                    {screen === "signin" && (
                        <>
                            <Form
                                action="Sign in"
                                onSubmit={enter("login")}
                                fields={[
                                    ["email", "Email", null, "email"],
                                    ["password", "Password", null, "password"],
                                ]}
                            />
                            <p className="lp-auth-row">
                                <button className="lp-link" onClick={go("forgot")}>
                                    Forgot password?
                                </button>
                            </p>
                            <p className="lp-auth-switch">
                                New to ManeLekka?{" "}
                                <button className="lp-link" onClick={go("register")}>
                                    Create an account
                                </button>
                            </p>
                        </>
                    )}

                    {screen === "register" && (
                        <>
                            <Form
                                action="Create account"
                                onSubmit={enter("register")}
                                fields={[
                                    ["name", "Your name"],
                                    ["email", "Email", null, "email"],
                                    ["password", "Password (10+ characters)", null, "password"],
                                    ["code", "Invite code"],
                                ]}
                            />
                            <p className="lp-auth-row">
                                No invite code?{" "}
                                <button className="lp-link" onClick={requestInvite}>
                                    Request an invite
                                </button>
                            </p>
                            <p className="lp-auth-switch">
                                Already have an account?{" "}
                                <button className="lp-link" onClick={go("signin")}>
                                    Sign in
                                </button>
                            </p>
                        </>
                    )}

                    {screen === "forgot" && (
                        <>
                            {sent ? (
                                <p className="lp-done">{sent}</p>
                            ) : (
                                <Form
                                    action="Email me a code"
                                    onSubmit={async (v) => setSent((await api("/auth/forgot", v)).message)}
                                    fields={[["email", "Email", null, "email"]]}
                                />
                            )}
                            <p className="lp-auth-row">
                                <button className="lp-link" onClick={go("reset")}>
                                    {sent ? "I have the code" : "I already have a code"}
                                </button>
                            </p>
                            <p className="lp-auth-switch">
                                Remembered it?{" "}
                                <button className="lp-link" onClick={go("signin")}>
                                    Sign in
                                </button>
                            </p>
                        </>
                    )}

                    {screen === "reset" && (
                        <>
                            <Form
                                action="Save and sign in"
                                onSubmit={enter("reset")}
                                fields={[
                                    ["email", "Email", null, "email"],
                                    ["code", "Code"],
                                    ["password", "New password (10+ characters)", null, "password"],
                                ]}
                            />
                            <p className="lp-auth-row">
                                <button className="lp-link" onClick={go("forgot")}>
                                    Email me a new code
                                </button>
                            </p>
                            <p className="lp-auth-switch">
                                <button className="lp-link" onClick={go("signin")}>
                                    Back to sign in
                                </button>
                            </p>
                        </>
                    )}
                </section>
            </main>
        </div>
    );
}
