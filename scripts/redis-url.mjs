// Parse copied URLs as data only. Never run a shell command or echo a secret.
export function redisUrl(raw) {
  const value = raw?.trim();
  if (!value) throw Error("REDIS_URL is empty. Add it under the Render web service's Environment tab.");
  const text = value
    .replace(/^REDIS_URL\s*=\s*/i, "")
    .replace(/^redis-cli\s+(?:--tls\s+)?-u\s+/i, "")
    .replace(/\s+--tls$/i, "")
    .replace(/^(['"])(.*)\1$/, "$2")
    .trim();
  if (/^https?:/i.test(text))
    throw Error("REDIS_URL is a REST endpoint. Copy the Upstash Redis TCP URL instead.");
  const invalid = "REDIS_URL must contain one Redis TCP URL, including its password, hostname and port.";
  if (!/^rediss?:\/\//i.test(text) || /\s/.test(text) || !URL.canParse(text)) throw Error(invalid);
  const url = new URL(text);
  if (!url.hostname || !url.port || url.hash || !/^\/(?:\d+)?$|^$/.test(url.pathname)) throw Error(invalid);
  if (url.hostname.toLowerCase().endsWith(".upstash.io")) {
    if (!url.password) throw Error("REDIS_URL has no password. Copy the full Upstash TCP connection string.");
    // Upstash's CLI may specify TLS separately from a redis:// URI.
    url.protocol = "rediss:";
  }
  if (url.protocol !== "rediss:" && url.hostname !== "127.0.0.1")
    throw Error("REDIS_URL requires TLS. Use rediss:// for remote Redis.");
  return url.href;
}
