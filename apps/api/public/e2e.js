// ECDH P-256 + HKDF + AES-256-GCM من WebCrypto. ليس Signal Protocol: لا توجد سرية أمامية
const E2E = (() => {
  const s = () => globalThis.crypto.subtle, enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
  const raw = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  const rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
  // المفتاح الخاص قابل للتصدير فقط ليُغلَّف بكلمة مرور صاحب الحساب داخل صندوق المفاتيح
  async function generate() {
    const pair = await s().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    return { privateKey: pair.privateKey, pub: b64(await s().exportKey('raw', pair.publicKey)) };
  }
  async function derive(privateKey, peer, from, to) {
    const pub = await s().importKey('raw', raw(peer), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const bits = await s().deriveBits({ name: 'ECDH', public: pub }, privateKey, 256);
    const base = await s().importKey('raw', bits, 'HKDF', false, ['deriveKey']);
    return s().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode('chatly-e2e-v1|' + from + '|' + to) },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  const params = (iv, from, to, id) => ({ name: 'AES-GCM', iv, additionalData: enc.encode(JSON.stringify([from, to, id])) });
  async function seal(me, peer, id, text) {
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const c = await s().encrypt(params(iv, me.pub, peer, id), await derive(me.privateKey, peer, me.pub, peer), enc.encode(text));
    return 'e2e1:' + [me.pub, peer, b64(iv), b64(c)].join('.');
  }
  // mine: هل الرسالة من إرسالي؟ تمنع الخادم من قلب اتجاهها
  async function open(me, body, id, mine) {
    const [from, to, iv, c] = body.slice(5).split('.');
    if ((mine ? from : to) !== me.pub) throw new Error('key');
    const peer = mine ? to : from;
    const plain = await s().decrypt(params(raw(iv), from, to, id), await derive(me.privateKey, peer, from, to), raw(c));
    return { text: dec.decode(plain), peer };
  }
  async function code(a, b) {
    const h = new Uint8Array(await s().digest('SHA-256', enc.encode([a, b].sort().join('|'))));
    return Array.from({ length: 6 }, (_, i) => String((h[i * 2] << 8) | h[i * 2 + 1]).padStart(5, '0')).join(' ');
  }

  // ---- e2e2: تشفير متعدد الأجهزة (نفس مفتاح الحساب على كل أجهزة المستخدم) ----
  // يُشفَّر النص بمفتاح محتوى عشوائي AES-256-GCM، ثم يُغلَّف مفتاح المحتوى لكل جهاز مستقبِل عبر ECDH.
  async function derive2(privateKey, peerPub, fromPub, toPub, deviceId) {
    const pub = await s().importKey('raw', raw(peerPub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const bits = await s().deriveBits({ name: 'ECDH', public: pub }, privateKey, 256);
    const base = await s().importKey('raw', bits, 'HKDF', false, ['deriveKey']);
    return s().deriveKey({
      name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32),
      info: enc.encode('chatly-e2e-v2-wrap|' + fromPub + '|' + toPub + '|' + deviceId),
    }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  // me: {privateKey, pub, deviceId}; devices: [{id, key}] تشمل أجهزة الطرف الآخر وأجهزتي الأخرى
  async function seal2(me, id, text, devices) {
    const ck = globalThis.crypto.getRandomValues(new Uint8Array(32));
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const ckey = await s().importKey('raw', ck, 'AES-GCM', false, ['encrypt']);
    const ct = await s().encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('chatly-e2e-v2|' + (me.deviceId || '') + '|' + id) }, ckey, enc.encode(text));
    const k = {};
    for (const d of devices || []) {
      if (!d || !d.id || !d.key || k[d.id]) continue;
      const wiv = globalThis.crypto.getRandomValues(new Uint8Array(12));
      const wrap = await derive2(me.privateKey, d.key, me.pub, d.key, d.id);
      const w = await s().encrypt({ name: 'AES-GCM', iv: wiv, additionalData: enc.encode('chatly-wrap|' + d.id + '|' + id) }, wrap, ck);
      k[d.id] = b64(wiv) + '.' + b64(w);
    }
    return 'e2e2:' + btoa(JSON.stringify({ f: me.deviceId || '', p: me.pub, i: b64(iv), c: b64(ct), k }));
  }
  // يجرّب أولاً مدخل جهازي، ثم كل المداخل الأخرى: أي جهاز يملك نفس مفتاح الحساب يقرأ الرسالة
  // حتى لو أُرسلت قبل تسجيل هذا الجهاز (نفس المفتاح الخاص، معرّف جهاز مختلف).
  // me قد يحمل حلقة مفاتيح الحساب: ring (مفاتيح أساسية) و legacy (مفاتيح قديمة غير قابلة للتصدير).
  async function open2(me, deviceId, body, id) {
    let o;
    try { o = JSON.parse(atob(body.slice(5))); } catch { throw new Error('bad'); }
    if (!o || typeof o.p !== 'string' || !o.k || typeof o.k !== 'object') throw new Error('nodevice');
    const keys = [];
    const add = (k) => { if (k && k.privateKey && typeof k.pub === 'string' && !keys.some((x) => x.pub === k.pub)) keys.push(k); };
    add(me);
    for (const k of Array.isArray(me.ring) ? me.ring : []) add(k);
    for (const k of Array.isArray(me.legacy) ? me.legacy : []) add(k);
    const order = typeof o.k[deviceId] === 'string' ? [deviceId, ...Object.keys(o.k).filter((x) => x !== deviceId)] : Object.keys(o.k);
    let last = null;
    for (const did of order) {
      const val = o.k[did];
      if (typeof val !== 'string') continue;
      const [wiv, wct] = val.split('.');
      if (!wiv || !wct) continue;
      for (const k of keys) {
        try {
          const wrap = await derive2(k.privateKey, o.p, o.p, k.pub, did);
          const ck = await s().decrypt({ name: 'AES-GCM', iv: raw(wiv), additionalData: enc.encode('chatly-wrap|' + did + '|' + id) }, wrap, raw(wct));
          const ckey = await s().importKey('raw', ck, 'AES-GCM', false, ['decrypt']);
          const plain = await s().decrypt({ name: 'AES-GCM', iv: raw(o.i), additionalData: enc.encode('chatly-e2e-v2|' + o.f + '|' + id) }, ckey, raw(o.c));
          return { text: dec.decode(plain), peer: o.p, device: o.f };
        } catch (e) { last = e; }
      }
    }
    throw last || new Error('nodevice');
  }

  // ---- صندوق مفاتيح الحساب: يغلّف مفاتيح الجهاز بكلمة المرور (PBKDF2 + AES-GCM) ----
  const KDF_ITER = 150000, BOX_AAD = enc.encode('chatly-keybox-v1');
  async function kdf(password, salt, iterations) {
    const base = await s().importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return s().deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function wrapKey(keys, password) {
    const salt = rand(16), iv = rand(12), items = [];
    for (const k of keys || []) {
      if (!k || !k.privateKey || typeof k.pub !== 'string') continue;
      items.push({ pub: k.pub, pkcs8: b64(await s().exportKey('pkcs8', k.privateKey)) });
    }
    if (!items.length) throw new Error('empty');
    const key = await kdf(password, salt, KDF_ITER);
    const ct = await s().encrypt({ name: 'AES-GCM', iv, additionalData: BOX_AAD }, key, enc.encode(JSON.stringify({ keys: items })));
    return { v: 1, it: KDF_ITER, salt: b64(salt), iv: b64(iv), ct: b64(ct) };
  }
  async function unwrapKey(box, password) {
    if (!box || typeof box !== 'object' || typeof box.salt !== 'string' || typeof box.iv !== 'string' || typeof box.ct !== 'string') throw new Error('box');
    const it = Math.min(600000, Math.max(10000, Number(box.it) || KDF_ITER));
    const key = await kdf(password, raw(box.salt), it);
    const plain = await s().decrypt({ name: 'AES-GCM', iv: raw(box.iv), additionalData: BOX_AAD }, key, raw(box.ct));
    const data = JSON.parse(dec.decode(plain));
    const out = [];
    for (const k of Array.isArray(data && data.keys) ? data.keys : []) {
      if (!k || typeof k.pub !== 'string' || typeof k.pkcs8 !== 'string') continue;
      const privateKey = await s().importKey('pkcs8', raw(k.pkcs8), { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
      out.push({ privateKey, pub: k.pub });
    }
    if (!out.length) throw new Error('empty');
    return out;
  }
  return { generate, seal, open, code, seal2, open2, wrapKey, unwrapKey };
})();
if (typeof module !== 'undefined') module.exports = E2E;
