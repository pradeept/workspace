import {
  client,
  documents,
  groups,
  jobs,
  links,
  sessions,
  users,
  type Role,
} from "../src/server/model";
import { hashPassword } from "../src/server/auth";
import { ensureBucket } from "../src/server/storage";
async function main() {
  await ensureBucket();
  for (const [name, role] of Object.entries({
    Alice: "Admin",
    Bob: "Editor",
    Charlie: "Editor",
    David: "Viewer",
  })) {
    await users.updateOne(
      { _id: name.toLowerCase() },
      {
        $setOnInsert: {
          name,
          role: role as Role,
          password: hashPassword("Workspace-demo1"),
        },
      },
      { upsert: true },
    );
  }
  await Promise.all([
    sessions.createIndex({ expiry: 1 }, { expireAfterSeconds: 0 }),
    documents.createIndex({ owner: 1 }),
    documents.createIndex({ "grants.target": 1 }),
    documents.createIndex({ deleted: 1 }),
    groups.createIndex({ members: 1 }),
    links.createIndex({ doc: 1 }),
    jobs.createIndex({ due: 1 }),
  ]);
  console.log("Storage ready; demo users seeded.");
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => client.close());
