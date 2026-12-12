import crypto from 'node:crypto';
import DownloadDevice from '../Modals/DownloadDevice.js';

export const downloadDeviceCookieName = (deviceId) => `yourtube_dl_device_${deviceId}`;

export function getDownloadDeviceToken(req, deviceId) {
  const headerToken = req.get?.('x-download-device-token');
  if (typeof headerToken === 'string' && headerToken) return headerToken;
  const name = downloadDeviceCookieName(deviceId);
  const cookie = String(req.headers?.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  if (!cookie) return null;
  try { return decodeURIComponent(cookie.slice(name.length + 1)); } catch { return null; }
}

const hashToken = (token) => crypto.createHash('sha256').update(token).digest();

function matchesToken(candidate, storedHash) {
  if (typeof candidate !== 'string' || candidate.length < 32 || candidate.length > 128 || !storedHash) return false;
  const supplied = hashToken(candidate);
  const expected = Buffer.from(storedHash, 'hex');
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

export async function authenticateDownloadDevice(userId, deviceId, token) {
  if (typeof deviceId !== 'string' || !/^[0-9a-f-]{36}$/i.test(deviceId)) return null;
  if (typeof token !== 'string' || token.length < 32 || token.length > 128) return null;
  const device = await DownloadDevice.findOne({ userId, deviceId, revokedAt: null }).select('+tokenHash');
  if (!device || !matchesToken(token, device.tokenHash)) return null;
  return device;
}
