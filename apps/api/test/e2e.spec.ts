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
