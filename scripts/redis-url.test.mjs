import test from "node:test";
import assert from "node:assert/strict";
import { redisUrl } from "./redis-url.mjs";
const url = "rediss://default:example%40pw@test.upstash.io:6379";
test("Upstash always uses TLS and preserves encoded credentials", () => {
  for (const input of [
    url,
    url.replace("rediss:", "redis:"),
    ' REDIS_URL="' + url + '" ',
    "redis-cli --tls -u " + url,
    "redis-cli -u '" + url + "' --tls",
  ]) {
    assert.equal(redisUrl(input), url);
  }
});
test("local development keeps its database number", () => {
  assert.equal(redisUrl("redis://127.0.0.1:6380/8"), "redis://127.0.0.1:6380/8");
});
test("rejects REST, missing credentials, invalid input and unsecured remote URLs without exposing secrets", () => {
  for (const input of [
    undefined,
    "https://test.upstash.io",
    "rediss://test.upstash.io:6379",
    "redis://default:secret@other.example:6379",
    "rediss://default:secret@test.upstash.io:invalid",
  ]) {
    assert.throws(
      () => redisUrl(input),
      (e) =>
        e.message.includes("REDIS_URL") &&
        !JSON.stringify(e).includes("secret") &&
        !e.message.includes("secret"),
    );
  }
});
