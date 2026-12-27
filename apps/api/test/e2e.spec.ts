const E2E = require('../public/e2e.js');

it('encrypts for the two parties only and detects tampering', async () => {
  const [a, b, eve] = await Promise.all([E2E.generate(), E2E.generate(), E2E.generate()]);
  const body = await E2E.seal(a, b.pub, 'id1', 'سر');
  expect(body).not.toContain('سر');
  expect((await E2E.open(b, body, 'id1', false)).text).toBe('سر');
  expect((await E2E.open(a, body, 'id1', true)).text).toBe('سر');
  await expect(E2E.open(eve, body, 'id1', false)).rejects.toThrow();
  await expect(E2E.open(b, body, 'id2', false)).rejects.toThrow();
  await expect(E2E.open(b, body, 'id1', true)).rejects.toThrow();
  const bad = body.slice(0, -6) + (body.at(-6) === 'A' ? 'B' : 'A') + body.slice(-5);
  await expect(E2E.open(b, bad, 'id1', false)).rejects.toThrow();
  expect(await E2E.code(a.pub, b.pub)).toBe(await E2E.code(b.pub, a.pub));
});

it('multi-device envelope opens on every addressed device only', async () => {
  const [a1, a2, b1, b2, eve] = await Promise.all([
    E2E.generate(), E2E.generate(), E2E.generate(), E2E.generate(), E2E.generate(),
  ]);
  a1.deviceId = 'ali-phone-01';
  a2.deviceId = 'ali-laptop-02';
  const id = 'client-1';
  const devices = [
    { id: a1.deviceId, key: a1.pub }, { id: a2.deviceId, key: a2.pub },
    { id: 'sara-phone-1', key: b1.pub }, { id: 'sara-web-001', key: b2.pub },
  ];
  const body = await E2E.seal2(a1, id, 'رسالة لعدة أجهزة', devices);
  expect(body.startsWith('e2e2:')).toBe(true);
  expect(body).not.toContain('رسالة');
  for (const [dev, did] of [[b1, 'sara-phone-1'], [b2, 'sara-web-001'], [a2, a2.deviceId]] as const) {
    expect((await E2E.open2(dev, did, body, id)).text).toBe('رسالة لعدة أجهزة');
  }
  await expect(E2E.open2(eve, 'eve-device-1', body, id)).rejects.toThrow();
  await expect(E2E.open2(b1, 'sara-phone-1', body, 'client-2')).rejects.toThrow(); // clientId مربوط بالمغلّف
  // رسالة قديمة بصيغة e2e1 ما زالت تُقرأ
  const legacy = await E2E.seal(a1, b1.pub, id, 'قديم');
  expect(legacy.startsWith('e2e1:')).toBe(true);
  expect((await E2E.open(b1, legacy, id, false)).text).toBe('قديم');
});
