export function isInCurrentDownloadDay(download, dayStart) {
  const downloadedAt = new Date(download.downloadedAt).getTime();
  return Number.isFinite(downloadedAt) && downloadedAt >= dayStart.getTime();
}
