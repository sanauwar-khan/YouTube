import test from 'node:test';
import assert from 'node:assert/strict';
import authRoutes from '../routes/auth.js';
import { loginIpRateLimit, loginRateLimit, otpIpRateLimit, otpRateLimit } from '../lib/rateLimit.js';
import { login, verifyFirebaseLoginIdentity } from '../controllers/auth.js';

const response = () => ({
  headers: {}, statusCode: 200, body: null,
  setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test('repeated sign-ins are allowed per verified Firebase user up to the account cap', () => {
  const ip = '203.0.113.240';
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const req = { ip, firebaseUser: { uid: 'legitimate-login-user' } };
    const res = response();
    let passedIp = false;
    loginIpRateLimit(req, res, () => { passedIp = true; });
    assert.equal(passedIp, true);
    let passedAccount = false;
    loginRateLimit(req, res, () => { passedAccount = true; });
    assert.equal(passedAccount, true);
  }
});

test('different users sharing one IP have independent login limits', () => {
  const ip = '203.0.113.241';
  for (const uid of ['shared-ip-user-a', 'shared-ip-user-b']) {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const req = { ip, firebaseUser: { uid } };
      const res = response();
      let passedIp = false;
      loginIpRateLimit(req, res, () => { passedIp = true; });
      let passedAccount = false;
      loginRateLimit(req, res, () => { passedAccount = true; });
      assert.equal(passedIp, true);
      assert.equal(passedAccount, true);
    }
  }
});

test('repeated abusive sign-in attempts for one account receive an explicit retry response', () => {
  const req = { ip: '203.0.113.242', firebaseUser: { uid: 'abusive-login-user' } };
  for (let attempt = 0; attempt < 10; attempt += 1) loginRateLimit(req, response(), () => {});
  const res = response();
  let passed = false;
  loginRateLimit(req, res, () => { passed = true; });
  assert.equal(passed, false);
  assert.equal(res.statusCode, 429);
  assert.match(res.body.message, /this account/i);
  assert.equal(res.body.retryAfter, 900);
});

test('OTP attempts are capped per challenge while separate users on one IP are independent', () => {
  const ip = '203.0.113.243';
  for (const auditId of ['64b000000000000000000001', '64b000000000000000000002']) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const req = { ip, body: { auditId } };
      let passedIp = false;
      otpIpRateLimit(req, response(), () => { passedIp = true; });
      let passedChallenge = false;
      otpRateLimit(req, response(), () => { passedChallenge = true; });
      assert.equal(passedIp, true);
      assert.equal(passedChallenge, true);
    }
  }
  const limited = response();
  let passed = false;
  otpRateLimit({ ip, body: { auditId: '64b000000000000000000001' } }, limited, () => { passed = true; });
  assert.equal(passed, false);
  assert.match(limited.body.message, /this code/i);
});

test('coarse network auth limiter still blocks abusive token and OTP request floods', () => {
  const loginIp = '203.0.113.244';
  for (let attempt = 0; attempt < 300; attempt += 1) {
    let passed = false;
    loginIpRateLimit({ ip: loginIp }, response(), () => { passed = true; });
    assert.equal(passed, true);
  }
  const rejectedLogin = response();
  loginIpRateLimit({ ip: loginIp }, rejectedLogin, () => {});
  assert.equal(rejectedLogin.statusCode, 429);
  assert.match(rejectedLogin.body.message, /network/i);

  const otpIp = '203.0.113.245';
  for (let attempt = 0; attempt < 300; attempt += 1) otpIpRateLimit({ ip: otpIp }, response(), () => {});
  const rejectedOtp = response();
  otpIpRateLimit({ ip: otpIp }, rejectedOtp, () => {});
  assert.equal(rejectedOtp.statusCode, 429);
  assert.match(rejectedOtp.body.message, /network/i);
});

test('login verifies the Firebase identity before applying its account-specific limit', () => {
  const loginRoute = authRoutes.stack.find((layer) => layer.route?.path === '/login' && layer.route.methods.post)?.route;
  assert.ok(loginRoute);
  assert.deepEqual(loginRoute.stack.map((layer) => layer.handle), [loginIpRateLimit, verifyFirebaseLoginIdentity, loginRateLimit, login]);
});

test('authentication routes use their dedicated limits instead of the shared general API bucket', async () => {
  const { generalApiRateLimit } = await import('../lib/rateLimit.js');
  for (const path of ['/user/login', '/user/verify-otp']) {
    const res = response();
    let passed = false;
    generalApiRateLimit({ method: 'POST', path, ip: '203.0.113.246' }, res, () => { passed = true; });
    assert.equal(passed, true);
    assert.equal(res.headers['ratelimit-limit'], undefined);
  }
  const authResponse = response();
  let passedAuthNetworkLimit = false;
  loginIpRateLimit({ ip: '203.0.113.246' }, authResponse, () => { passedAuthNetworkLimit = true; });
  assert.equal(passedAuthNetworkLimit, true);
  assert.equal(authResponse.headers['ratelimit-limit'], '300');
});
