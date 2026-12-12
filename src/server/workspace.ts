import type { ClientSession } from "mongodb";
import {
  accessible,
  actor,
  digest,
  documents,
  groups,
  id,
  links,
  requireThat,
  rights,
  scope,
  token,
  users,
  WEEK,
  write,
  type Actor,
  type Role,
} from "./model";
import { fileResponse, purge } from "./files";

export async function list(a: Actor, query: URLSearchParams) {
  const search = (query.get("q") ?? "")
    .slice(0, 255)
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const type = query.get("type");
  const rows = await documents
    .find({
      ...scope(a),
      filename: { $regex: search, $options: "i" },
      ...(type ? { type } : {}),
      $and: [
        {
          $or: [
            { deleted: null },
            { deleted: { $gt: new Date(Date.now() - WEEK) } },
          ],
        },
      ],
    })
    .sort({ updated: -1 })
    .toArray();
  return rows.map((d) => ({
    id: d._id,
    filename: d.filename,
    deleted: d.deleted,
    deletedBy: d.deletedBy,
    ...(!rights(a, d).read
      ? {}
      : {
          type: d.type,
          size: d.versions.at(-1)!.size,
          owner: d.owner,
          updated: d.updated,
        }),
  }));
}
export async function detail(a: Actor, docId: string) {
  const d = await accessible(a, docId),
    permissions = rights(a, d);
  requireThat(
    permissions.read,
    403,
    "Only the owner and admins can open a trashed document.",
  );
  const existingLinks = permissions.manager
    ? await links
        .find({ doc: docId, revoked: false, expiry: { $gt: new Date() } })
        .toArray()
    : [];
  return {
    id: docId,
    filename: d.filename,
    type: d.type,
    created: d.created,
    owner: d.owner,
    deleted: d.deleted,
    versions: d.versions.map(({ key, ...v }) => v).reverse(),
    grants: permissions.manager ? d.grants : [],
    permissions,
    links: existingLinks.map((l) => ({
      id: l._id,
      version: l.version,
      expiry: l.expiry,
    })),
  };
}
type Input = Record<string, unknown>;
function text(v: unknown) {
  requireThat(
    typeof v === "string" && v.length > 0 && v.length <= 255,
    400,
    "Invalid input.",
  );
  return v;
}
async function adminChange(
  a: Actor,
  action: string,
  body: Input,
  s: ClientSession,
) {
  requireThat(a.role === "Admin", 403, "Admin access required.");
  if (action === "role") {
    const target = text(body.user),
      role = text(body.role) as Role;
    requireThat(
      ["Admin", "Editor", "Viewer"].includes(role),
      400,
      "Unknown role.",
    );
    const u = await users.findOne({ _id: target }, { session: s });
    requireThat(u, 404, "User not found.");
    if (role === "Viewer")
      requireThat(
        !(await documents.findOne({ owner: target }, { session: s })),
        409,
        "A document owner cannot become a viewer, including while their document is in trash.",
      );
    if (u.role === "Admin" && role !== "Admin")
      requireThat(
        (await users.countDocuments({ role: "Admin" }, { session: s })) > 1,
        409,
        "Keep at least one admin.",
      );
    await users.updateOne({ _id: target }, { $set: { role } }, { session: s });
  } else {
    const name = text(body.name).trim(),
      members = body.members;
    requireThat(
      name &&
        Array.isArray(members) &&
        members.every((m) => typeof m === "string"),
      400,
      "Choose a group name and valid members.",
    );
    const unique = [...new Set<string>(members)];
    requireThat(
      (await users.countDocuments({ _id: { $in: unique } }, { session: s })) ===
        unique.length,
      400,
      "Unknown group member.",
    );
    const groupId = body.id ? text(body.id) : id();
    const result = await groups.updateOne(
      { _id: groupId },
      { $set: { name, members: unique } },
      { upsert: !body.id, session: s },
    );
    requireThat(
      result.matchedCount || result.upsertedCount,
      404,
      "Group not found.",
    );
  }
  return { ok: true };
}
export async function mutate(user: string, action: string, body: Input) {
  return write(async (s) => {
    const a = await actor(user, s);
    if (action === "role" || action === "group")
      return adminChange(a, action, body, s);
    const d = await accessible(a, text(body.doc), s),
      p = rights(a, d),
      session = { session: s };
    if (action === "grant" || action === "ungrant") {
      requireThat(
        !d.deleted && (p.manager || (p.share && action === "grant")),
        403,
        "Sharing change not allowed.",
      );
      const target = text(body.target);
      const recipient = await users.findOne({ _id: target }, session);
      const group =
        !recipient && (await groups.findOne({ _id: target }, session));
      requireThat(recipient || group, 400, "Unknown recipient.");
      requireThat(target !== d.owner, 400, "The owner already has access.");
      const grants = d.grants.filter((g) => g.target !== target);
      if (action === "grant") {
        const level = body.level;
        requireThat(
          level === "view" || level === "edit",
          400,
          "Unknown permission.",
        );
        requireThat(
          level !== "edit" ||
            (p.manager && recipient?.role === "Editor") ||
            (a.role === "Admin" && recipient?.role !== "Viewer"),
          403,
          "Edit access is not allowed.",
        );
        requireThat(
          p.manager ||
            (recipient &&
              !d.grants.some((g) => g.target === target && g.level === "edit")),
          403,
          "Shared editors may only grant individual view access.",
        );
        grants.push({ target, level });
      }
      await documents.updateOne({ _id: d._id }, { $set: { grants } }, session);
    } else {
      requireThat(p.manager, 403, "Only the owner or an admin can do that.");
      switch (action) {
        case "trash":
        case "restore": {
          const trash = action === "trash";
          requireThat(
            trash !== Boolean(d.deleted),
            409,
            "Document state has changed.",
          );
          await documents.updateOne(
            { _id: d._id },
            {
              $set: {
                deleted: trash ? new Date() : null,
                deletedBy: trash ? a.id : null,
              },
            },
            session,
          );
          await links.updateMany(
            {
              doc: d._id,
              ...(!trash
                ? { revoked: false, expiry: { $gt: new Date() } }
                : {}),
            },
            {
              $set: {
                visible: !trash,
                error_reason: trash ? "the file is deleted" : null,
              },
            },
            session,
          );
          break;
        }
        case "purge":
          requireThat(d.deleted, 409, "Move the document to trash first.");
          await purge(d, s);
          break;
        case "link": {
          requireThat(!d.deleted, 409, "Restore the document first.");
          const minutes = Number(body.minutes);
          requireThat(
            [15, 60, 1440].includes(minutes),
            400,
            "Choose a supported expiry.",
          );
          const value = token();
          await links.insertOne(
            {
              _id: digest(value),
              doc: d._id,
              version: d.versions.at(-1)!.id,
              creator: a.id,
              expiry: new Date(Date.now() + minutes * 60000),
              revoked: false,
              visible: true,
              error_reason: null,
            },
            session,
          );
          return { path: `/share/${value}` };
        }
        case "revoke": {
          const result = await links.updateOne(
            { _id: text(body.link), doc: d._id },
            { $set: { revoked: true, visible: false } },
            session,
          );
          requireThat(result.matchedCount, 404, "Link not found.");
          break;
        }
        default:
          requireThat(false, 404, "Action not found.");
      }
    }
    return { ok: true };
  });
}
export async function directory(a: Actor) {
  requireThat(a.role !== "Viewer", 403, "Directory unavailable.");
  const [people, teams] = await Promise.all([
    users.find({}, { projection: { password: 0 } }).toArray(),
    groups
      .find({}, { projection: a.role === "Admin" ? {} : { members: 0 } })
      .toArray(),
  ]);
  return { people, teams };
}
export async function publicPreview(value: string, content: boolean) {
  const l = await links.findOne({ _id: digest(value) });
  requireThat(l && !l.revoked, 404, "Link unavailable.");
  requireThat(+l.expiry > Date.now(), 410, "Link expired.");
  const d = await documents.findOne({ _id: l.doc });
  requireThat(
    d && (!d.deleted || +d.deleted + WEEK > Date.now()),
    404,
    "Link unavailable.",
  );
  requireThat(l.visible && !d.deleted, 410, "The file is deleted.");
  return content
    ? fileResponse(d, l.version, true)
    : { filename: d.filename, type: d.type, expiry: l.expiry };
}
