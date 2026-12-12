import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { digest, requireThat, sessions, token, users } from "./model";
export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 32).toString("hex")}`;
}
export async function login(name: string, password: string) {
  const user = await users.findOne({ _id: name.toLowerCase() });
  const [salt, hash] = (user?.password ?? `none:${"00".repeat(32)}`).split(":");
  requireThat(
    timingSafeEqual(scryptSync(password, salt, 32), Buffer.from(hash, "hex")) &&
      user,
    401,
    "Incorrect name or password.",
  );
  const value = token();
  await sessions.insertOne({
    _id: digest(value),
    user: user._id,
    expiry: new Date(Date.now() + 8 * 3600000),
  });
  return value;
}
export async function identity(value?: string) {
  const record =
    value &&
    (await sessions.findOne({
      _id: digest(value),
      expiry: { $gt: new Date() },
    }));
  requireThat(record, 401, "Sign in to continue.");
  return record.user;
}
