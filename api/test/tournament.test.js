/**
 * Runs the tournament API against a real database. Needs the CLEARDB_* variables to point at a
 * database whose name ends in "_test", with every migration applied; otherwise it is skipped.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');

process.env.SMX_TDB_JWT_KEY ||= 'test-key';
// Loading the app reads .env, which can change the database, so check the name afterwards.
const app = require('../app');
const dbconn = require('../database/connector');

const skip = /_test$/.test(process.env.CLEARDB_DB || '') ? false : 'CLEARDB_DB is not a "_test" database';

test('tournament API', { skip }, async (t) => {
  const log = console.log;
  console.log = () => {};
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const sql = (query, params) => dbconn.executeMysqlQuery(query, params);
  t.after(() => {
    server.close();
    console.log = log;
  });

  const tag = randomUUID().slice(0, 8);
  async function makeUser(role) {
    const email = `${role || 'none'}-${tag}-${randomUUID().slice(0, 4)}@example.com`;
    const { insertId } = await sql('INSERT INTO user (username, hashed_pw, role) VALUES (?, "x", ?)', [email, role]);
    return { id: insertId, token: jwt.sign({ userId: insertId, email, isAdmin: role === 'admin' }, process.env.SMX_TDB_JWT_KEY) };
  }
  async function call(user, method, path, body) {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(user && { Authorization: `Bearer ${user.token}` }) },
      body: body && JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  const admin = await makeUser('admin');
  const owner = await makeUser('organizer');
  const other = await makeUser('organizer');
  const nobody = await makeUser(null);
  const deviceId = randomUUID();
  const wrap = (command) => ({ id: randomUUID(), command });
  const add = (entrantId, extra) => wrap({ type: 'addEntrant', entrantId, name: entrantId, ...extra });
  const send = (user, id, baseRevision, commands) =>
    call(user, 'POST', `/tournament/${id}/commands`, { baseRevision, deviceId, commands });
  const create = async (user, name = 'Cup') => (await call(user, 'POST', '/tournament', { name })).body.id;

  await t.test('only organizers and admins get in, and only owners and admins see a tournament', async () => {
    assert.equal((await call(null, 'GET', '/tournament')).status, 401);
    assert.equal((await call(nobody, 'GET', '/tournament')).status, 403);
    // Browsers ask permission first, without the login.
    assert.equal((await fetch(`${base}/tournament`, { method: 'OPTIONS' })).status, 200);
    const id = await create(owner);
    for (const [method, path, body] of [
      ['GET', ''], ['DELETE', ''], ['POST', '/commands', { baseRevision: 0, deviceId, commands: [add('a')] }],
    ]) {
      assert.equal((await call(other, method, `/tournament/${id}${path}`, body)).status, 404, method + path);
    }
    assert.equal((await call(admin, 'GET', `/tournament/${id}`)).status, 200);
    const ids = async (user) => (await call(user, 'GET', '/tournament')).body.map((x) => x.id);
    assert.ok((await ids(owner)).includes(id));
    assert.ok(!(await ids(other)).includes(id));
    assert.ok((await ids(admin)).includes(id));
    assert.equal((await call(owner, 'DELETE', `/tournament/${id}`)).status, 204);
    assert.equal((await call(owner, 'GET', `/tournament/${id}`)).status, 404);
  });

  await t.test('granting and removing the organizer role takes effect at once', async () => {
    const user = await makeUser(null);
    const set = (as, isOrganizer) => call(as, 'PUT', `/user/${user.id}/organizer`, { isOrganizer });
    assert.equal((await set(owner, true)).status, 401);
    assert.equal((await set(admin, true)).status, 200);
    assert.deepEqual((await call(user, 'GET', '/user/me')).body, { isAdmin: false, isOrganizer: true });
    assert.equal((await call(user, 'GET', '/tournament')).status, 200);
    await set(admin, false);
    assert.equal((await call(user, 'GET', '/tournament')).status, 403);
    assert.equal((await call(admin, 'PUT', `/user/${admin.id}/organizer`, { isOrganizer: false })).status, 409);
    assert.equal((await call(owner, 'GET', '/user')).status, 401);
    const listed = (await call(admin, 'GET', '/user')).body.find((u) => u.id === user.id);
    assert.deepEqual(Object.keys(listed).sort(), ['email', 'id', 'isAdmin', 'isOrganizer']);
  });

  await t.test('commands are saved in order, and sending them again changes nothing', async () => {
    const id = await create(owner);
    const first = [add('a'), add('b')];
    assert.deepEqual((await send(owner, id, 0, first)).body, { revision: 2 });
    assert.deepEqual((await send(owner, id, 0, first)).body, { revision: 2 });
    // A device that never heard back sends the old changes together with a new one.
    assert.deepEqual((await send(owner, id, 0, [...first, add('c')])).body, { revision: 3 });
    const saved = (await call(owner, 'GET', `/tournament/${id}`)).body;
    assert.deepEqual(saved.state.seeds, ['a', 'b', 'c']);
    assert.equal(saved.revision, 3);
  });

  await t.test('a device that missed changes is refused and told what they were', async () => {
    const id = await create(owner);
    const mine = add('a');
    await send(owner, id, 0, [mine]);
    const refused = await send(admin, id, 0, [add('b')]);
    assert.equal(refused.status, 409);
    assert.equal(refused.body.revision, 1);
    assert.deepEqual(refused.body.missed, [{ revision: 1, deviceId, ...mine }]);
    assert.equal((await send(owner, id, 9, [add('b')])).status, 409);
    assert.equal((await send(admin, id, 1, [add('b')])).status, 200);
  });

  await t.test('two devices saving at the same time cannot both win', async () => {
    const id = await create(owner);
    const results = await Promise.all(['a', 'b', 'c', 'd'].map((name) => send(owner, id, 0, [add(name)])));
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409, 409]);
  });

  await t.test('a batch with one bad command saves nothing', async () => {
    const id = await create(owner);
    const bad = add('a');
    const refused = await send(owner, id, 0, [add('a'), bad]);
    assert.equal(refused.status, 422);
    assert.equal(refused.body.code, 'DUPLICATE_ENTRANT');
    assert.equal(refused.body.commandId, bad.id);
    const saved = (await call(owner, 'GET', `/tournament/${id}`)).body;
    assert.equal(saved.revision, 0);
    assert.deepEqual(saved.state.seeds, []);
    for (const body of [{}, { baseRevision: 0, deviceId, commands: [] }, { baseRevision: 0, deviceId, commands: [{ id: 'x' }] }, { baseRevision: 0, deviceId, commands: [null] }]) {
      assert.equal((await call(owner, 'POST', `/tournament/${id}/commands`, body)).status, 400);
    }
  });

  await t.test('the list follows the name, date and status in the state', async () => {
    const id = await create(owner);
    const batch = [
      wrap({ type: 'setDetails', details: { name: 'Renamed ★', date: '2027-03-04' } }),
      ...Array.from({ length: 400 }, (_, i) => add(`p${i}`, { playerId: 1000 + i, smxAccountId: 5000 + i, startGgId: 90000 + i })),
      wrap({ type: 'setPhases', phases: [{ id: 'm', name: 'Main', format: 'doubleElimination' }] }),
      wrap({ type: 'startPhase', phaseId: 'm' }),
    ];
    assert.equal((await send(owner, id, 0, batch)).status, 200);
    const row = (await call(owner, 'GET', '/tournament')).body.find((x) => x.id === id);
    assert.deepEqual([row.name, row.date, row.status], ['Renamed ★', '2027-03-04', 'running']);
    assert.equal((await call(owner, 'POST', '/tournament', { name: '' })).status, 422);
  });

  await t.test('names match existing players without guessing between them', async () => {
    const makePlayer = async (username) => (await sql('INSERT INTO player (username) VALUES (?)', [username])).insertId;
    const one = await makePlayer(`Solo${tag}`);
    const twins = [await makePlayer(`Twin${tag}`), await makePlayer(`TWIN${tag}`)];
    const { body } = await call(owner, 'POST', '/tournament/match-names', { names: [`Clan | solo${tag}`, `twin${tag}`, `new${tag}`] });
    assert.deepEqual(body.map((m) => m.players.map((p) => p.id)), [[one], twins, []]);

    const link = (user, playerId, smxAccountId) => call(user, 'PUT', `/tournament/players/${playerId}/smx-account`, { smxAccountId });
    const account = 1e6 + one;
    assert.equal((await link(owner, one, account)).status, 204);
    assert.equal((await link(owner, one, account)).status, 204);
    assert.equal((await link(owner, twins[0], account)).status, 409);
    assert.equal((await link(owner, one, account + 1)).status, 409);
    assert.equal((await link(admin, one, account + 1)).status, 204);
    assert.equal((await link(owner, one, 'x')).status, 400);
    assert.equal((await link(nobody, twins[0], 5)).status, 403);
    assert.equal((await call(owner, 'GET', `/player/${one}`)).body.smx_account_id, account + 1);

    // Merging keeps the account when only the removed player had one.
    const merged = await call(admin, 'POST', '/player/merge', { keepId: twins[0], absorbId: one });
    assert.equal(merged.status, 200);
    assert.equal((await call(owner, 'GET', `/player/${twins[0]}`)).body.smx_account_id, account + 1);
  });

  await t.test('start.gg problems are explained', async () => {
    delete process.env.START_GG_API_KEY;
    assert.equal((await call(owner, 'POST', '/tournament/startgg-entrants', { url: 'x' })).status, 503);
    process.env.START_GG_API_KEY = 'x';
    assert.equal((await call(owner, 'POST', '/tournament/startgg-entrants', { url: 'not a link' })).status, 400);
  });
});
