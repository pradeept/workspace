"use client";
import { useEffect, useState } from "react";
import { api, date, message } from "../api";
import { Brand } from "../ui/Brand";
type Info = { filename: string; expiry: string; type: string };
export function Preview({ token }: { token: string }) {
  const [info, setInfo] = useState<Info>(),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true,
      seq = 0,
      expiry: ReturnType<typeof setTimeout>;
    const clear = (reason: string) => {
      setInfo(undefined);
      setError(reason);
    };
    async function check() {
      const n = ++seq;
      try {
        const value = await api<Info>(`public/${token}`);
        if (!active || seq !== n) return;
        clearTimeout(expiry);
        const remaining = Date.parse(value.expiry) - Date.now();
        if (remaining <= 0) {
          clear("Link expired.");
          return;
        }
        setInfo(value);
        setError("");
        expiry = setTimeout(() => clear("Link expired."), remaining);
      } catch (e) {
        if (active && seq === n) clear(message(e));
      }
    }
    void check();
    const timer = setInterval(check, 3000);
    window.addEventListener("focus", check);
    return () => {
      active = false;
      clearInterval(timer);
      clearTimeout(expiry);
      window.removeEventListener("focus", check);
    };
  }, [token]);
  return (
    <>
      <header>
        <Brand />
      </header>
      <main className="workspace">
        <h1>{info?.filename ?? "Shared preview"}</h1>
        {error ? (
          <p role="alert">{error}</p>
        ) : info ? (
          <>
            <p className="muted">View only · Expires {date(info.expiry)}</p>
            <iframe
              title="Document preview"
              className="preview"
              referrerPolicy="no-referrer"
              src={`/api/public/${token}/content${info.type === "pdf" ? "#toolbar=0&navpanes=0" : ""}`}
            />
          </>
        ) : (
          <p>Loading preview…</p>
        )}
      </main>
    </>
  );
}
