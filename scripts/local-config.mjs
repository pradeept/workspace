import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";

// Preserve existing local settings on repeated setup. Generate secrets only for a fresh setup.
let { S3_ACCESS_KEY: accessKey, S3_SECRET_KEY: secretKey } = process.env;
if (!accessKey || !secretKey) {
  accessKey = randomBytes(12).toString("hex");
  secretKey = randomBytes(32).toString("hex");
  try {
    await writeFile(
      ".env.local",
      `S3_ACCESS_KEY=${accessKey}\nS3_SECRET_KEY=${secretKey}\n`,
      { flag: "wx", mode: 0o600 },
    );
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    throw Error(
      "Set S3_ACCESS_KEY and S3_SECRET_KEY in your existing .env.local, then rerun pnpm setup:local.",
    );
  }
}
await mkdir(".local-data/config", { recursive: true, mode: 0o700 });
await writeFile(
  ".local-data/config/s3.json",
  JSON.stringify({
    identities: [
      {
        name: "workspace",
        credentials: [{ accessKey, secretKey }],
        actions: ["Admin", "Read", "Write", "List", "Tagging"],
      },
    ],
  }),
  { mode: 0o600 },
);
console.log("Local storage configuration ready.");
