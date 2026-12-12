import type { ClientSession } from "mongodb";
import {
  accessible,
  actor,
  documents,
  id,
  jobs,
  links,
  requireThat,
  rights,
  WEEK,
  write,
  type Doc,
} from "./model";
import { put, remove, stream } from "./storage";

const limit = 5_000_000;
export async function readUpload(req: Request) {
  requireThat(
    req.body && Number(req.headers.get("content-length") ?? 0) <= limit,
    400,
    "Choose a file up to 5 MB.",
  );
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      requireThat(false, 400, "Choose a file up to 5 MB.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, size);
}
function fileType(filename: string, bytes: Buffer) {
  requireThat(
    filename.length <= 255 && !/[/\\\x00-\x1f]/.test(filename),
    400,
    "Invalid filename.",
  );
  const type = filename.match(/\.(pdf|csv|txt)$/i)?.[1].toLowerCase();
  requireThat(type, 400, "Choose a PDF, CSV or TXT file.");
  if (type === "pdf")
    requireThat(
      bytes.subarray(0, 5).toString() === "%PDF-",
      400,
      "File is not a PDF.",
    );
  else {
    let valid = !bytes.includes(0);
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      valid = false;
    }
    requireThat(valid, 400, "CSV and TXT files must contain UTF-8 text.");
  }
  return type;
}
export async function upload(
  user: string,
  docId: string | undefined,
  req: Request,
) {
  const authorize = async (s?: ClientSession) => {
    const a = await actor(user, s);
    if (!docId) {
      requireThat(a.role !== "Viewer", 403, "Upload is not allowed.");
      return;
    }
    const d = await accessible(a, docId, s);
    requireThat(rights(a, d).edit, 403, "Version upload is not allowed.");
    return d;
  };
  await authorize();
  let filename = "";
  try {
    filename = decodeURIComponent(req.headers.get("x-filename") ?? "");
  } catch {
    /* invalid filename below */
  }
  const bytes = await readUpload(req);
  const type = fileType(filename, bytes);
  const key = id(),
    documentId = docId ?? id();
  await jobs.insertOne({ _id: key, due: new Date(Date.now() + 3600000) });
  try {
    await put(key, bytes);
    await write(async (s) => {
      const previous = await authorize(s);
      requireThat(
        !previous || previous.type === type,
        400,
        "A version must keep the document's file type.",
      );
      const at = new Date(),
        version = { id: key, key, filename, at, by: user, size: bytes.length };
      if (previous)
        await documents.updateOne(
          { _id: documentId },
          { $push: { versions: version }, $set: { updated: at } },
          { session: s },
        );
      else
        await documents.insertOne(
          {
            _id: documentId,
            filename,
            type,
            owner: user,
            created: at,
            updated: at,
            versions: [version],
            grants: [],
            deleted: null,
            deletedBy: null,
          },
          { session: s },
        );
      const lease = await jobs.deleteOne(
        { _id: key, due: { $gt: new Date() } },
        { session: s },
      );
      requireThat(lease.deletedCount, 409, "Upload timed out. Please retry.");
    });
  } catch (e) {
    await jobs.updateOne({ _id: key }, { $set: { due: new Date() } });
    throw e;
  }
  return { id: documentId };
}
export async function fileResponse(d: Doc, versionId: string, preview = false) {
  const v = d.versions.find((v) => v.id === versionId);
  requireThat(v, 404, "Version not found.");
  const type =
    preview && d.type !== "pdf"
      ? "text/plain; charset=utf-8"
      : ({ pdf: "application/pdf", txt: "text/plain", csv: "text/csv" }[
          d.type
        ] ?? "application/octet-stream");
  return new Response(await stream(v.key), {
    headers: {
      "Content-Type": type,
      "Content-Length": String(v.size),
      "Cache-Control": "private, no-store",
      "Content-Disposition": `${preview ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(v.filename)}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        d.type === "pdf"
          ? "frame-ancestors 'self'"
          : "sandbox; frame-ancestors 'self'",
    },
  });
}
export async function purge(d: Doc, session: ClientSession) {
  await jobs.insertMany(
    d.versions.map((v) => ({ _id: v.key, due: new Date() })),
    { session },
  );
  await links.deleteMany({ doc: d._id }, { session });
  await documents.deleteOne({ _id: d._id }, { session });
}
export async function cleanup() {
  const cutoff = new Date(Date.now() - WEEK);
  for await (const row of documents.find(
    { deleted: { $ne: null, $lte: cutoff } },
    { projection: { _id: 1 } },
  )) {
    await write(async (s) => {
      const d = await documents.findOne(
        { _id: row._id, deleted: { $ne: null, $lte: cutoff } },
        { session: s },
      );
      if (d) await purge(d, s);
    });
  }
  for await (const job of jobs.find({ due: { $lte: new Date() } })) {
    if (
      !(await documents.findOne(
        { "versions.key": job._id },
        { projection: { _id: 1 } },
      ))
    )
      await remove(job._id);
    await jobs.deleteOne({ _id: job._id });
  }
}
