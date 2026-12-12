// Run against a seeded local instance. Only the document created by this run is modified.
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { chromium } from "playwright-core";
import { MongoClient } from "mongodb";
const base = process.env.APP_URL ?? "http://127.0.0.1:3130";
if (!["localhost", "127.0.0.1"].includes(new URL(base).hostname))
  throw Error("Use a local workspace.");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const mongo = new MongoClient(
  process.env.MONGO_URL ??
    "mongodb://127.0.0.1:27018/?replicaSet=rs0&directConnection=true",
);
const filename = `browser-check-${randomUUID()}.txt`,
  password = "Workspace-demo1";
let bob, id;
async function login(name, width = 1152) {
  const context = await browser.newContext({
    viewport: { width, height: 800 },
  });
  const p = await context.newPage();
  await p.goto(base);
  await p.getByLabel("Name", { exact: true }).fill(name);
  await p.getByLabel("Password").fill(password);
  await p.getByRole("button", { name: "Sign in" }).click();
  await p.getByRole("heading", { name: "Documents", exact: true }).waitFor();
  return p;
}
async function open(p) {
  await p.reload();
  await p.getByRole("button", { name: filename, exact: true }).click();
  await p.getByRole("heading", { name: "Version history" }).waitFor();
}
async function grant(p, target, level) {
  await p.getByLabel("Recipient").selectOption(target);
  await p.getByLabel("Permission").selectOption(level);
  const response = p.waitForResponse((r) => r.url().endsWith("/actions/grant"));
  await p.getByRole("button", { name: "Grant access" }).click();
  assert.equal((await response).status(), 200);
}
try {
  bob = await login("bob");
  const uploaded = bob.waitForResponse((r) => r.url().endsWith("/api/upload"));
  await bob
    .getByLabel("Upload document")
    .setInputFiles({
      name: filename,
      mimeType: "text/plain",
      buffer: Buffer.from("original text"),
    });
  const uploadResponse = await uploaded;
  assert.equal(uploadResponse.status(), 201);
  id = (await uploadResponse.json()).id;
  await open(bob);
  await bob.getByRole("button", { name: "Create link" }).click();
  const url = await bob.getByLabel("Copy this preview URL").inputValue();
  const anon = await browser.newPage();
  await anon.goto(url);
  const preview = anon.frameLocator("iframe");
  await preview.getByText("original text").waitFor();
  const alice = await login("alice");
  await open(alice);
  await grant(alice, "charlie", "edit");
  const charlie = await login("charlie");
  await open(charlie);
  await grant(charlie, "david", "view");
  const david = await login("david", 390);
  await open(david);
  assert.equal(
    await david.getByRole("button", { name: "Grant access" }).count(),
    0,
  );
  assert.equal(await david.getByLabel("Upload version").count(), 0);
  assert.ok(
    await david.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const download = david.waitForEvent("download");
  await david.getByRole("link", { name: "Download" }).click();
  assert.equal((await download).suggestedFilename(), filename);
  await david.keyboard.press("Escape");
  await david.getByRole("dialog").waitFor({ state: "hidden" });
  await bob.getByRole("button", { name: "Move to trash" }).click();
  await anon.getByText("The file is deleted.").waitFor();
  await david.reload();
  await david.getByText("Deleted by bob", { exact: false }).waitFor();
  await bob.getByRole("button", { name: "Restore document" }).click();
  await preview.getByText("original text").waitFor();
  // Shorten only this generated link to observe real expiry without a fifteen-minute wait.
  const hash = createHash("sha256")
    .update(new URL(url).pathname.split("/").pop())
    .digest("hex");
  await mongo
    .db(process.env.MONGO_DB ?? "workspace")
    .collection("links")
    .updateOne(
      { doc: id, _id: hash },
      { $set: { expiry: new Date(Date.now() + 4500) } },
    );
  await anon.getByText("Link expired.").waitFor({ timeout: 12000 });
  assert.equal(await anon.locator("iframe").count(), 0);
  console.log(
    "Chrome passed: four logins, upload, grants, viewer download, mobile width, Escape, trash, restore and live expiry.",
  );
} finally {
  if (id && bob) {
    await bob.request.post(`${base}/api/actions/trash`, { data: { doc: id } });
    await bob.request.post(`${base}/api/actions/purge`, { data: { doc: id } });
  }
  await browser.close();
  await mongo.close();
}
