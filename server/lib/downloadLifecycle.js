import User from '../Modals/Auth.js';
import Download from '../Modals/Download.js';

export async function reserveDailyDownload(userId, limit, dayStart) {
  return User.findOneAndUpdate({
    _id: userId,
    $or: [
      { dailyDownloadDate: { $lt: dayStart } },
      { dailyDownloadDate: { $exists: false } },
      { dailyDownloadDate: null },
      { dailyDownloadCount: { $lt: limit } },
    ],
  }, [{$set: {
    dailyDownloadCount: {$cond: [
      {$lt: [{$ifNull: ['$dailyDownloadDate', new Date(0)]}, dayStart]},
      1,
      {$add: [{$ifNull: ['$dailyDownloadCount', 0]}, 1]},
    ]},
    dailyDownloadDate: dayStart,
  }}], { returnDocument: 'after', updatePipeline: true });
}

export async function releaseDailyDownload(userId, dayStart) {
  return User.updateOne(
    { _id: userId, dailyDownloadDate: dayStart, dailyDownloadCount: { $gt: 0 } },
    { $inc: { dailyDownloadCount: -1 } },
  );
}

// The quota reservation is released only by the request that atomically flips
// quotaReserved. Repeated close/error callbacks therefore cannot refund twice.
export async function failDownload(downloadId, status = 'failed') {
  const download = await Download.findOneAndUpdate(
    { _id: downloadId, quotaReserved: true, status: { $in: ['authorized', 'started'] } },
    { $set: { status, inProgress: false, quotaReserved: false } },
    { new: true },
  );
  if (download?.quotaDayStart) await releaseDailyDownload(download.userId, download.quotaDayStart);
  return download;
}

export async function expireStaleDownloads(userId, now = new Date()) {
  const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const stale = await Download.find({
    userId,
    inProgress: true,
    $or: [
      { expiresAt: { $lte: now } },
      { expiresAt: { $exists: false }, downloadedAt: { $lte: cutoff } },
    ],
  }).select('_id userId quotaReserved quotaDayStart status');

  for (const item of stale) {
    if (item.quotaReserved) {
      const expired = await Download.findOneAndUpdate(
        { _id: item._id, quotaReserved: true, inProgress: true },
        { $set: { status: 'expired', inProgress: false, quotaReserved: false } },
        { new: true },
      );
      if (expired?.quotaDayStart) await releaseDailyDownload(expired.userId, expired.quotaDayStart);
    } else {
      await Download.updateOne(
        { _id: item._id, inProgress: true },
        { $set: { status: 'expired', inProgress: false } },
      );
    }
  }
}
