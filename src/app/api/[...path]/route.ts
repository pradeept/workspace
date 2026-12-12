import { NextRequest, NextResponse } from "next/server";
import { identity, login } from "@/server/auth";
import {
  accessible,
  actor,
  digest,
  Fault,
  requireThat,
  rights,
  sessions,
} from "@/server/model";
import { fileResponse, upload } from "@/server/files";
import {
  detail,
  directory,
  list,
  mutate,
  publicPreview,
} from "@/server/workspace";

type Context = { params: Promise<{ path: string[] }> };
const json = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function handle(req: NextRequest, ctx: Context) {
  try {
    const parts = (await ctx.params).path;
    const [area, key, sub] = parts;
    const cookie = req.cookies.get("workspace_session")?.value;
    if (req.method === "POST") {
      const origin = req.headers.get("origin");
      requireThat(
        !origin ||
          origin === req.nextUrl.origin ||
          new URL(origin).host === req.headers.get("host"),
        403,
        "Origin not allowed.",
      );
      if (area === "login") {
        const { name, password } = await req.json();
        requireThat(
          typeof name === "string" &&
            typeof password === "string" &&
            password.length <= 256,
          400,
          "Enter name and password.",
        );
        const value = await login(name, password);
        const response = json({ ok: true });
        response.cookies.set("workspace_session", value, {
          httpOnly: true,
          sameSite: "strict",
          secure: req.nextUrl.protocol === "https:",
          path: "/",
          maxAge: 28800,
        });
        return response;
      }
      if (area === "logout") {
        if (cookie) await sessions.deleteOne({ _id: digest(cookie) });
        const response = json({ ok: true });
        response.cookies.delete("workspace_session");
        return response;
      }
      const user = await identity(cookie);
      if (area === "upload") return json(await upload(user, key, req), 201);
      if (area === "actions")
        return json(await mutate(user, key, await req.json()));
    } else {
      if (area === "public" && key) {
        const result = await publicPreview(key, sub === "content");
        return result instanceof Response ? result : json(result);
      }
      const a = await actor(await identity(cookie));
      if (area === "directory") return json(await directory(a));
      if (area === "documents") {
        if (!key) return json(await list(a, req.nextUrl.searchParams));
        if (!sub) return json(await detail(a, key));
        const d = await accessible(a, key);
        requireThat(rights(a, d).read, 403, "Content is in trash.");
        return await fileResponse(d, sub);
      }
    }
    return json({ error: "Route not found." }, 404);
  } catch (e) {
    if (e instanceof Fault) return json({ error: e.message }, e.status);
    if (e instanceof SyntaxError)
      return json({ error: "Invalid request." }, 400);
    console.error(e);
    return json({ error: "Request failed. Please try again." }, 500);
  }
}
export const GET = handle;
export const POST = handle;
