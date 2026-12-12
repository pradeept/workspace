"use client";
import { useEffect, useState } from "react";
import { api, date, message, type Detail, type Directory } from "../api";
type Props = {
  doc: Detail;
  role: string;
  busy: boolean;
  act: (action: string, data?: Record<string, unknown>) => Promise<void>;
  link: string;
};
export function Sharing({ doc, role, busy, act, link }: Props) {
  const [directory, setDirectory] = useState<Directory>(),
    [error, setError] = useState("");
  const [target, setTarget] = useState(""),
    [level, setLevel] = useState("view"),
    [minutes, setMinutes] = useState("60");
  useEffect(() => {
    api<Directory>("directory")
      .then(setDirectory)
      .catch((e) => setError(message(e)));
  }, []);
  const candidates = [
    ...(directory?.people ?? []).filter(
      (p) => p._id !== doc.owner && p.role !== "Admin",
    ),
    ...(doc.permissions.manager ? (directory?.teams ?? []) : []),
  ];
  const recipient = directory?.people.find((person) => person._id === target);
  const canGrantEdit = doc.permissions.manager &&
    (recipient?.role === "Editor" || (role === "Admin" && !recipient && !!target));
  return (
    <>
      <section>
        <h3>Share with people{doc.permissions.manager ? " or groups" : ""}</h3>
        {error && <p role="alert">{error}</p>}
        <form
          className="toolbar wrap"
          onSubmit={(e) => {
            e.preventDefault();
            void act("grant", { target, level: canGrantEdit ? level : "view" });
          }}
        >
          <select
            aria-label="Recipient"
            value={target}
            required
            onChange={(e) => {
              setTarget(e.target.value);
              setLevel("view");
            }}
          >
            <option value="">Choose recipient</option>
            {candidates.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Permission"
            value={canGrantEdit ? level : "view"}
            onChange={(e) => setLevel(e.target.value)}
          >
            <option value="view">Can view</option>
            {canGrantEdit && <option value="edit">Can edit</option>}
          </select>
          <button disabled={busy || !target}>Grant access</button>
        </form>
        {doc.grants.map((g) => (
          <div className="line" key={g.target}>
            <span>
              {candidates.find((c) => c._id === g.target)?.name ?? g.target} ·
              Can {g.level}
            </span>
            <button
              disabled={busy}
              onClick={() => act("ungrant", { target: g.target })}
            >
              Remove
            </button>
          </div>
        ))}
      </section>
      {doc.permissions.manager && (
        <section>
          <h3>Anonymous preview links</h3>
          <p className="muted">
            Share the current version until the link expires.
          </p>
          <div className="toolbar wrap">
            <select
              aria-label="Link duration"
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            >
              <option value="15">15 minutes</option>
              <option value="60">1 hour</option>
              <option value="1440">24 hours</option>
            </select>
            <button
              disabled={busy}
              onClick={() => act("link", { minutes: Number(minutes) })}
            >
              Create link
            </button>
          </div>
          {link && (
            <label>
              Copy this preview URL
              <input readOnly value={link} onFocus={(e) => e.target.select()} />
            </label>
          )}
          {doc.links.map((l) => (
            <div className="line" key={l.id}>
              <span>Expires {date(l.expiry)}</span>
              <button
                disabled={busy}
                onClick={() => act("revoke", { link: l.id })}
              >
                Revoke
              </button>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
