import { cookies } from "next/headers";
import { identity } from "@/server/auth";
import { actor, Fault } from "@/server/model";
import { list } from "@/server/workspace";
import { Login } from "@/component/auth/Login";
import { Workspace } from "@/component/documents/Workspace";
export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; type?: string }>;
}) {
  const jar = await cookies();
  try {
    const a = await actor(await identity(jar.get("workspace_session")?.value));
    const { q = "", type = "" } = await searchParams;
    const rows = await list(a, new URLSearchParams({ q, type }));
    return (
      <Workspace
        user={a.id}
        role={a.role}
        initial={JSON.parse(JSON.stringify(rows))}
        initialQuery={q}
        initialType={type}
      />
    );
  } catch (e) {
    if (e instanceof Fault && e.status === 401) return <Login />;
    throw e;
  }
}
