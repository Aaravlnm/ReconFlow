import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { hashSync } from "bcryptjs";

const [, , username, role] = process.argv;
if (!/^[a-zA-Z0-9_.-]{1,48}$/.test(username ?? "") || !["admin", "operator", "viewer"].includes(role)) {
  throw new Error("Usage: npm run account -- <username> <admin|operator|viewer>");
}
let env = readFileSync(".env", "utf8");
const saved = env.match(/^AUTH_USERS='(.+)'$/m);
if (!saved && /^AUTH_USERS=/m.test(env)) throw new Error("Expected single-quoted AUTH_USERS JSON");
const users = JSON.parse(saved?.[1] ?? "[]");
if (users.some((user) => user.username === username)) throw new Error("Account already exists");
const password = randomBytes(18).toString("base64url");
users.push({ username, role, hash: hashSync(password, 12) });
const entry = "AUTH_USERS='" + JSON.stringify(users) + "'";
env = saved ? env.replace(saved[0], () => entry) : env + "\n" + entry + "\n";
if (!/^JWT_SECRET=/m.test(env)) env += "JWT_SECRET=" + randomBytes(32).toString("hex") + "\n";
writeFileSync(".env", env);
console.log("Save this password now. It will only be displayed once.\n" + password);
