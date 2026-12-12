"use client";
import { useEffect, useRef, useState } from "react";
import { api, date, message, post, size, type Row } from "../api";
import { Brand } from "../ui/Brand";
import { FileInput } from "./FileInput";
import dynamic from "next/dynamic";
const DocumentPanel = dynamic(() =>
  import("./DocumentPanel").then((module) => module.DocumentPanel),
);
const AdminPanel = dynamic(() =>
  import("../admin/AdminPanel").then((module) => module.AdminPanel),
);
export function Workspace({
  user,
  role,
  initial,
  initialQuery,
  initialType,
}: {
  user: string;
  role: string;
  initial: Row[];
  initialQuery: string;
  initialType: string;
}) {
  const [rows, setRows] = useState(initial),
    [q, setQ] = useState(initialQuery),
    [type, setType] = useState(initialType);
  const [trash, setTrash] = useState(false),
    [selected, select] = useState(""),
    [admin, setAdmin] = useState(false);
  const [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  const sequence = useRef(0);
  const loadedFilter = useRef({ q: initialQuery, type: initialType });
  async function reload(search = q, filter = type) {
    const seq = ++sequence.current;
    setLoading(true);
    const params = new URLSearchParams();
    if (search) params.set("q", search);
    if (filter) params.set("type", filter);
    history.replaceState(null, "", params.size ? `/?${params}` : "/");
    try {
      const result = await api<Row[]>(`documents?${params}`);
      if (seq === sequence.current) {
        setRows(result);
        setError("");
      }
    } catch (e) {
      if (seq === sequence.current) {
        setRows([]);
        setError(message(e));
      }
    } finally {
      if (seq === sequence.current) setLoading(false);
    }
  }
  useEffect(() => {
    if (q === loadedFilter.current.q && type === loadedFilter.current.type)
      return;
    const timer = setTimeout(() => {
      loadedFilter.current = { q, type };
      void reload(q, type);
    }, 150);
    return () => clearTimeout(timer);
  }, [q, type]); // debounce filename search
  const visible = rows.filter((r) => !trash || r.deleted);
  return (
    <>
      <header>
        <Brand />
        <div className="toolbar">
          <span className="account">
            {user} · {role}
          </span>
          <button
            className="quiet"
            onClick={async () => {
              await post("logout", {});
              location.replace("/");
            }}
          >
            Sign out
          </button>
        </div>
      </header>
      <main className="workspace">
        <nav>
          <button
            aria-current={!trash ? "page" : undefined}
            onClick={() => setTrash(false)}
          >
            Documents
          </button>
          <button
            aria-current={trash ? "page" : undefined}
            onClick={() => setTrash(true)}
          >
            Trash
          </button>
          {role === "Admin" && (
            <button onClick={() => setAdmin(true)}>Users &amp; groups</button>
          )}
        </nav>
        <div className="heading">
          <div>
            <h1>{trash ? "Trash" : "Documents"}</h1>
            <p className="muted">
              {trash
                ? "Deleted documents are kept for seven days."
                : "Your files and documents shared with you."}
            </p>
          </div>
          {!trash && role !== "Viewer" && <FileInput done={reload} />}
        </div>
        <div className="filters">
          <input
            aria-label="Search filenames"
            type="search"
            placeholder="Search filenames…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <select
            aria-label="File type"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            <option value="">All file types</option>
            {["pdf", "csv", "txt"].map((t) => (
              <option key={t} value={t}>
                {t.toUpperCase()}
              </option>
            ))}
          </select>
        </div>
        {error && <p role="alert">{error}</p>}
        <div aria-busy={loading}>
          <div className="tabletop">
            Filename{" "}
            <span>
              {loading
                ? "Loading…"
                : `${visible.length} ${visible.length === 1 ? "document" : "documents"}`}
            </span>
          </div>
          {visible.map((r) => (
            <div className="docrow" key={r.id}>
              <div>
                <span className="filetype">
                  {r.deleted ? "Deleted" : r.type?.toUpperCase()}
                </span>
                {r.owner ? (
                  <button className="filename" onClick={() => select(r.id)}>
                    {r.filename}
                  </button>
                ) : (
                  <strong>{r.filename}</strong>
                )}
                <small>
                  {r.deleted
                    ? `Deleted by ${r.deletedBy} · ${date(r.deleted)}`
                    : `Owned by ${r.owner} · ${size(r.size!)} · ${date(r.updated!)}`}
                </small>
              </div>
              {r.owner && (
                <button
                  className="quiet"
                  aria-label={`Open ${r.filename}`}
                  onClick={() => select(r.id)}
                >
                  Open
                </button>
              )}
            </div>
          ))}
          {!visible.length && !loading && (
            <div className="empty">
              <h2>
                {q || type
                  ? "No matching documents"
                  : trash
                    ? "Trash is empty"
                    : "No documents yet"}
              </h2>
              <p className="muted">
                {q || type
                  ? "Try another filename or file type."
                  : trash
                    ? "Deleted files will appear here."
                    : role === "Viewer"
                      ? "Files shared with you will appear here."
                      : "Upload a PDF, CSV or TXT file up to 5 MB."}
              </p>
            </div>
          )}
        </div>
      </main>
      {selected && (
        <DocumentPanel
          id={selected}
          role={role}
          close={() => select("")}
          changed={reload}
        />
      )}
      {admin && (
        <AdminPanel
          close={() => {
            setAdmin(false);
            location.reload();
          }}
        />
      )}
    </>
  );
}
