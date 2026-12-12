"use client";
import { useState } from "react";
import { api, message } from "../api";
export function FileInput({
  doc,
  type,
  done,
}: {
  doc?: string;
  type?: string;
  done: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <div>
      <label className="fileButton">
        {busy ? "Uploading…" : doc ? "Upload version" : "Upload document"}
        <input
          aria-label={doc ? "Upload version" : "Upload document"}
          type="file"
          accept={type ? `.${type}` : ".pdf,.csv,.txt"}
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setError("");
            setBusy(true);
            try {
              await api(`upload${doc ? `/${doc}` : ""}`, {
                method: "POST",
                headers: { "x-filename": encodeURIComponent(file.name) },
                body: file,
              });
              await done();
            } catch (e) {
              setError(message(e));
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
