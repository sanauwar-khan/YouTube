import crypto from 'node:crypto';
import mongoose from 'mongoose';
import Download from '../Modals/Download.js';
import DownloadDevice from '../Modals/DownloadDevice.js';
import Subscription from '../Modals/Subscription.js';
import User from '../Modals/Auth.js';
import Video from '../Modals/video.js';
import { createMediaToken } from '../lib/mediaAccess.js';
import { downloadPlans, getPlanForSubscription } from '../lib/downloadPlans.js';
import { expireStaleDownloads, failDownload, releaseDailyDownload, reserveDailyDownload } from '../lib/downloadLifecycle.js';
import { isInCurrentDownloadDay } from '../lib/downloadQuota.js';
import { getClientIp } from '../lib/requestMetadata.js';
import { authenticateDownloadDevice, downloadDeviceCookieName, getDownloadDeviceToken } from '../lib/downloadDeviceAuth.js';

const istDayStart = (date = new Date()) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00+05:30`);
};

async function getCurrentPlan(userId) {
  const subscription = await Subscription.findOne({
    userId, status: { $in: ['active', 'cancelled'] }, expiresAt: { $gt: new Date() },
  }).sort({ createdAt: -1 });
  return { subscription, plan: getPlanForSubscription(subscription), config: downloadPlans[getPlanForSubscription(subscription)] };
}

function parseDeviceMetadata(userAgent = '') {
  const ua = String(userAgent).slice(0, 512);
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) && !/Chrome\//.test(ua) ? 'Safari' : 'Unknown browser';
  const operatingSystem = /Windows NT/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Unknown';
  const type = /iPad|Tablet/.test(ua) ? 'tablet' : /Mobile|iPhone|Android/.test(ua) ? 'mobile' : /Windows|Macintosh|Linux/.test(ua) ? 'desktop' : 'unknown';
  return { browser, operatingSystem, type };
}

function safeDeviceName(value, fallback) {
  const name = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 80) : '';
  return name || fallback;
}

export async function listDownloadDevices(req, res) {
  try {
    const userId = String(req.auth.sub);
    const [{ plan, config }, devices] = await Promise.all([
      getCurrentPlan(userId),
      DownloadDevice.find({ userId, revokedAt: null }).select('-tokenHash').sort({ registeredAt: 1 }).lean(),
    ]);
    res.json({ devices, plan, deviceLimit: config.devices });
  } catch (error) {
    console.error('Could not load download devices:', error);
    res.status(500).json({ message: 'Unable to load registered devices' });
  }
}

export async function registerDownloadDevice(req, res) {
  try {
    const userId = String(req.auth.sub);
    const { plan, config } = await getCurrentPlan(userId);
    const metadata = parseDeviceMetadata(req.get('user-agent'));
    const fallbackName = `${metadata.browser} on ${metadata.operatingSystem}`;
    const deviceName = safeDeviceName(req.body?.name, fallbackName);
    const token = crypto.randomBytes(32).toString('base64url');

    for (let slot = 0; slot < config.devices; slot += 1) {
      if (await DownloadDevice.exists({ userId, slot, revokedAt: null })) continue;
      const deviceId = crypto.randomUUID();
      try {
        const device = await DownloadDevice.create({
          userId, deviceId, tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
          name: deviceName, type: metadata.type, browser: metadata.browser,
          operatingSystem: metadata.operatingSystem, slot,
        });
        const output = device.toObject();
        delete output.tokenHash;
        res.set?.('Cache-Control', 'no-store');
        res.cookie?.(downloadDeviceCookieName(deviceId), token, {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
          path: '/',
          maxAge: 365 * 24 * 60 * 60 * 1000,
        });
        return res.status(201).json({ device: output, plan, deviceLimit: config.devices });
      } catch (error) {
        if (error.code !== 11000) throw error;
      }
    }
    return res.status(409).json({ message: `Your ${plan} plan allows ${config.devices} registered download device${config.devices === 1 ? '' : 's'}. Remove one to register this device.`, deviceLimit: config.devices });
  } catch (error) {
    console.error('Could not register download device:', error);
    res.status(500).json({ message: 'Unable to register this device' });
  }
}

export async function revokeDownloadDevice(req, res) {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.deviceId)) return res.status(400).json({ message: 'Invalid device' });
  try {
    const device = await DownloadDevice.findOneAndUpdate(
      { userId: req.auth.sub, deviceId: req.params.deviceId, revokedAt: null },
      { $set: { revokedAt: new Date() } }, { new: true },
    ).select('-tokenHash');
    if (!device) return res.status(404).json({ message: 'Registered device not found' });
    res.clearCookie?.(downloadDeviceCookieName(device.deviceId), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      path: '/',
    });
    res.json({ success: true, device });
  } catch (error) {
    console.error('Could not revoke download device:', error);
    res.status(500).json({ message: 'Unable to remove registered device' });
  }
}

async function authorizeDevice(req, userId, deviceId, deviceToken, deviceLimit) {
  if (typeof deviceId !== 'string' || typeof deviceToken !== 'string') return { error: 'Register this browser in Downloads before downloading.', status: 403 };
  const device = await authenticateDownloadDevice(userId, deviceId, deviceToken);
  if (!device) return { error: 'This download device is not registered or has been revoked.', status: 403 };
  if (device.slot >= deviceLimit) return { error: 'Your plan device limit has changed. Remove an older device or update your plan.', status: 403 };
  await DownloadDevice.updateOne({ _id: device._id, revokedAt: null }, { $set: { lastUsedAt: new Date() } });
  return { device };
}

export async function listDownloads(req, res) {
  try {
    const userId = String(req.auth.sub);
    await expireStaleDownloads(userId);
    const [{ plan, config }, items, usage] = await Promise.all([
      getCurrentPlan(userId),
      Download.find({ userId }).populate('videoId', 'videotitle filename filesize thumbnail thumbnailUrl').sort({ downloadedAt: -1 }),
      User.findById(userId).select('dailyDownloadCount dailyDownloadDate'),
    ]);
    const deviceIds = [...new Set(items.map((item) => item.deviceId).filter(Boolean))];
    const devices = await DownloadDevice.find({ userId, deviceId: { $in: deviceIds } }).select('deviceId name').lean();
    const deviceById = new Map(devices.map((device) => [device.deviceId, device]));
    const today = istDayStart();
    const used = usage?.dailyDownloadDate?.getTime() === today.getTime() ? Math.max(0, usage.dailyDownloadCount || 0) : 0;
    const downloads = items.map((item) => {
      const entry = item.toObject();
      entry.device = deviceById.get(item.deviceId) || null;
      if (entry.videoId) {
        entry.videoId.thumbnailUrl = entry.videoId.thumbnailUrl || entry.videoId.thumbnail || null;
        entry.videoId.mediaUrl = `/video/media/${entry.videoId._id}?token=${encodeURIComponent(createMediaToken({ videoId: entry.videoId._id, userId, scope: 'watch' }))}`;
      }
      return entry;
    });
    res.json({ downloads, plan, limit: config.downloads, used, remaining: Math.max(0, config.downloads - used), devices: (await DownloadDevice.find({ userId, revokedAt: null }).select('-tokenHash').sort({ registeredAt: 1 }).lean()), deviceLimit: config.devices });
  } catch (error) {
    console.error('Could not load downloads:', error);
    res.status(500).json({ message: 'Unable to load downloads' });
  }
}

export async function requestDownload(req, res) {
  try {
    const userId = String(req.auth.sub);
    const { videoId } = req.body || {};
    const deviceId = req.get('x-download-device-id');
    const deviceToken = getDownloadDeviceToken(req, deviceId);
    if (!mongoose.isValidObjectId(videoId)) return res.status(400).json({ message: 'Invalid video' });
    await expireStaleDownloads(userId);
    const { subscription, plan, config } = await getCurrentPlan(userId);
    const authorizedDevice = await authorizeDevice(req, userId, deviceId, deviceToken, config.devices);
    if (authorizedDevice.error) return res.status(authorizedDevice.status).json({ message: authorizedDevice.error });
    const video = await Video.findById(videoId).select('+filepath');
    if (!video) return res.status(404).json({ message: 'Video not found' });
    if (video.isPremium && (!subscription || subscription.plan === 'Free')) return res.status(403).json({ message: 'This is a premium video. Choose a paid membership to download it.' });

    const duplicate = await Download.findOne({ userId, videoId, downloadedAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }, status: 'completed' }).sort({ downloadedAt: -1 });
    if (duplicate) {
      const token = createMediaToken({ videoId, userId, scope: 'download', downloadId: duplicate._id, deviceId });
      const quotaUser = await User.findById(userId).select('dailyDownloadCount dailyDownloadDate');
      const used = quotaUser?.dailyDownloadDate?.getTime() === istDayStart().getTime() ? quotaUser.dailyDownloadCount || 0 : 0;
      return res.json({ allowed: true, duplicate: true, download: duplicate, mediaUrl: `/video/media/${videoId}?token=${encodeURIComponent(token)}`, remaining: Math.max(0, config.downloads - used) });
    }

    let item = await Download.findOne({ userId, videoId, inProgress: true }).sort({ downloadedAt: -1 });
    if (!item) item = await Download.findOne({ userId, videoId, status: { $in: ['failed', 'interrupted'] }, inProgress: false }).sort({ downloadedAt: -1 });
    const today = istDayStart();
    if (item && !isInCurrentDownloadDay(item, today)) {
      if (item.quotaReserved) await failDownload(item._id, 'interrupted');
      else await Download.updateOne({ _id: item._id, inProgress: true }, { $set: { status: 'interrupted', inProgress: false } });
      item = null;
    }
    if (item && /^[0-9a-f-]{36}$/i.test(item.deviceId || '') && item.deviceId !== deviceId) return res.status(409).json({ message: 'This download is already active on another registered device.' });
    if (item && item.deviceId && !/^[0-9a-f-]{36}$/i.test(item.deviceId)) {
      await Download.updateOne({ _id: item._id, inProgress: true }, { $set: { deviceId } });
      item.deviceId = deviceId;
    }
    if (item?.status === 'started') return res.status(409).json({ message: 'This download is already in progress.' });
    if (item?.inProgress && !item.quotaReserved && ['authorized', 'started'].includes(item.status)) {
      await Download.updateOne({ _id: item._id, inProgress: true, quotaReserved: { $ne: true } }, { $set: { quotaReserved: true, quotaDayStart: today } });
      item.quotaReserved = true;
      item.quotaDayStart = today;
    }
    if (!item) {
      const quotaUser = await reserveDailyDownload(userId, config.downloads, today);
      if (!quotaUser) return res.status(429).json({ message: `Your ${plan} plan download limit is reached`, remaining: 0 });
      try {
        item = await Download.create({
          userId, videoId, plan, size: Number(video.filesize) || 0,
          ip: getClientIp(req), userAgent: req.get('user-agent'), deviceId,
          status: 'authorized', inProgress: true, quotaReserved: true,
          quotaDayStart: today, downloadedAt: new Date(), expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        });
      } catch (error) {
        await releaseDailyDownload(userId, today);
        if (error.code !== 11000) throw error;
        item = await Download.findOne({ userId, videoId, inProgress: true });
        if (!item) return res.status(409).json({ message: 'A download request is already being processed.' });
      }
    } else if (['failed', 'interrupted'].includes(item.status) || (item.status === 'started' && !item.inProgress)) {
      const legacyReservation = !item.quotaDayStart && !item.quotaReserved && isInCurrentDownloadDay(item, today);
      const quotaUser = legacyReservation ? true : await reserveDailyDownload(userId, config.downloads, today);
      if (!quotaUser) return res.status(429).json({ message: `Your ${plan} plan download limit is reached`, remaining: 0 });
      const resumed = await Download.findOneAndUpdate(
        { _id: item._id, inProgress: false, quotaReserved: { $ne: true } },
        { $set: { plan, deviceId, userAgent: req.get('user-agent'), status: 'authorized', inProgress: true, quotaReserved: true, quotaDayStart: today, downloadedAt: new Date(), expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) } },
        { new: true },
      );
      if (!resumed) {
        if (!legacyReservation) await releaseDailyDownload(userId, today);
        item = await Download.findOne({ _id: item._id });
        if (!item?.inProgress) return res.status(409).json({ message: 'Download retry is already being processed.' });
      } else item = resumed;
    }
    const token = createMediaToken({ videoId, userId, scope: 'download', downloadId: item._id, deviceId });
    const quotaUser = await User.findById(userId).select('dailyDownloadCount dailyDownloadDate');
    const used = quotaUser?.dailyDownloadDate?.getTime() === today.getTime() ? quotaUser.dailyDownloadCount || 0 : 0;
    res.json({ allowed: true, download: item, mediaUrl: `/video/media/${videoId}?token=${encodeURIComponent(token)}`, remaining: Math.max(0, config.downloads - used) });
  } catch (error) {
    console.error('Download authorization failed:', error);
    res.status(500).json({ message: 'Download authorization failed' });
  }
}
