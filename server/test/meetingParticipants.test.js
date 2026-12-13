import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import MeetingRoom from '../Modals/MeetingRoom.js';
import { createMeeting, joinMeeting } from '../controllers/meetings.js';
import { canUseMeetingPeerId, verifyMeetingPeerGrant } from '../lib/meetingPeerGrant.js';

process.env.JWT_SECRET ||= 'unit-test-meeting-secret-with-more-than-thirty-two-characters';

const roomId = 'abcdef0123456789abcdef0123456789';
const hostPeerId = 'feedface0123456789abcdef01234567';
const response = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});
const createRoom = (overrides = {}) => ({
  _id: 'meeting-document',
  roomId,
  hostUserId: 'host-user',
  inviteHash: crypto.createHash('sha256').update('invite').digest('hex'),
  participants: [{ userId: 'host-user', peerId: hostPeerId, joinedAt: new Date(), lastSeenAt: new Date() }],
  kickedUsers: [],
  capacity: 8,
  locked: false,
  status: 'active',
  expiresAt: new Date(Date.now() + 60_000),
  save: async () => {},
  ...overrides,
});

test('new meetings store and return a host peer ID distinct from the room ID', async (t) => {
  let saved;
  t.mock.method(MeetingRoom, 'create', async (value) => { saved = value; return value; });
  const res = response();
  await createMeeting({ auth: { sub: 'host-user' } }, res);

  assert.equal(res.statusCode, 201);
  assert.notEqual(res.body.peerId, res.body.roomId);
  assert.equal(saved.participants[0].peerId, res.body.peerId);
  assert.deepEqual(verifyMeetingPeerGrant(res.body.peerGrant).peerId, res.body.peerId);
});

test('two different authenticated users can join the same room with distinct peer IDs', async (t) => {
  const room = createRoom();
  const admissionWrites = [];
  t.mock.method(MeetingRoom, 'findOne', async () => room);
  t.mock.method(MeetingRoom, 'findOneAndUpdate', async (_query, update) => {
    admissionWrites.push(update.$push.participants);
    room.participants.push(update.$push.participants);
    return room;
  });

  for (const [userId, peerId] of [['user-a', 'peer-connection-a'], ['user-b', 'peer-connection-b']]) {
    const res = response();
    await joinMeeting({ params: { roomId }, body: { peerId }, auth: { sub: userId } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.roomId, roomId);
    assert.equal(res.body.hostPeerId, hostPeerId);
  }

  assert.equal(admissionWrites.length, 2);
  assert.equal(room.participants.length, 3);
  assert.equal(new Set(room.participants.map((participant) => participant.peerId)).size, 3);
});

test('a peer ID already assigned to another participant is rejected', async (t) => {
  const room = createRoom({ participants: [
    { userId: 'host-user', peerId: hostPeerId, joinedAt: new Date(), lastSeenAt: new Date() },
    { userId: 'user-a', peerId: 'shared-peer-id', joinedAt: new Date(), lastSeenAt: new Date() },
  ] });
  t.mock.method(MeetingRoom, 'findOne', async () => room);
  const update = t.mock.method(MeetingRoom, 'findOneAndUpdate', async () => room);

  for (const userId of ['user-a', 'user-b']) {
    const res = response();
    await joinMeeting({ params: { roomId }, body: { inviteToken: 'invite', peerId: 'shared-peer-id' }, auth: { sub: userId } }, res);
    assert.equal(res.statusCode, 409);
    assert.match(res.body.message, /connection ID is already in use/i);
  }
  assert.equal(update.mock.callCount(), 0);
});

test('an existing participant reconnects by replacing their peer ID without duplicating membership', async (t) => {
  const room = createRoom({ participants: [
    { userId: 'host-user', peerId: hostPeerId, joinedAt: new Date(), lastSeenAt: new Date() },
    { userId: 'user-a', peerId: 'peer-connection-old', joinedAt: new Date(), lastSeenAt: new Date() },
  ] });
  t.mock.method(MeetingRoom, 'findOne', async () => room);
  t.mock.method(MeetingRoom, 'findOneAndUpdate', async (_query, update) => {
    const participant = room.participants.find((entry) => entry.userId === 'user-a');
    participant.peerId = update.$set['participants.$.peerId'];
    participant.joinedAt = update.$set['participants.$.joinedAt'];
    participant.lastSeenAt = update.$set['participants.$.lastSeenAt'];
    return room;
  });

  const res = response();
  await joinMeeting({ params: { roomId }, body: { inviteToken: 'invite', peerId: 'peer-connection-new' }, auth: { sub: 'user-a' } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(room.participants.length, 2);
  assert.equal(room.participants.find((entry) => entry.userId === 'user-a').peerId, 'peer-connection-new');
});

test('locked rooms still reject nonmembers without a valid invitation', async (t) => {
  const room = createRoom({ locked: true });
  t.mock.method(MeetingRoom, 'findOne', async () => room);
  const res = response();
  await joinMeeting({ params: { roomId }, body: { peerId: 'peer-connection-new' }, auth: { sub: 'user-a' } }, res);
  assert.equal(res.statusCode, 423);
});

test('the eight-participant room cap remains enforced for joins', async (t) => {
  const participants = Array.from({ length: 8 }, (_, index) => ({
    userId: index === 0 ? 'host-user' : `user-${index}`,
    peerId: `peer-connection-${index}`,
    joinedAt: new Date(),
    lastSeenAt: new Date(),
  }));
  const room = createRoom({ participants, capacity: 8 });
  t.mock.method(MeetingRoom, 'findOne', async () => room);
  t.mock.method(MeetingRoom, 'findOneAndUpdate', async () => null);
  const res = response();
  await joinMeeting({ params: { roomId }, body: { inviteToken: 'invite', peerId: 'peer-connection-new' }, auth: { sub: 'user-new' } }, res);
  assert.equal(res.statusCode, 409);
  assert.match(res.body.message, /full/i);
});

test('room IDs are never accepted as a participant peer ID', () => {
  assert.equal(canUseMeetingPeerId({ roomId, userId: 'guest', hostUserId: 'host', peerId: roomId, participants: [] }), false);
});
