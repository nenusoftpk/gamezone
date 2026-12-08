export function isSecureRequest(request) {
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0].trim().toLowerCase();
  if (forwardedProto === "https" || forwardedProto === "http") return forwardedProto === "https";
  return new URL(request.url).protocol === "https:";
}
