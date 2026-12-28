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

  // ---------- Approval ----------

  const songIds = [];
  for (const title of ['One', 'Two', 'Three']) {
    const { insertId: songId } = await sql('INSERT INTO song (title, artist) VALUES (?, "x")', [`${title}${tag}`]);
    const { insertId: chartId } = await sql('INSERT INTO song_x_chart (song_id, difficulty, mode) VALUES (?, 20, "Wild+")', [songId]);
    songIds.push({ songId, chartId, title, artist: 'x', mode: 'Wild+', level: 20 });
  }
  const post = (user, id, action, body = {}) => call(user, 'POST', `/tournament/${id}/${action}`, body);
  const load = async (id) => (await call(admin, 'GET', `/tournament/${id}`)).body;
  const count = async (query, params) => (await sql(query, params))[0].n;
  const at = (matchKey) => ({ phaseId: 'm', matchKey });

  /** Commands that play a best of 3 which the first player given wins 2-0, leaving a song unplayed. */
  const play = (matchKey, winner, loser) => [
    wrap({ type: 'setSongs', ...at(matchKey), songs: songIds.map((chart, i) => ({ id: `s${i}`, chart })) }),
    ...[0, 1].map((i) => wrap({ type: 'setScores', ...at(matchKey), songId: `s${i}`, scores: { [winner]: 99000 + i, [loser]: 98000 } })),
    wrap({ type: 'confirmResult', ...at(matchKey) }),
  ];

  /** Four players: one linked, two new, and one new who forfeits. */
  async function finished(by) {
    const id = await create(by, `Cup ${tag}`);
    const { insertId: playerId } = await sql('INSERT INTO player (username) VALUES (?)', [`Linked${tag}`]);
    const isNewPlayer = (entrantId) => wrap({ type: 'updateEntrant', entrantId, isNewPlayer: true });
    const batch = [
      wrap({ type: 'setDetails', details: { name: `Cup ${tag}`, date: '2027-03-04', location: 'Here' } }),
      add('a', { playerId }), ...['b', 'c', 'd'].map((n) => add(n, { name: `${n}${randomUUID().slice(0, 8)}` })),
      wrap({ type: 'setPhases', phases: [{ id: 'm', name: 'Main', format: 'singleElimination' }] }),
      wrap({ type: 'startPhase', phaseId: 'm' }),
      ...play('W1-1', 'a', 'd'),
      wrap({ type: 'walkover', ...at('W1-2'), loserId: 'c' }),
      ...play('W2-1', 'b', 'a'),
      isNewPlayer('b'), isNewPlayer('c'),
    ];
    const { body } = await send(by, id, 0, batch);
    return { id, playerId, revision: body.revision, isNewPlayer };
  }

  await t.test('results wait for an admin, who can send them back', async () => {
    const { id, revision, isNewPlayer } = await finished(owner);
    const refused = await post(owner, id, 'submit', { revision });
    assert.equal(refused.status, 422);
    assert.match(refused.body.problems.join(), /^d.* is not linked to a player\.$/);

    const next = (await send(owner, id, revision, [isNewPlayer('d')])).body.revision;
    assert.equal((await post(owner, id, 'submit', { revision })).status, 409);
    assert.equal((await post(other, id, 'submit', { revision: next })).status, 404);
    assert.equal((await post(owner, id, 'approve')).status, 403);
    assert.equal((await post(admin, id, 'approve', { revision: next })).status, 409);
    assert.equal((await post(owner, id, 'submit', { revision: next })).status, 204);

    // Locked for everyone, and no organizer route publishes.
    const locked = await send(owner, id, next, [wrap({ type: 'setCheckedIn', entrantId: 'a', checkedIn: true })]);
    assert.deepEqual([locked.status, locked.body.code], [409, 'LOCKED']);
    for (const action of ['approve', 'send-back', 'reopen']) {
      assert.equal((await post(owner, id, action, { note: 'x' })).status, 403, action);
    }
    assert.equal((await call(owner, 'GET', '/tournament/submitted/count')).status, 403);
    assert.ok((await call(admin, 'GET', '/tournament/submitted/count')).body.count >= 1);

    assert.equal((await post(owner, id, 'withdraw')).status, 204);
    assert.equal((await post(owner, id, 'submit', { revision: next })).status, 204);
    assert.equal((await post(admin, id, 'send-back', { revision: next, note: ' ' })).status, 400);
    // An admin acts on what they reviewed, not on a version submitted since.
    for (const action of ['approve', 'send-back']) {
      const stale = await post(admin, id, action, { revision: next - 1, note: 'x' });
      assert.deepEqual([stale.status, stale.body.code], [409, 'STALE_REVISION'], action);
    }
    assert.equal((await load(id)).status, 'submitted');
    assert.equal((await post(admin, id, 'send-back', { revision: next, note: 'Check b' })).status, 204);
    const back = await load(id);
    assert.deepEqual([back.status, back.reviewNote, back.eventId], ['running', 'Check b', null]);
    assert.equal(await count('SELECT COUNT(*) AS n FROM event WHERE external_source = "tournament-runner" AND external_id = ?', [String(id)]), 0);
  });

  await t.test('approval publishes once, even when two admins approve together', async () => {
    const { id, playerId, revision, isNewPlayer } = await finished(admin);
    const next = (await send(admin, id, revision, [isNewPlayer('d'), wrap({ type: 'updateEntrant', entrantId: 'd', smxAccountId: 7e6 + id })])).body.revision;
    await post(admin, id, 'submit', { revision: next });
    // The organizer here is an admin, so they approve their own.
    const approvals = await Promise.all([1, 2].map(() => post(admin, id, 'approve', { revision: next })));
    assert.deepEqual(approvals.map((a) => a.status), [200, 200]);
    const { eventId } = approvals[0].body;
    assert.deepEqual(approvals.map((a) => a.body.ratingsRebuilt), [true, true]);
    assert.equal(approvals[1].body.eventId, eventId);

    const [event] = await sql('SELECT *, DATE_FORMAT(date, "%Y-%m-%d") AS day FROM event WHERE id = ?', [eventId]);
    assert.deepEqual([event.name, event.day, event.location, event.created_by], [`Cup ${tag}`, '2027-03-04', 'Here', admin.id]);
    const { state } = await load(id);
    const idOf = (e) => state.entrants[e].playerId;
    assert.equal(idOf('a'), playerId);
    const placed = await sql('SELECT player_id, seed, placement FROM event_x_player WHERE event_id = ? ORDER BY id', [eventId]);
    assert.deepEqual(placed.map((p) => [p.player_id, p.seed, p.placement]),
      [[idOf('b'), '2', '1'], [idOf('a'), '1', '2'], [idOf('c'), '3', '3'], [idOf('d'), '4', '3']]);
    assert.equal((await sql('SELECT smx_account_id FROM player WHERE id = ?', [idOf('d')]))[0].smx_account_id, 7e6 + id);

    // The walkover is not a match, and the unplayed third song has no scores.
    const matches = await sql('SELECT id, round, winner_id FROM `match` WHERE event_id = ? ORDER BY id', [eventId]);
    assert.deepEqual(matches.map((m) => [m.round, m.winner_id]), [['Semifinals', idOf('a')], ['Final', idOf('b')]]);
    const scores = await sql('SELECT player_id, song_id, chart_id, song_order, score, win FROM match_x_player_x_song WHERE match_id = ? ORDER BY id', [matches[1].id]);
    assert.deepEqual(scores.map((s) => [s.player_id, s.song_id, s.chart_id, s.song_order, s.score, s.win]), [
      [idOf('a'), songIds[0].songId, songIds[0].chartId, 1, 98000, 0], [idOf('b'), songIds[0].songId, songIds[0].chartId, 1, 99000, 1],
      [idOf('a'), songIds[1].songId, songIds[1].chartId, 2, 98000, 0], [idOf('b'), songIds[1].songId, songIds[1].chartId, 2, 99001, 1],
    ]);
    const rated = (e) => count('SELECT COUNT(*) AS n FROM player_rating WHERE player_id = ? AND matches_counted > 0', [idOf(e)]);
    assert.deepEqual([await rated('a'), await rated('b'), await rated('c')], [1, 1, 0]);

    // Approving again repairs ratings that were never rebuilt.
    await sql('DELETE FROM player_rating');
    assert.equal((await post(admin, id, 'approve', { revision: next })).body.eventId, eventId);
    assert.deepEqual([await rated('a'), await rated('b')], [1, 1]);

    // Reopening removes the event; publishing again reuses the players it created.
    assert.equal((await call(admin, 'DELETE', `/tournament/${id}`)).status, 409);
    assert.equal((await post(admin, id, 'reopen')).status, 200);
    assert.equal(await count('SELECT COUNT(*) AS n FROM `match` WHERE event_id = ?', [eventId]), 0);
    assert.deepEqual([await rated('a'), await rated('b')], [0, 0]);
    const players = await count('SELECT COUNT(*) AS n FROM player');
    const reopened = await load(id);
    assert.equal(reopened.status, 'running');
    assert.equal((await post(admin, id, 'submit', { revision: reopened.revision })).status, 204);
    assert.equal((await post(admin, id, 'approve', { revision: reopened.revision })).status, 200);
    assert.equal(await count('SELECT COUNT(*) AS n FROM player'), players);
  });

  await t.test('a problem that appears while waiting stops the approval and writes nothing', async () => {
    const { id, playerId, revision, isNewPlayer } = await finished(owner);
    const next = (await send(owner, id, revision, [isNewPlayer('d')])).body.revision;
    await post(owner, id, 'submit', { revision: next });
    await sql('DELETE FROM player WHERE id = ?', [playerId]);
    const players = await count('SELECT COUNT(*) AS n FROM player');
    const refused = await post(admin, id, 'approve', { revision: next });
    assert.equal(refused.status, 422);
    assert.match(refused.body.problems[0], /no longer exists/);
    assert.equal(await count('SELECT COUNT(*) AS n FROM player'), players);
    assert.equal((await load(id)).status, 'submitted');
  });

  await t.test('results without a date, or with a new player whose name is taken, cannot be submitted', async () => {
    const { id, revision, isNewPlayer } = await finished(owner);
    const change = async (base, ...commands) => (await send(owner, id, base, commands)).body.revision;
    const details = { name: `Cup ${tag}`, date: '2027-03-04' };
    let next = await change(revision, isNewPlayer('d'),
      wrap({ type: 'setDetails', details: { ...details, date: null } }), wrap({ type: 'updateEntrant', entrantId: 'd', name: `linked${tag}` }));
    const refused = await post(owner, id, 'submit', { revision: next });
    assert.equal(refused.status, 422);
    assert.deepEqual(refused.body.problems, [
      'Set the tournament date in Setup.',
      `The site already has a player named Linked${tag}. Link them, or change the entrant's name if this is someone else.`,
    ]);
    next = await change(next, wrap({ type: 'setDetails', details }), wrap({ type: 'updateEntrant', entrantId: 'd', name: `Other${tag}` }));
    assert.equal((await post(owner, id, 'submit', { revision: next })).status, 204);
  });

  await t.test('the chart list is public and complete', async () => {
    const charts = (await call(null, 'GET', '/song/charts')).body;
    assert.deepEqual(charts.find((c) => c.chartId === songIds[0].chartId), { ...songIds[0], title: `One${tag}` });
  });

  await t.test('start.gg problems are explained', async () => {
    delete process.env.START_GG_API_KEY;
    assert.equal((await call(owner, 'POST', '/tournament/startgg-entrants', { url: 'x' })).status, 503);
    process.env.START_GG_API_KEY = 'x';
    assert.equal((await call(owner, 'POST', '/tournament/startgg-entrants', { url: 'not a link' })).status, 400);
  });
});
