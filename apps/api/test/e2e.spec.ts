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

it('wraps the account key ring with the password and opens it only with the right one', async () => {
  const [k1, k2, a] = await Promise.all([E2E.generate(), E2E.generate(), E2E.generate()]);
  const box = await E2E.wrapKey([k1, k2], 'Str0ng-pass-1');
  expect(typeof box).toBe('object');
  expect(box.v).toBe(1);
  expect(JSON.stringify(box)).not.toContain(k1.pub);
  expect(JSON.stringify(box)).not.toContain(k2.pub);
  const keys = await E2E.unwrapKey(box, 'Str0ng-pass-1');
  expect(keys.map((k: any) => k.pub).sort()).toEqual([k1.pub, k2.pub].sort());
  // المفتاح المسترجع يفك رسائل موجّهة إلى صاحبه
  const body = await E2E.seal(a, k1.pub, 'cid-1', 'على كل الأجهزة');
  const rec = keys.find((k: any) => k.pub === k1.pub);
  expect((await E2E.open(rec, body, 'cid-1', false)).text).toBe('على كل الأجهزة');
  await expect(E2E.unwrapKey(box, 'wrong-pass-1')).rejects.toThrow();
  const tampered = { ...box, ct: box.ct.slice(0, -4) + (box.ct.at(-4) === 'A' ? 'B' : 'A') + box.ct.slice(-3) };
  await expect(E2E.unwrapKey(tampered, 'Str0ng-pass-1')).rejects.toThrow();
  await expect(E2E.wrapKey([], 'Str0ng-pass-1')).rejects.toThrow();
  await expect(E2E.unwrapKey({}, 'Str0ng-pass-1')).rejects.toThrow();
});

it('opens multi-device envelopes with ring and legacy keys, and fails with unrelated keys', async () => {
  const [a1, bLegacy, bRing, bOther, eve] = await Promise.all([
    E2E.generate(), E2E.generate(), E2E.generate(), E2E.generate(), E2E.generate(),
  ]);
  a1.deviceId = 'ali-phone-1';
  const id = 'client-ring-1';
  // مرسل يملك مفتاحاً واحداً (جهاز الطرف الآخر القديم)
  const body = await E2E.seal2(a1, id, 'مفتاح قديم على جهاز جديد', [
    { id: a1.deviceId, key: a1.pub }, { id: 'sara-old-phone', key: bLegacy.pub },
  ]);
  // جهاز جديد: مفتاحه الأساسي مختلف، لكن حلقة المفاتيح تضم المفتاح القديم
  const ringDevice = { privateKey: bOther.privateKey, pub: bOther.pub, deviceId: 'sara-web-02', ring: [{ privateKey: bLegacy.privateKey, pub: bLegacy.pub }] };
  expect((await E2E.open2(ringDevice, 'sara-web-02', body, id)).text).toBe('مفتاح قديم على جهاز جديد');
  // مفتاح قديم غير قابل للتصدير محفوظ في legacy
  const legacyDevice = { privateKey: bOther.privateKey, pub: bOther.pub, deviceId: 'sara-web-03', legacy: [{ privateKey: bLegacy.privateKey, pub: bLegacy.pub }] };
  expect((await E2E.open2(legacyDevice, 'sara-web-03', body, id)).text).toBe('مفتاح قديم على جهاز جديد');
  // مفتاح أساسي داخل الحلقة (أُرسلت الرسالة بعد إضافة الجهاز الجديد)
  const body2 = await E2E.seal2(a1, 'client-ring-2', 'مفتاح أساسي', [
    { id: a1.deviceId, key: a1.pub }, { id: 'sara-web-02', key: bOther.pub },
  ]);
  const ringDevice2 = { privateKey: bRing.privateKey, pub: bRing.pub, deviceId: 'sara-web-02', ring: [{ privateKey: bOther.privateKey, pub: bOther.pub }] };
  expect((await E2E.open2(ringDevice2, 'sara-web-02', body2, 'client-ring-2')).text).toBe('مفتاح أساسي');
  // جهاز لا يملك أي مفتاح مناسب يفشل
  const stranger = { privateKey: eve.privateKey, pub: eve.pub, deviceId: 'eve-1', ring: [{ privateKey: eve.privateKey, pub: eve.pub }], legacy: [] };
  await expect(E2E.open2(stranger, 'eve-1', body, id)).rejects.toThrow();
  const wrongRing = { privateKey: bRing.privateKey, pub: bRing.pub, deviceId: 'sara-web-02', ring: [{ privateKey: bRing.privateKey, pub: bRing.pub }] };
  await expect(E2E.open2(wrongRing, 'sara-web-02', body, id)).rejects.toThrow();
});
