import { loadDotEnv } from "@payrecon/shared";
loadDotEnv();

import { hashSync } from "bcryptjs";
import { randomBytes } from "node:crypto";
process.env.JWT_SECRET = randomBytes(32).toString("hex");
const hash = hashSync("test-only", 4);
process.env.AUTH_USERS = JSON.stringify(
  ["admin", "operator", "viewer"].map((role) => ({ username: role, role, hash })),
);
