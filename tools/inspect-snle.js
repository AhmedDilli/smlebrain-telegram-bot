'use strict';
// Read-only look at the SNLE Brain Firestore and the Telegram channel. Posts nothing.
const admin = require('firebase-admin');
const out = [];
const note = (m) => out.push(String(m).replace(/[{}]/g, '(').replace(/\r?\n/g, ' '));
const fail = (m) => { console.log(`::error::${m}`); process.exit(1); };
const redact = (u) => String(u).replace(/([?&](token|X-Goog-Signature|key)=)[^&]+/gi, '$1…');
const raw = process.env.SNLE_FIREBASE_SERVICE_ACCOUNT || '';
if (!raw.trim()) fail('SNLE_FIREBASE_SERVICE_ACCOUNT is empty or not set in the repo secrets (name must match exactly).');
let key; try { key = JSON.parse(raw); } catch (e) { fail(`The secret is not valid JSON (${e.message.slice(0, 60)}).`); }
if (!key.project_id || !key.private_key) fail('The secret parses but has no project_id/private_key.');
admin.initializeApp({ credential: admin.credential.cert(key) });
const db = admin.firestore();
const hist = (arr) => arr.reduce((h, v) => { h[v] = (h[v] || 0) + 1; return h; }, {});
const kind = (v) => (v == null ? 'null' : Array.isArray(v) ? `array(${v.length ? typeof v[0] : 0})` : v && v.toDate ? 'timestamp' : typeof v);

(async () => {
  note(`project_id: ${key.project_id}`);
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const api = async (m, body) => (await fetch(`https://api.telegram.org/bot${token}/${m}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })).json();
  const me = await api('getMe'); const chat = await api('getChat', { chat_id: '@snlebrain' });
  const member = chat.ok ? await api('getChatMember', { chat_id: '@snlebrain', user_id: me.result.id }) : null;
  note(`telegram: chat ${chat.ok ? `${chat.result.title} (${chat.result.type})` : `ERROR ${chat.description}`}; bot ${member ? (member.ok ? `${member.result.status}, can post ${member.result.can_post_messages}` : `ERROR ${member.description}`) : 'n/a'}`);
  const cols = (await db.listCollections()).map((c) => c.id);
  note(`collections: ${cols.join(', ')}`);
  const name = cols.includes('bankQuestions') ? 'bankQuestions' : null;
  if (!name) { out.forEach((m, i) => console.log(`::notice title=SNLE ${i + 1}::${m}`)); fail('No bankQuestions collection; see the collection list above.'); }
  const snap = await db.collection(name).get();
  const fields = {};
  snap.docs.forEach((d) => Object.entries(d.data()).forEach(([k, v]) => { const f = `${k}:${kind(v)}`; fields[f] = (fields[f] || 0) + 1; }));
  note(`[${name}] ${snap.size} docs; fields ${JSON.stringify(fields)}`);
  const months = {};
  snap.docs.forEach((d) => { const m = d.get('Month'); (Array.isArray(m) ? m : [m]).forEach((x) => { months[x] = (months[x] || 0) + 1; }); });
  note(`Month values: ${JSON.stringify(months)}`);
  note(`Answer values: ${JSON.stringify(hist(snap.docs.map((d) => String(d.get('Answer')).slice(0, 3))))}`);
  const urls = (d) => (Array.isArray(d.get('ImageUrls')) ? d.get('ImageUrls') : []).filter((u) => String(u || '').trim());
  const img = snap.docs.filter((d) => urls(d).length);
  note(`image questions: ${img.length}; images per question ${JSON.stringify(hist(img.map((d) => urls(d).length)))}; all http(s): ${img.filter((d) => urls(d).every((u) => /^https?:\/\//.test(u))).length}`);
  const im = {}; img.forEach((d) => (d.get('Month') || []).forEach((m) => { im[m] = (im[m] || 0) + 1; }));
  note(`image questions per month: ${JSON.stringify(im)}`);
  const ex = img[0];
  if (ex) {
    note(`image example ${ex.id}: ${String(ex.get('Question')).slice(0, 160)} | ${JSON.stringify(urls(ex).map((u) => redact(u).slice(0, 150)))}`);
    try { const r = await fetch(urls(ex)[0]); const b = Buffer.from(await r.arrayBuffer()); note(`image GET (no login): ${r.status} ${r.headers.get('content-type')} ${b.length}B`); } catch (e) { note(`image GET failed: ${e.message}`); }
  }
  const ok = snap.docs.filter((d) => ['Question', 'A', 'B', 'C', 'D'].every((k) => String(d.get(k) || '').trim())).length;
  note(`with Question + A-D: ${ok}; with E: ${snap.docs.filter((d) => d.get('E')).length}`);
  const d0 = snap.docs[0]; note(`sample ${d0.id}: ${JSON.stringify(Object.fromEntries(Object.entries(d0.data()).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 90) : Array.isArray(v) ? v.slice(0, 2).map((x) => (typeof x === 'string' ? x.slice(0, 60) : '(obj)')) : '(obj)'])))}`);
  out.forEach((m, i) => console.log(`::notice title=SNLE ${i + 1}::${m}`));
})().catch((e) => fail(String(e.message).slice(0, 300)));
