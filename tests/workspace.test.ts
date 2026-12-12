import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";

test("workspace routes with real MongoDB transactions and SeaweedFS", async (t) => {
  process.env.MONGO_DB = `workspace_test_${randomUUID().replaceAll("-", "")}`;
  const model = await import("../src/server/model");
  const { GET, POST } = await import("../src/app/api/[...path]/route");
  const { ensureBucket, remove } = await import("../src/server/storage");
  const { cleanup, upload } = await import("../src/server/files");
  const { hashPassword } = await import("../src/server/auth");
  t.after(async () => {
    try {
      for await (const d of model.documents.find())
        for (const v of d.versions) await remove(v.key);
      for await (const j of model.jobs.find()) await remove(j._id);
      await model.db.dropDatabase();
    } finally {
      await model.client.close();
    }
  });
  await ensureBucket();
  const passwords = hashPassword("test");
  const cookies: Record<string, string> = {};
  async function request(
    user: string,
    path: string,
    body?: unknown,
    filename?: string,
  ) {
    const method = body === undefined ? "GET" : "POST";
    const req = new NextRequest(`http://localhost/api/${path}`, {
      method,
      headers: {
        cookie: cookies[user] ?? "",
        ...(filename
          ? { "x-filename": filename }
          : { "content-type": "application/json" }),
      },
      body:
        method === "GET"
          ? undefined
          : filename
            ? String(body)
            : JSON.stringify(body),
    });
    return (method === "GET" ? GET : POST)(req, {
      params: Promise.resolve({ path: path.split("?")[0].split("/") }),
    });
  }
  async function expectStatus(
    user: string,
    path: string,
    status: number,
    body?: unknown,
    file?: string,
  ) {
    const result = await request(user, path, body, file);
    assert.equal(
      result.status,
      status,
      `${user} ${path}: ${await result.clone().text()}`,
    );
    return result;
  }
  for (const [name, role] of Object.entries({
    alice: "Admin",
    bob: "Editor",
    charlie: "Editor",
    david: "Viewer",
  } as const)) {
    await model.users.insertOne({ _id: name, name, role, password: passwords });
    const r = await expectStatus("", "login", 200, { name, password: "test" });
    cookies[name] = r.headers.get("set-cookie")!.split(";")[0];
  }
  const { id: doc } = await (
    await expectStatus("bob", "upload", 201, "first", "report.txt")
  ).json();
  const action = (
    user: string,
    name: string,
    status: number,
    extra: Record<string, unknown> = {},
  ) => expectStatus(user, `actions/${name}`, status, { doc, ...extra });
  const docPath = `documents/${doc}`;
  const version = (await (await request("bob", docPath)).json()).versions[0].id;
  await t.test(
    "private visibility, role limits and file validation",
    async () => {
      await expectStatus("", docPath, 401);
      for (const user of ["charlie", "david"]) {
        for (const path of [docPath, `${docPath}/${version}`])
          await expectStatus(user, path, 404);
        assert.deepEqual(
          await (await request(user, "documents?q=report&type=txt")).json(),
          [],
        );
      }
      await expectStatus("david", "upload", 403, "private", "other.txt");
      await expectStatus("bob", "upload", 400, "bad", "other.pdf");
      await expectStatus("bob", "upload", 400, "bad", "other.exe");
      await expectStatus("bob", "upload", 400, "a".repeat(5000001), "big.txt");
      await action("bob", "grant", 200, { target: "charlie", level: "edit" });
      await action("bob", "grant", 200, { target: "charlie", level: "view" });
      await expectStatus("charlie", `upload/${doc}`, 403, "blocked", "v.txt");
      await action("bob", "grant", 403, { target: "david", level: "edit" });
      await action("alice", "grant", 403, { target: "david", level: "edit" });
      await action("alice", "grant", 200, { target: "charlie", level: "edit" });
      await action("charlie", "grant", 200, { target: "david", level: "view" });
      await action("david", "grant", 403, { target: "bob", level: "view" });
      for (const user of ["charlie", "david"]) {
        for (const op of [
          "trash",
          "restore",
          "purge",
          "revoke",
          "link",
          "ungrant",
          "group",
          "role",
        ])
          await action(user, op, 403);
        await expectStatus(user, `${docPath}/missing`, 404);
        assert.equal(
          await (await expectStatus(user, `${docPath}/${version}`, 200)).text(),
          "first",
        );
      }
    },
  );
  const link = (
    await (await action("bob", "link", 200, { minutes: 15 })).json()
  ).path
    .split("/")
    .pop();
  const publicPath = `public/${link}`;
  await t.test(
    "simultaneous authorized versions survive; link stays pinned",
    async () => {
      await Promise.all(
        ["bob", "charlie"].map((u) =>
          expectStatus(u, `upload/${doc}`, 201, u, `${u}.txt`),
        ),
      );
      const history = (await (await request("david", docPath)).json()).versions;
      assert.equal(history.length, 3);
      for (const v of history)
        assert.equal(
          await (await request("bob", `${docPath}/${v.id}`)).text(),
          v.id === version ? "first" : v.by,
        );
      assert.equal(
        await (await request("", `${publicPath}/content`)).text(),
        "first",
      );
    },
  );
  await t.test(
    "revoking edit while body is being read aborts finalization; David keeps his grant",
    async () => {
      const { promise: reading, resolve: start } =
        Promise.withResolvers<void>();
      const { promise: release, resolve: finish } =
        Promise.withResolvers<void>();
      const body = new ReadableStream<Uint8Array>(
        {
          async pull(c) {
            start();
            await release;
            c.enqueue(new TextEncoder().encode("late"));
            c.close();
          },
        },
        { highWaterMark: 0 },
      );
      const pending = upload(
        "charlie",
        doc,
        new Request("http://localhost", {
          method: "POST",
          headers: { "x-filename": "late.txt" },
          body,
          duplex: "half",
        } as RequestInit),
      );
      await reading;
      await action("bob", "ungrant", 200, { target: "charlie" });
      finish();
      await assert.rejects(pending, { status: 404 });
      await cleanup();
      assert.equal(await model.jobs.countDocuments(), 0);
      assert.equal(
        (await (await request("david", docPath)).json()).versions.length,
        3,
      );
    },
  );
  await t.test("live roles, group removal and trash visibility", async () => {
    await action("alice", "group", 200, {
      name: "Finance",
      members: ["charlie", "david"],
    });
    const group = (await model.groups.findOne({ name: "Finance" }))!;
    await action("alice", "grant", 200, { target: group._id, level: "edit" });
    await action("alice", "role", 200, { user: "charlie", role: "Viewer" });
    await expectStatus("charlie", `upload/${doc}`, 403, "blocked", "v.txt");
    await expectStatus("david", `upload/${doc}`, 403, "blocked", "v.txt");
    await action("bob", "trash", 200);
    await action("alice", "role", 409, { user: "bob", role: "Viewer" });
    await expectStatus("", publicPath, 410);
    assert.deepEqual(
      Object.keys(
        (await (await request("charlie", "documents")).json())[0],
      ).sort(),
      ["deleted", "deletedBy", "filename", "id"],
    );
    await expectStatus("david", `${docPath}/${version}`, 403);
    await action("alice", "group", 200, {
      id: group._id,
      name: group.name,
      members: [],
    });
    assert.deepEqual(
      await (await request("charlie", "documents?q=report")).json(),
      [],
    );
    await action("alice", "restore", 200);
    await expectStatus("", publicPath, 200);
  });
  await t.test(
    "restore preserves expiry; revoke and purge are permanent",
    async () => {
      const key = model.digest(link),
        original = (await model.links.findOne({ _id: key }))!.expiry;
      await action("bob", "trash", 200);
      await action("bob", "restore", 200);
      assert.deepEqual(
        (await model.links.findOne({ _id: key }))!.expiry,
        original,
      );
      await model.links.updateOne(
        { _id: key },
        { $set: { expiry: new Date(0) } },
      );
      await expectStatus("", publicPath, 410);
      const second = (
        await (await action("alice", "link", 200, { minutes: 60 })).json()
      ).path
        .split("/")
        .pop();
      await action("alice", "revoke", 200, { link: model.digest(second) });
      await action("bob", "trash", 200);
      await action("bob", "restore", 200);
      await expectStatus("", `public/${second}`, 404);
      await action("bob", "trash", 200);
      await action("alice", "purge", 200);
      assert.equal(await model.links.countDocuments({ doc }), 0);
      await expectStatus("", publicPath, 404);
      await cleanup();
      assert.equal(await model.jobs.countDocuments(), 0);
    },
  );
  await t.test(
    "overdue trash is inaccessible before cleanup and removed by the worker",
    async () => {
      const { id } = await (
        await expectStatus("alice", "upload", 201, "a,b", "sheet.csv")
      ).json();
      await model.documents.updateOne(
        { _id: id },
        { $set: { deleted: new Date(Date.now() - model.WEEK - 1) } },
      );
      await expectStatus("alice", `documents/${id}`, 404);
      await cleanup();
      assert.equal(await model.documents.countDocuments({ _id: id }), 0);
    },
  );
});
