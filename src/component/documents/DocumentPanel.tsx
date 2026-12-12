"use client";
import { useEffect, useState } from "react";
import { api, date, message, post, size, type Detail } from "../api";
import { Panel } from "../ui/Panel";
import { Sharing } from "../sharing/Sharing";
import { FileInput } from "./FileInput";
export function DocumentPanel({
  id,
  role,
  close,
  changed,
}: {
  id: string;
  role: string;
  close: () => void;
  changed: () => Promise<void>;
}) {
  const [doc, setDoc] = useState<Detail>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [link, setLink] = useState("");
  const [confirm, setConfirm] = useState(false);
  async function load() {
    setDoc(await api<Detail>(`documents/${id}`));
  }
  useEffect(() => {
    load().catch((e) => setError(message(e)));
  }, [id]);
  async function act(action: string, data: Record<string, unknown> = {}) {
    setBusy(true);
    setError("");
    try {
      const result = await post<{ path?: string }>(`actions/${action}`, {
        doc: id,
        ...data,
      });
      if (result.path) setLink(location.origin + result.path);
      else setLink("");
      if (action === "purge") {
        await changed();
        close();
        return;
      }
      await Promise.all([load(), changed()]);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel title={doc?.filename ?? "Document details"} close={close}>
      {error && <p role="alert">{error}</p>}
      {!doc && !error && <p role="status">Loading document…</p>}
      {doc && (
        <>
          <p className="muted">
            {doc.type.toUpperCase()} · Owned by {doc.owner} · Created{" "}
            {date(doc.created)}
          </p>
          <section>
            <div className="line">
              <h3>Version history</h3>
              {doc.permissions.edit && (
                <FileInput
                  doc={id}
                  type={doc.type}
                  done={async () => {
                    await Promise.all([load(), changed()]);
                  }}
                />
              )}
            </div>
            {doc.versions.map((v, i) => (
              <div className="line" key={v.id}>
                <div>
                  <strong>Version {doc.versions.length - i}</strong> ·{" "}
                  {v.filename}
                  <small>
                    {v.by} · {date(v.at)} · {size(v.size)}
                  </small>
                </div>
                <a href={`/api/documents/${id}/${v.id}`} download>
                  Download
                </a>
              </div>
            ))}
          </section>
          {doc.permissions.share && (
            <Sharing doc={doc} role={role} busy={busy} act={act} link={link} />
          )}
          {doc.permissions.manager && (
            <section>
              <h3>{doc.deleted ? "In trash" : "Document management"}</h3>
              {!doc.deleted ? (
                <button disabled={busy} onClick={() => act("trash")}>
                  Move to trash
                </button>
              ) : (
                <div className="toolbar wrap">
                  <button disabled={busy} onClick={() => act("restore")}>
                    Restore document
                  </button>
                  {confirm ? (
                    <>
                      <span>Erase all versions and links?</span>
                      <button
                        disabled={busy}
                        className="danger"
                        onClick={() => act("purge")}
                      >
                        Confirm permanent deletion
                      </button>
                      <button onClick={() => setConfirm(false)}>Cancel</button>
                    </>
                  ) : (
                    <button className="danger" onClick={() => setConfirm(true)}>
                      Delete permanently
                    </button>
                  )}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </Panel>
  );
}
