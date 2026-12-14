// Set TEST_DATABASE_URL to a local test database, then run node --test.
// Each run uses its own disposable schema and the real HTTP and socket routes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { once } = require('node:events');
const { Client } = require('pg');

test('room access and history lifecycle', { skip: !process.env.TEST_DATABASE_URL }, async (t) => {
  const url = new URL(process.env.TEST_DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname) && url.pathname.endsWith('_test'));
  const schema = 'test_' + randomBytes(8).toString('hex');
  const db = new Client({ connectionString: url.href });
  await db.connect();
  await db.query(`CREATE SCHEMA ${schema}`);
  url.searchParams.set('options', '-c search_path=' + schema);
  process.env.DATABASE_URL = url.href;
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  process.env.BCRYPT_SALT_ROUNDS = '4';
  process.env.LOG_LEVEL = 'error';
  const pool = require('../src/config/db');
  const server = require('node:http').createServer();
  const app = require('../src/app')();
  server.on('request', app);
  const io = new (require('socket.io').Server)(server);
  app.set('io', io);
  app.set('socketBridge', require('../src/sockets/socketHandler')(io));
  const files = [];
  t.after(async () => {
    await new Promise((resolve) => io.close(resolve));
    await pool.end();
    for (const file of files) await fs.rm(file, { force: true });
    await db.query(`DROP SCHEMA ${schema} CASCADE`);
    await db.end();
  });
  assert.equal((await pool.query('SELECT current_schema() AS name')).rows[0].name, schema);
  const password = randomBytes(12).toString('hex');
  await require('../database/initialize')(pool, await require('bcryptjs').hash(password, 4));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  async function api(method, route, token, body, status = 200) {
    const form = body instanceof FormData;
    const response = await fetch(base + '/api/' + route, {
      method,
      headers: { ...(!form && { 'Content-Type': 'application/json' }), ...(token && { Authorization: 'Bearer ' + token }) },
      body: form ? body : JSON.stringify(body),
    });
    assert.equal(response.status, status, method + ' ' + route + ' returned ' + response.status);
    return (await response.json()).data;
  }
  const admin = (await api('POST', 'auth/admin/login', null, { username: 'admin', password })).token;
  const setup = (phone, roomName, status) => api('POST', 'phone-rooms/account/setup', null,
    { phone, accessCode: '246810', roomName }, status);
  const room = (token, status) => api('GET', 'phone-rooms/room', token, undefined, status);
  const submit = async (phone) => {
    await api('POST', 'phone-rooms/deletion-requests', null, { phone, message: 'Forgot code' }, 202);
    return (await api('GET', 'rooms/deletion-requests', admin)).find((entry) => entry.phone_number === phone);
  };
  const approve = (id, resetAccess, status, confirmed = true) => api('POST',
    'rooms/deletion-requests/' + id + '/approve', admin, { confirmed, resetAccess }, status);

  await t.test('unlinked code needs explicit reset, invalidates tokens and permits reuse', async () => {
    const phone = '+12025550111';
    const old = await setup(phone);
    const request = await submit(phone);
    assert.equal(request.room, null);
    assert.equal(request.can_reset_access, true);
    await approve(request.id, true, 400, false);
    await approve(request.id, false, 409);
    assert.equal(await room(old.token), null);
    await approve(request.id, true, 200);
    const next = await setup(phone, 'Fresh');
    await room(old.token, 401);
    assert.equal((await room(next.token)).name, 'Fresh');
    await approve(request.id, true, 409);
  });

  await t.test('old requests cannot clear a later room or a later account', async () => {
    const phone = '+12025550112';
    const old = await setup(phone);
    const request = await submit(phone);
    await api('POST', 'phone-rooms/room', old.token, { name: 'Protected' }, 201);
    await approve(request.id, true, 409);
    assert.equal((await room(old.token)).name, 'Protected');
    const early = await submit('+12025550113');
    assert.equal(early.can_reset_access, false);
    const later = await setup(early.phone_number);
    await approve(early.id, true, 409);
    assert.equal(await room(later.token), null);
    const renewed = await submit(early.phone_number);
    assert.notEqual(renewed.id, early.id);
    assert.equal(renewed.can_reset_access, true);
    await approve(early.id, true, 409);
    await approve(renewed.id, true, 200);
  });

  await t.test('owner, direct admin and approved deletion release only their room and code', async () => {
    const phone = '+12025550114';
    const owner = await setup(phone, 'Original');
    const initial = await room(owner.token);
    await setup(phone, 'Duplicate', 409);
    const other = await setup('+12025550115', 'Other');
    await api('DELETE', 'phone-rooms/room/' + initial.id, other.token, undefined, 404);
    await api('DELETE', 'phone-rooms/room/' + initial.id, owner.token);
    const second = await setup(phone, 'Second');
    await room(owner.token, 401);
    await api('DELETE', 'rooms/' + (await room(second.token)).id, admin);
    const third = await setup(phone, 'Third');
    await room(second.token, 401);
    const request = await submit(phone);
    assert.equal(request.can_reset_access, false);
    await approve(request.id, true, 409);
    await approve(request.id, false, 200);
    await room(third.token, 401);
    assert.equal((await room(other.token)).name, 'Other');
    await setup(phone, 'Fourth');
  });

  await t.test('old history survives closing and reopening, deletion removes only the chosen room', async () => {
    const owner = await setup('+12025550116', 'History');
    const id = (await room(owner.token)).id;
    const { token } = await api('POST', 'phone-rooms/room/' + id + '/join', owner.token, { displayName: 'Reader' });
    const socket = require('../../frontend/node_modules/socket.io-client').io(base, {
      auth: { token }, reconnection: false, transports: ['websocket'],
    });
    try {
      await once(socket, 'room:ready', { signal: AbortSignal.timeout(5000) });
      const send = (content, replyTo) => socket.timeout(3000).emitWithAck('message:send', { content, replyTo });
      const original = (await send('Original')).data;
      const reply = (await send('Still available', original.id)).data;
      assert.equal(reply.reply.content, 'Original');
      const guest = 'guest/rooms/' + id + '/';
      const adminRoom = 'rooms/' + id + '/';
      const file = new FormData();
      file.set('file', new Blob(['test'], { type: 'text/plain' }), 'sample.txt');
      const upload = await api('POST', guest + 'upload', token, file, 201);
      const diskPath = path.join(__dirname, '..', upload.file_url);
      files.push(diskPath);
      assert.equal(await fs.readFile(diskPath, 'utf8'), 'test');
      const voice = new FormData();
      voice.set('audio', new Blob(['OggSsample'], { type: 'audio/ogg' }), 'note.ogg');
      voice.set('socketId', socket.id);
      const note = await api('POST', guest + 'voice', token, voice, 201);
      await pool.query("UPDATE messages SET created_at = NOW() - INTERVAL '30 days' WHERE room_id = $1", [id]);
      const otherId = (await api('POST', 'rooms', admin, { name: 'Keep me' }, 201)).id;
      await pool.query("INSERT INTO messages (room_id, sender_name, content) VALUES ($1, 'test', 'Keep this')", [otherId]);
      await api('DELETE', adminRoom + 'messages', admin, undefined, 404);
      await api('PATCH', adminRoom + 'close', admin);
      await api('PATCH', adminRoom + 'reopen', admin);
      for (const [prefix, auth] of [[guest, token], [adminRoom, admin]]) {
        const history = await api('GET', prefix + 'messages', auth);
        assert.deepEqual(history.map((item) => item.id), [original.id, reply.id, upload.id, note.id]);
        assert.equal(history[1].reply.content, 'Original');
        const download = async (route) => (await fetch(base + '/api/' + prefix + route,
          { headers: { Authorization: 'Bearer ' + auth } })).text();
        assert.equal(await download('attachment/' + upload.id), 'test');
        assert.equal(await download('voice/' + note.id), 'OggSsample');
      }
      await api('DELETE', 'phone-rooms/room/' + id, owner.token);
      assert.equal((await pool.query('SELECT content FROM messages WHERE room_id = $1', [id])).rowCount, 0);
      assert.equal((await pool.query('SELECT * FROM temporary_credentials WHERE room_id = $1', [id])).rowCount, 0);
      assert.equal((await pool.query('SELECT * FROM voice_notes')).rowCount, 0);
      await assert.rejects(fs.access(diskPath), { code: 'ENOENT' });
      const untouched = await api('GET', 'rooms/' + otherId + '/messages', admin);
      assert.equal(untouched[0].content, 'Keep this');
    } finally {
      socket.disconnect();
    }
  });
});
