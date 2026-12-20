import Form from "../components/Form.jsx";
import { api, saveToken } from "../api.js";

/** Sign in or register. Registering needs the invite code and creates the user's own family group. */
export default function AuthPage({ onDone }) {
    const enter = (path) => async (values) => {
        saveToken((await api("/auth/" + path, values)).token);
        onDone();
    };
    return (
        <main className="auth">
            <section className="card">
                <h1 className="brand">
                    <img src="/favicon.svg" alt="" width="32" height="32" />
                    ManeLekka
                </h1>
                <h2>Sign in</h2>
                <Form
                    action="Sign in"
                    onSubmit={enter("login")}
                    fields={[
                        ["email", "Email"],
                        ["password", "Password", null, "password"],
                    ]}
                />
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
            </section>
        </main>
    );
}
