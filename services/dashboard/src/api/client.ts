import { demoMode, sample } from "./demo";
const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3000";
const GATEWAY_BASE_URL: string = import.meta.env.VITE_GATEWAY_BASE_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

let token: string | undefined;
export function setToken(value?: string) {
  token = value;
}

async function request<T>(baseUrl: string, path: string, init?: RequestInit): Promise<T> {
  if (demoMode) {
    if (init?.method || baseUrl !== API_BASE_URL) throw new ApiError("Read-only demo", 403);
    return sample(path) as T;
  }
  const current = token;
  const headers = new Headers(init?.headers);
  if (current) headers.set("Authorization", "Bearer " + current);
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  if (response.status === 401 && current && current === token)
    window.dispatchEvent(new Event("session-ended"));
  if (!response.ok) {
    const body = await response.text();
    throw new ApiError(body || response.statusText, response.status);
  }
  return response.json() as Promise<T>;
}

export function apiGet<T>(path: string): Promise<T> {
  return request<T>(API_BASE_URL, path);
}

export function apiPost<T>(path: string, body: unknown): Promise<T> {
  return request<T>(API_BASE_URL, path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function apiUpload<T>(path: string, file: File): Promise<T> {
  const formData = new FormData();
  formData.append("file", file);
  return request<T>(API_BASE_URL, path, { method: "POST", body: formData });
}

export function gatewayPost<T>(path: string, body: unknown): Promise<T> {
  return request<T>(GATEWAY_BASE_URL, path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
