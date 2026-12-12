import { MongoClient, type ClientSession } from "mongodb";
import { createHash, randomBytes, randomUUID } from "node:crypto";

export type Role = "Admin" | "Editor" | "Viewer";
export type Level = "view" | "edit";
export interface User {
  _id: string;
  name: string;
  role: Role;
  password: string;
}
export interface Group {
  _id: string;
  name: string;
  members: string[];
}
export interface Grant {
  target: string;
  level: Level;
}
export interface Version {
  id: string;
  key: string;
  filename: string;
  by: string;
  at: Date;
  size: number;
}
export interface Doc {
  _id: string;
  filename: string;
  type: string;
  owner: string;
  versions: Version[];
  grants: Grant[];
  created: Date;
  updated: Date;
  deleted: Date | null;
  deletedBy: string | null;
}
export interface Link {
  _id: string;
  doc: string;
  version: string;
  creator: string;
  expiry: Date;
  visible: boolean;
  error_reason: string | null;
  revoked: boolean;
}
export class Fault extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function requireThat(
  ok: unknown,
  status: number,
  message: string,
): asserts ok {
  if (!ok) throw new Fault(status, message);
}
const shared = globalThis as typeof globalThis & {
  workspaceMongo?: MongoClient;
};
export const client = (shared.workspaceMongo ??= new MongoClient(
  process.env.MONGO_URL ??
    "mongodb://127.0.0.1:27018/?replicaSet=rs0&directConnection=true",
));
export const db = client.db(process.env.MONGO_DB ?? "workspace");
export const users = db.collection<User>("users");
export const groups = db.collection<Group>("groups");
export const documents = db.collection<Doc>("documents");
export const links = db.collection<Link>("links");
export const jobs = db.collection<{ _id: string; due: Date }>("fileJobs");
export const sessions = db.collection<{
  _id: string;
  user: string;
  expiry: Date;
}>("sessions");
const locks = db.collection<{ _id: string; tick: number }>("locks");
export const token = () => randomBytes(32).toString("base64url");
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const id = randomUUID;
export const WEEK = 7 * 86400000;

// Serialize policy mutations and upload finalization in this single-workspace demo.
// Acquiring the same write lock first makes a stale transaction retry on conflict.
export async function write<T>(fn: (s: ClientSession) => Promise<T>) {
  return client.withSession((s) =>
    s.withTransaction(async () => {
      await locks.updateOne(
        { _id: "workspace" },
        { $inc: { tick: 1 } },
        { session: s, upsert: true },
      );
      return fn(s);
    }),
  );
}
export async function actor(userId: string, session?: ClientSession) {
  const user = await users.findOne({ _id: userId }, { session });
  requireThat(user, 401, "Sign in to continue.");
  const memberships = await groups.distinct(
    "_id",
    { members: userId },
    { session },
  );
  return { id: userId, role: user.role, targets: [userId, ...memberships] };
}
export type Actor = Awaited<ReturnType<typeof actor>>;
export function scope(a: Actor) {
  return a.role === "Admin"
    ? {}
    : { $or: [{ owner: a.id }, { "grants.target": { $in: a.targets } }] };
}
export function rights(a: Actor, d: Doc) {
  const manager =
    a.role === "Admin" || (a.id === d.owner && a.role === "Editor");
  const edit =
    !d.deleted &&
    (manager ||
      (a.role === "Editor" &&
        d.grants.some(
          (g) => a.targets.includes(g.target) && g.level === "edit",
        )));
  return { manager, edit, share: edit, read: !d.deleted || manager };
}
export async function accessible(
  a: Actor,
  docId: string,
  session?: ClientSession,
) {
  const d = await documents.findOne({ _id: docId, ...scope(a) }, { session });
  requireThat(
    d && (!d.deleted || +d.deleted + WEEK > Date.now()),
    404,
    "Document not found.",
  );
  return d;
}
