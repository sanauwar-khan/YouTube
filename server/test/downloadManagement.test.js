import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';

process.env.JWT_SECRET = 'download-management-test-secret-with-at-least-32-characters';

const { listDownloadDevices, registerDownloadDevice, requestDownload, revokeDownloadDevice } = await import('../controllers/downloads.js');
const { downloadPlans } = await import('../lib/downloadPlans.js');
const { failDownload, reserveDailyDownload } = await import('../lib/downloadLifecycle.js');
const { createMediaToken } = await import('../lib/mediaAccess.js');
const { streamMedia } = await import('../controllers/media.js');
const Download = (await import('../Modals/Download.js')).default;
const DownloadDevice = (await import('../Modals/DownloadDevice.js')).default;
const Subscription = (await import('../Modals/Subscription.js')).default;
const User = (await import('../Modals/Auth.js')).default;
const Video = (await import('../Modals/video.js')).default;
const featuresRoutes = (await import('../routes/features.js')).default;

const userId = '64b000000000000000000001';
const videoId = '64b000000000000000000002';
const deviceId = 'e62dc960-1fe5-4f99-981d-1d01defe80a3';
const response = () => ({ statusCode: 200, body: undefined, cookies: {}, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; }, cookie(name, value, options) { this.cookies[name] = { value, options }; return this; }, clearCookie(name, options) { this.cookies[name] = { cleared: true, options }; return this; } });
const subscriptionQuery = (value = null) => ({ sort: async () => value });
const istToday = () => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00+05:30`);
};

test('existing daily quotas are preserved and registered device caps are tiered', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(downloadPlans).map(([name, plan]) => [name, plan.downloads])), { Free: 1, Bronze: 5, Silver: 15, Gold: 50 });
  assert.deepEqual(Object.fromEntries(Object.entries(downloadPlans).map(([name, plan]) => [name, plan.devices])), { Free: 1, Bronze: 2, Silver: 3, Gold: 5 });
});

test('download device registration generates a server credential and stores only its hash', async (t) => {
  let created;
  t.mock.method(Subscription, 'findOne', () => subscriptionQuery());
  t.mock.method(DownloadDevice, 'exists', async () => false);
  t.mock.method(DownloadDevice, 'create', async (document) => {
    created = document;
    return { toObject: () => ({ ...document, _id: 'device-document-id' }) };
  });
  const res = response();
  await registerDownloadDevice({ auth: { sub: userId }, body: { name: '  My Laptop  ' }, get: () => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0' }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(created.userId, userId);
  assert.equal(created.name, 'My Laptop');
  assert.equal(created.type, 'desktop');
  assert.equal(created.browser, 'Chrome');
  const cookieToken = res.cookies[`yourtube_dl_device_${created.deviceId}`].value;
  assert.equal(res.cookies[`yourtube_dl_device_${created.deviceId}`].options.httpOnly, true);
  assert.equal(created.tokenHash, crypto.createHash('sha256').update(cookieToken).digest('hex'));
  assert.equal('deviceToken' in res.body, false);
});

test('device registration refuses a new device after all current-plan slots are occupied', async (t) => {
  t.mock.method(Subscription, 'findOne', () => subscriptionQuery());
  t.mock.method(DownloadDevice, 'exists', async () => true);
  t.mock.method(DownloadDevice, 'create', async () => assert.fail('no device should be created'));
  const res = response();
  await registerDownloadDevice({ auth: { sub: userId }, body: {}, get: () => '' }, res);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.deviceLimit, 1);
});

test('registered-device slot index enforces concurrent per-user device caps', () => {
  const slotIndex = DownloadDevice.schema.indexes().find(([keys]) => keys.userId === 1 && keys.slot === 1);
  assert.ok(slotIndex);
  assert.equal(slotIndex[1].unique, true);
  assert.deepEqual(slotIndex[1].partialFilterExpression, { revokedAt: null });
});

test('device list route is reachable before the parameterized history route', () => {
  const paths = featuresRoutes.stack.map((layer) => layer.route?.path).filter(Boolean);
  assert.ok(paths.indexOf('/downloads/devices') < paths.indexOf('/downloads/:userId'));
});

test('device revocation is owner-scoped and immediately changes active registration state', async (t) => {
  let filter;
  t.mock.method(DownloadDevice, 'findOneAndUpdate', (query) => {
    filter = query;
    return { select: async () => ({ deviceId }) };
  });
  const res = response();
  await revokeDownloadDevice({ auth: { sub: userId }, params: { deviceId } }, res);
  assert.deepEqual(filter, { userId, deviceId, revokedAt: null });
  assert.equal(res.body.success, true);
});

test('download authorization rejects missing registered-device credentials before reading video data', async (t) => {
  t.mock.method(Subscription, 'findOne', () => subscriptionQuery());
  t.mock.method(DownloadDevice, 'findOne', () => ({ select: async () => null }));
  t.mock.method(Download, 'find', () => ({ select: async () => [] }));
  t.mock.method(Video, 'findById', () => assert.fail('video should not be read without device authorization'));
  const res = response();
  await requestDownload({ auth: { sub: userId }, body: { videoId }, get: (header) => header === 'user-agent' ? 'test agent' : undefined }, res);
  assert.equal(res.statusCode, 403);
  assert.match(res.body.message, /not registered|Register this browser/i);
});

test('valid registered-device authorization reserves quota once and returns a device-bound media token', async (t) => {
  const token = 'registered-device-secret-value-123456789012';
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  t.mock.method(Subscription, 'findOne', () => subscriptionQuery());
  t.mock.method(DownloadDevice, 'findOne', () => ({ select: async () => ({ _id: 'device-row', slot: 0, tokenHash }) }));
  t.mock.method(DownloadDevice, 'updateOne', async () => ({ modifiedCount: 1 }));
  t.mock.method(Download, 'find', () => ({ select: async () => [] }));
  t.mock.method(Download, 'findOne', () => ({ sort: async () => null }));
  t.mock.method(Video, 'findById', () => ({ select: async () => ({ _id: videoId, filesize: '1024', isPremium: false }) }));
  t.mock.method(User, 'findOneAndUpdate', async () => ({ dailyDownloadCount: 1 }));
  t.mock.method(User, 'findById', () => ({ select: async () => ({ dailyDownloadCount: 1, dailyDownloadDate: istToday() }) }));
  const downloadId = '64b000000000000000000008';
  t.mock.method(Download, 'create', async (document) => ({ _id: downloadId, ...document }));
  const res = response();
  await requestDownload({
    auth: { sub: userId }, body: { videoId }, headers: { cookie: `yourtube_dl_device_${deviceId}=${token}` },
    get: (header) => ({ 'x-download-device-id': deviceId, 'user-agent': 'Chrome/130 Windows NT' })[header.toLowerCase()],
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.allowed, true);
  assert.equal(res.body.download.quotaReserved, true);
  const url = new URL(res.body.mediaUrl, 'http://localhost');
  const { verifyMediaToken } = await import('../lib/mediaAccess.js');
  const claims = verifyMediaToken(url.searchParams.get('token'), videoId);
  assert.equal(claims.userId, userId);
  assert.equal(claims.deviceId, deviceId);
  assert.equal(res.body.remaining, 0);
});

test('retry reuses the interrupted history row and creates one fresh quota reservation', async (t) => {
  const token = 'registered-device-secret-value-123456789012';
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const interrupted = { _id: '64b000000000000000000009', userId, videoId, status: 'interrupted', inProgress: false, quotaReserved: false, quotaDayStart: istToday(), downloadedAt: new Date(), deviceId };
  let reads = 0;
  let creates = 0;
  let reservations = 0;
  t.mock.method(Subscription, 'findOne', () => subscriptionQuery());
  t.mock.method(DownloadDevice, 'findOne', () => ({ select: async () => ({ _id: 'device-row', slot: 0, tokenHash }) }));
  t.mock.method(DownloadDevice, 'updateOne', async () => ({ modifiedCount: 1 }));
  t.mock.method(Download, 'find', () => ({ select: async () => [] }));
  t.mock.method(Download, 'findOne', () => ({ sort: async () => (++reads === 3 ? interrupted : null) }));
  t.mock.method(Download, 'findOneAndUpdate', async () => ({ ...interrupted, status: 'authorized', inProgress: true, quotaReserved: true }));
  t.mock.method(Video, 'findById', () => ({ select: async () => ({ _id: videoId, filesize: '1024', isPremium: false }) }));
  t.mock.method(User, 'findOneAndUpdate', async () => { reservations += 1; return { dailyDownloadCount: 1 }; });
  t.mock.method(User, 'findById', () => ({ select: async () => ({ dailyDownloadCount: 1, dailyDownloadDate: istToday() }) }));
  t.mock.method(Download, 'create', async () => { creates += 1; });
  const res = response();
  await requestDownload({ auth: { sub: userId }, body: { videoId }, headers: { cookie: `yourtube_dl_device_${deviceId}=${token}` }, get: (header) => ({ 'x-download-device-id': deviceId, 'user-agent': 'Chrome/130 Windows NT' })[header.toLowerCase()] }, res);
  assert.equal(res.body.download._id, interrupted._id);
  assert.equal(res.body.download.status, 'authorized');
  assert.equal(reservations, 1);
  assert.equal(creates, 0);
});

test('premium download requests do not accept an expired or missing subscription', async (t) => {
  const token = 'registered-device-secret-value-123456789012';
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  let subscriptionFilter;
  t.mock.method(Subscription, 'findOne', (filter) => {
    subscriptionFilter = filter;
    return subscriptionQuery(null);
  });
  t.mock.method(DownloadDevice, 'findOne', () => ({ select: async () => ({ _id: 'device-row', slot: 0, tokenHash }) }));
  t.mock.method(DownloadDevice, 'updateOne', async () => ({ modifiedCount: 1 }));
  t.mock.method(Download, 'find', () => ({ select: async () => [] }));
  t.mock.method(Video, 'findById', () => ({ select: async () => ({ _id: videoId, isPremium: true }) }));
  t.mock.method(User, 'findOneAndUpdate', async () => assert.fail('premium gate should run before quota reservation'));
  const res = response();
  await requestDownload({
    auth: { sub: userId }, body: { videoId }, headers: { cookie: `yourtube_dl_device_${deviceId}=${token}` },
    get: (header) => ({ 'x-download-device-id': deviceId, 'user-agent': 'Chrome/130 Windows NT' })[header.toLowerCase()],
  }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(subscriptionFilter.expiresAt.$gt instanceof Date, true);
  assert.match(res.body.message, /premium/i);
});

test('invalid video IDs are rejected before subscription or device lookups', async (t) => {
  t.mock.method(Subscription, 'findOne', () => assert.fail('subscription should not be read'));
  const res = response();
  await requestDownload({ auth: { sub: userId }, body: { videoId: 'bad-id' }, get: () => undefined }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, 'Invalid video');
});

test('daily quota reservation is an atomic conditional increment', async (t) => {
  let filter;
  let pipeline;
  let options;
  t.mock.method(User, 'findOneAndUpdate', async (...args) => {
    [filter, pipeline, options] = args;
    return { dailyDownloadCount: 1 };
  });
  const dayStart = new Date('2026-12-12T00:00:00+05:30');
  assert.ok(await reserveDailyDownload(userId, 1, dayStart));
  assert.equal(filter._id, userId);
  assert.ok(filter.$or.some((condition) => condition.dailyDownloadCount?.$lt === 1));
  assert.equal(options.updatePipeline, true);
  assert.equal(pipeline[0].$set.dailyDownloadDate, dayStart);
});

test('concurrent atomic quota attempts cannot grant more slots than the plan limit', async (t) => {
  let count = 0;
  t.mock.method(User, 'findOneAndUpdate', async () => {
    if (count >= 5) return null;
    count += 1;
    return { dailyDownloadCount: count };
  });
  const results = await Promise.all(Array.from({ length: 20 }, () => reserveDailyDownload(userId, 5, new Date('2026-12-12T00:00:00+05:30'))));
  assert.equal(results.filter(Boolean).length, 5);
  assert.equal(count, 5);
});

test('failed or interrupted downloads refund a reservation exactly once', async (t) => {
  let changed = false;
  let refunds = 0;
  t.mock.method(Download, 'findOneAndUpdate', async () => {
    if (changed) return null;
    changed = true;
    return { userId, quotaDayStart: new Date('2026-12-12T00:00:00+05:30'), status: 'interrupted', quotaReserved: false };
  });
  t.mock.method(User, 'updateOne', async () => { refunds += 1; return { modifiedCount: 1 }; });
  await failDownload('download-id', 'interrupted');
  await failDownload('download-id', 'interrupted');
  assert.equal(refunds, 1);
});

test('direct media access without a valid capability is rejected', async () => {
  const res = response();
  await streamMedia({ query: { token: 'invalid' }, params: { videoId }, headers: {} }, res);
  assert.equal(res.statusCode, 401);
  assert.match(res.body.message, /authorization/i);
});

test('a complete media stream is marked completed only after the full file is delivered', async (t) => {
  const uploadsDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'uploads');
  await mkdir(uploadsDirectory, { recursive: true });
  const filename = `download-test-${crypto.randomUUID()}.mp4`;
  const filePath = path.join(uploadsDirectory, filename);
  await writeFile(filePath, Buffer.from('complete video bytes'));
  t.after(() => rm(filePath, { force: true }));
  const downloadId = '64b000000000000000000008';
  const download = { _id: downloadId, userId, videoId, deviceId, status: 'authorized', inProgress: true, expiresAt: new Date(Date.now() + 60_000) };
  const deviceToken = 'actual-device-secret-value-123456789012';
  const tokenHash = crypto.createHash('sha256').update(deviceToken).digest('hex');
  let finalUpdate;
  t.mock.method(Subscription, 'findOne', () => subscriptionQuery({ plan: 'Bronze', status: 'active', expiresAt: new Date(Date.now() + 60_000) }));
  t.mock.method(Video, 'findById', () => ({ select: async () => ({ _id: videoId, isPremium: false, filepath: filename, filename, filetype: 'video/mp4' }) }));
  t.mock.method(Download, 'findOne', async () => download);
  t.mock.method(DownloadDevice, 'findOne', () => ({ select: async () => ({ slot: 1, tokenHash }) }));
  t.mock.method(Download, 'findOneAndUpdate', async () => download);
  t.mock.method(Download, 'updateOne', async (...args) => { finalUpdate = args; return { modifiedCount: 1 }; });
  const mediaToken = createMediaToken({ videoId, userId, scope: 'download', downloadId, deviceId });
  const res = new PassThrough();
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.status = function status(code) { this.statusCode = code; return this; };
  res.set = function set() { return this; };
  await streamMedia({ query: { token: mediaToken }, params: { videoId }, headers: { cookie: `yourtube_dl_device_${deviceId}=${deviceToken}` }, get: (name) => name.toLowerCase() === 'x-download-device-id' ? deviceId : undefined }, res);
  assert.equal(Buffer.concat(chunks).toString(), 'complete video bytes');
  assert.deepEqual(finalUpdate[1].$set, { status: 'completed', inProgress: false, quotaReserved: false, downloadedAt: finalUpdate[1].$set.downloadedAt });
  const copiedLinkResponse = response();
  await streamMedia({ query: { token: mediaToken }, params: { videoId }, headers: {}, get: () => undefined }, copiedLinkResponse);
  assert.equal(copiedLinkResponse.statusCode, 403);
  assert.match(copiedLinkResponse.body.message, /device/i);
});

