import test from 'node:test';
import assert from 'node:assert/strict';
import routes from '../routes/meetings.js';
import { requireAuth } from '../middleware/auth.js';
import { meetingRateLimit, meetingReadRateLimit } from '../lib/rateLimit.js';
import { createMeeting, joinMeeting, meetingState } from '../controllers/meetings.js';

const routeFor = (path, method) => routes.stack.find((layer) => layer.route?.path === path && layer.route.methods[method])?.route;

test('meeting routes authenticate first and only charge writes to the meeting write limiter', () => {
  const authLayer = routes.stack.find((layer) => !layer.route);
  assert.equal(authLayer.handle, requireAuth);

  const create = routeFor('/', 'post');
  const join = routeFor('/:roomId/join', 'post');
  const state = routeFor('/:roomId', 'get');
  assert.ok(create.stack.some((layer) => layer.handle === meetingRateLimit));
  assert.ok(join.stack.some((layer) => layer.handle === meetingRateLimit));
  assert.equal(create.stack.at(-1).handle, createMeeting);
  assert.equal(join.stack.at(-1).handle, joinMeeting);
  assert.ok(state.stack.some((layer) => layer.handle === meetingReadRateLimit));
  assert.ok(!state.stack.some((layer) => layer.handle === meetingRateLimit));
  assert.equal(state.stack.at(-1).handle, meetingState);
});
