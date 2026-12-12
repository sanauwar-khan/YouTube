export function getClientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || "").slice(0, 128);
}
