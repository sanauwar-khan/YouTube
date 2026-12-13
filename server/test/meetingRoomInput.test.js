import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMeetingRoomInput } from '../../yourtube/src/lib/meetingRoomInput.mjs';

const roomId = 'abcdef0123456789abcdef0123456789';

test('meeting input accepts a plain Room ID and trims whitespace', () => {
  assert.deepEqual(parseMeetingRoomInput(`  ${roomId.toUpperCase()}  `), {
    roomId,
    inviteToken: '',
  });
});

test('meeting input extracts the Room ID and invitation token from a complete URL', () => {
  const url = `https://yourtube.example/meeting?room=${roomId.toUpperCase()}&invite=secure%2Binvite`;
  assert.deepEqual(parseMeetingRoomInput(` ${url} `), {
    roomId,
    inviteToken: 'secure+invite',
  });
});

test('meeting input rejects invalid IDs, URLs without a room, and non-web schemes', () => {
  assert.equal(parseMeetingRoomInput('short-id'), null);
  assert.equal(parseMeetingRoomInput('https://yourtube.example/meeting?invite=token'), null);
  assert.equal(parseMeetingRoomInput(`javascript:alert(1)?room=${roomId}`), null);
});
