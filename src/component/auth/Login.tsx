"use client";
import { useState } from "react";
import { message, post } from "../api";
import { Brand } from "../ui/Brand";
export function Login() {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <main className="login">
      <Brand />
      <h1>Sign in</h1>
      <p className="muted">Access your documents and shared files.</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const body = Object.fromEntries(new FormData(e.currentTarget));
          setBusy(true);
          setError("");
          try {
            await post("login", body);
            location.replace("/");
          } catch (e) {
            setError(message(e));
            setBusy(false);
          }
        }}
      >
        <label>
          Name
          <input
            name="name"
            autoComplete="username"
            required
            autoFocus
            placeholder="Account name"
          />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
