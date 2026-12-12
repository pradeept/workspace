"use client";
import { useEffect, useState } from "react";
import { api, message, post, type Directory } from "../api";
import { Panel } from "../ui/Panel";
export function AdminPanel({ close }: { close: () => void }) {
  const [data, setData] = useState<Directory>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [group, setGroup] = useState(""),
    [name, setName] = useState(""),
    [members, setMembers] = useState<string[]>([]);
  const load = async () => setData(await api<Directory>("directory"));
  useEffect(() => {
    load().catch((e) => setError(message(e)));
  }, []);
  function pick(id: string) {
    const g = data?.teams.find((t) => t._id === id);
    setGroup(id);
    setName(g?.name ?? "");
    setMembers(g?.members ?? []);
  }
  async function save(action: string, body: unknown) {
    setBusy(true);
    setError("");
    try {
      await post(`actions/${action}`, body);
      await load();
      if (action === "group") pick("");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel title="Users & groups" close={close}>
      {error && <p role="alert">{error}</p>}
      {!data ? (
        <p>Loading directory…</p>
      ) : (
        <>
          <section>
            <h3>Account roles</h3>
            {data.people.map((p) => (
              <label className="line" key={p._id}>
                {p.name}
                <select
                  aria-label={`${p.name} role`}
                  value={p.role}
                  disabled={busy}
                  onChange={(e) =>
                    save("role", { user: p._id, role: e.target.value })
                  }
                >
                  {["Admin", "Editor", "Viewer"].map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </label>
            ))}
          </section>
          <section>
            <h3>Group membership</h3>
            <label>
              Group
              <select value={group} onChange={(e) => pick(e.target.value)}>
                <option value="">New group</option>
                {data.teams.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Group name
              <input
                value={name}
                maxLength={255}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <fieldset>
              <legend>Members</legend>
              {data.people.map((p) => (
                <label className="check" key={p._id}>
                  <input
                    type="checkbox"
                    checked={members.includes(p._id)}
                    onChange={(e) =>
                      setMembers(
                        e.target.checked
                          ? [...members, p._id]
                          : members.filter((m) => m !== p._id),
                      )
                    }
                  />
                  {p.name}
                </label>
              ))}
            </fieldset>
            <button
              className="primary"
              disabled={busy || !name.trim()}
              onClick={() => save("group", { id: group, name, members })}
            >
              {group ? "Save membership" : "Create group"}
            </button>
          </section>
        </>
      )}
    </Panel>
  );
}
