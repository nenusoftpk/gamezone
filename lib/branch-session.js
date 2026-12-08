import { isSecureRequest } from "@/lib/request-security";

const COOKIE_NAME = "gz-branch-session";
const SESSION_SECONDS = 12 * 60 * 60;
const encoder = new TextEncoder();

export function getBranchAuthSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET must contain at least 32 characters.");
  return secret;
}

function encode(bytes) {
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decode(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function key(secret, usages) {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, usages);
}

export async function createBranchToken(account, secret) {
  const header = encode(encoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload = encode(encoder.encode(JSON.stringify({
    sub: String(account.id),
    role: account.role,
    tenantId: String(account.tenantId),
    name: account.name,
    employeeId: account.employeeId === undefined ? undefined : String(account.employeeId),
    customerId: account.customerId === undefined ? undefined : String(account.customerId),
    iss: "gaming-zone",
    aud: "branch",
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS,
  })));
  const input = `${header}.${payload}`;
  const signature = await crypto.subtle.sign("HMAC", await key(secret, ["sign"]), encoder.encode(input));
  return `${input}.${encode(new Uint8Array(signature))}`;
}

export async function verifyBranchToken(token, secret) {
  if (!token || !secret) return null;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const input = `${parts[0]}.${parts[1]}`;
    const valid = await crypto.subtle.verify("HMAC", await key(secret, ["verify"]), decode(parts[2]), encoder.encode(input));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(decode(parts[1])));
    if (payload.iss !== "gaming-zone" || payload.aud !== "branch" || !["admin", "employee", "customer"].includes(payload.role)
      || typeof payload.sub !== "string" || typeof payload.tenantId !== "string"
      || !Number.isFinite(payload.exp) || payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function setBranchCookie(response, token, request) {
  response.cookies.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: isSecureRequest(request),
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_SECONDS,
  });
}

export function clearBranchCookie(response, request) {
  response.cookies.set(COOKIE_NAME, "", {
    httpOnly: true,
    secure: isSecureRequest(request),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export { COOKIE_NAME as BRANCH_COOKIE_NAME };
