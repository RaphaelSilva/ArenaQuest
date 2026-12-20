import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildSnapshot,
  findDriveLinks,
  matchLink,
  normalizeStem,
  parseArgs,
  planRollback,
  rewriteContent,
  run,
  validateSnapshot,
} from './migrate-drive-links.mjs';

const DRIVE = 'https://drive.google.com/file/d/abc/view';
const media = (id, originalName, extra = {}) => ({ id, originalName, title: null, status: 'ready', ...extra });

const silent = { info() {}, ok() {}, warn() {}, fail() {}, hint() {}, heading() {}, die() {} };

/** Stub client over an in-memory topic store; records every call. */
function stubClient(topics, mediaByTopic) {
  const calls = [];
  const store = new Map(topics.map((t) => [t.id, { ...t }]));
  return {
    calls,
    store,
    async request(method, path, { body } = {}) {
      calls.push({ method, path, body });
      let m;
      if (method === 'GET' && path === '/v1/admin/topics') return { data: [...store.values()] };
      if (method === 'GET' && (m = /^\/v1\/admin\/topics\/([^/]+)\/media$/.exec(path))) return { data: mediaByTopic[m[1]] ?? [] };
      if (method === 'GET' && (m = /^\/v1\/admin\/topics\/([^/]+)$/.exec(path))) {
        const t = store.get(m[1]);
        if (!t) throw Object.assign(new Error('nf'), { status: 404 });
        return t;
      }
      if (method === 'PATCH' && (m = /^\/v1\/admin\/topics\/([^/]+)$/.exec(path))) {
        store.get(m[1]).content = body.content;
        return store.get(m[1]);
      }
      throw new Error(`unexpected ${method} ${path}`);
    },
  };
}

function harness({ content, mediaList }) {
  const topics = [{ id: 't1', title: 'Ippo', content, status: 'published' }];
  const client = stubClient(topics, { t1: mediaList });
  const files = new Map();
  const events = [];
  const deps = {
    client,
    logger: silent,
    now: () => Date.UTC(2026, 11, 20, 12, 0, 0),
    writeFile: (p, data) => {
      files.set(p, data);
      events.push(`write:${p}`);
    },
    readFile: (p) => files.get(p),
    confirm: async () => {},
  };
  const origRequest = client.request.bind(client);
  client.request = async (...a) => {
    if (a[0] === 'PATCH') events.push('patch');
    return origRequest(...a);
  };
  return { client, files, events, deps };
}

test('findDriveLinks detects drive links, skips images, media markers and other hosts', () => {
  const md = `a [x.mp4](${DRIVE}) ![img](${DRIVE}) [ok](media:123) [web](https://example.com/a) [d](https://docs.google.com/document/d/1/edit)`;
  const links = findDriveLinks(md);
  assert.deepEqual(links.map((l) => l.label), ['x.mp4', 'd']);
  assert.equal(md.slice(links[0].start, links[0].end), `[x.mp4](${DRIVE})`);
});

test('normalizeStem folds hyphens, spaces, diacritics, case and extension', () => {
  assert.equal(normalizeStem('VID-20230511-WA0028.mp4'), normalizeStem('VID 20230511 WA0028'));
  assert.equal(normalizeStem('Chūdan_Kata.PDF'), 'chudan kata');
  assert.equal(normalizeStem('  Jō   Ryu  '), 'jo ryu');
});

test('normalizeStem folds compatibility characters (ordinal indicators)', () => {
  assert.equal(normalizeStem('Programa 9º Kyu.docx'), normalizeStem('Programa 9o Kyu.pdf'));
  assert.equal(matchLink('Programa 9º Kyu.docx', [media('P', 'Programa 9o Kyu.pdf')]).state, 'matched');
});

test('matchLink: exact, title, docx to pdf, same topic list only, ready only', () => {
  assert.equal(matchLink('VID-20230511-WA0028.mp4', [media('1', 'VID 20230511 WA0028.mp4')]).state, 'matched');
  assert.equal(matchLink('Aula', [media('1', 'x.mp4', { title: 'aula' })]).state, 'matched');
  assert.equal(matchLink('Ficha.docx', [media('2', 'Ficha.pdf')]).media.id, '2');
  assert.equal(matchLink('Ficha.mp4', [media('2', 'Ficha.pdf')]).state, 'unmatched');
  assert.equal(matchLink('a.mp4', [media('3', 'a.mp4', { status: 'pending' })]).state, 'unmatched');
  const amb = matchLink('a.mp4', [media('1', 'a.mp4'), media('2', 'A.mp4')]);
  assert.equal(amb.state, 'ambiguous');
  assert.deepEqual(amb.candidates.map((c) => c.id), ['1', '2']);
});

test('rewriteContent keeps order, descriptions, non-Drive links; leaves unmatched and ambiguous', () => {
  const md = [
    `1. [a.mp4](${DRIVE}) — warm up`,
    `2. [nope.mp4](${DRIVE}) — missing`,
    `3. [dup.mp4](${DRIVE})`,
    `4. [site](https://example.com) and [b.docx](${DRIVE}2)`,
  ].join('\n');
  const list = [media('A', 'a.mp4'), media('D1', 'dup.mp4'), media('D2', 'DUP.mp4'), media('B', 'b.pdf')];
  const { content, results } = rewriteContent(md, list);
  assert.deepEqual(results.map((r) => r.state), ['matched', 'unmatched', 'ambiguous', 'matched']);
  assert.equal(
    content,
    [
      '1. [a.mp4](media:A) — warm up',
      `2. [nope.mp4](${DRIVE}) — missing`,
      `3. [dup.mp4](${DRIVE})`,
      '4. [site](https://example.com) and [b.docx](media:B)',
    ].join('\n'),
  );
  // Idempotent: a second pass finds nothing to rewrite.
  assert.equal(rewriteContent(content, list).content, content);
});

test('parseArgs validates required flags', () => {
  assert.throws(() => parseArgs([]), /--label/);
  assert.throws(() => parseArgs(['--label', 'x', '-e', 'dev']), /staging\|production/);
  assert.throws(() => parseArgs(['--label', 'x', '-e', 'staging', '--rollback', 'f', '--topic', 'u']), /mutually exclusive/);
  assert.equal(parseArgs(['--label', 'x', '-e', 'staging', '--dry-run']).dryRun, true);
});

test('dry run reports and performs zero writes and no confirmation', async () => {
  const h = harness({ content: `[a.mp4](${DRIVE})`, mediaList: [media('A', 'a.mp4')] });
  let confirmed = false;
  h.deps.confirm = async () => {
    confirmed = true;
  };
  const { exitCode, report } = await run(['--label', 'x', '-e', 'production', '--dry-run', '--report', 'r.json'], h.deps);
  assert.equal(exitCode, 0);
  assert.equal(report.totals.matched, 1);
  assert.equal(h.client.calls.filter((c) => c.method === 'PATCH').length, 0);
  assert.equal(confirmed, false);
  assert.ok(h.files.has('r.json'));
  assert.ok(![...h.files.keys()].some((k) => k.includes('snapshot')));
});

test('live run writes the snapshot before the first PATCH, sends only content, is idempotent', async () => {
  const original = `[a.mp4](${DRIVE})`;
  const h = harness({ content: original, mediaList: [media('A', 'a.mp4')] });
  const first = await run(['--label', 'x', '-e', 'staging'], h.deps);
  assert.equal(first.exitCode, 0);
  const snapIdx = h.events.findIndex((e) => e.startsWith('write:.arenaquest/drive-migration-snapshot-x-staging-'));
  assert.ok(snapIdx >= 0 && snapIdx < h.events.indexOf('patch'));
  const patch = h.client.calls.find((c) => c.method === 'PATCH');
  assert.deepEqual(patch.body, { content: '[a.mp4](media:A)' });

  const snapPath = [...h.files.keys()].find((k) => k.includes('snapshot'));
  const snap = JSON.parse(h.files.get(snapPath));
  assert.equal(snap.topics[0].previousContent, original);
  assert.equal(snap.createdAt, '2026-12-20T12:00:00.000Z');

  const patchesBefore = h.client.calls.filter((c) => c.method === 'PATCH').length;
  const second = await run(['--label', 'x', '-e', 'staging'], h.deps);
  assert.equal(second.exitCode, 0);
  assert.equal(h.client.calls.filter((c) => c.method === 'PATCH').length, patchesBefore);
  assert.equal(h.client.store.get('t1').content, '[a.mp4](media:A)');
});

test('production without --yes aborts before any snapshot or write', async () => {
  const h = harness({ content: `[a.mp4](${DRIVE})`, mediaList: [media('A', 'a.mp4')] });
  h.deps.confirm = async () => {
    throw new Error('requires confirmation');
  };
  const { exitCode } = await run(['--label', 'x', '-e', 'production'], h.deps);
  assert.equal(exitCode, 1);
  assert.equal(h.client.calls.filter((c) => c.method === 'PATCH').length, 0);
  assert.equal(h.files.size, 0);
});

test('rollback restores previousContent, skips already restored, honours dry run', async () => {
  const original = `[a.mp4](${DRIVE})`;
  const h = harness({ content: original, mediaList: [media('A', 'a.mp4')] });
  await run(['--label', 'x', '-e', 'staging'], h.deps);
  const snapPath = [...h.files.keys()].find((k) => k.includes('snapshot'));

  const dry = await run(['--label', 'x', '-e', 'staging', '--rollback', snapPath, '--dry-run'], h.deps);
  assert.equal(dry.report.totals.toRestore, 1);
  assert.equal(h.client.store.get('t1').content, '[a.mp4](media:A)');

  const real = await run(['--label', 'x', '-e', 'staging', '--rollback', snapPath], h.deps);
  assert.equal(real.exitCode, 0);
  assert.equal(h.client.store.get('t1').content, original);

  const patches = h.client.calls.filter((c) => c.method === 'PATCH').length;
  const again = await run(['--label', 'x', '-e', 'staging', '--rollback', snapPath], h.deps);
  assert.equal(again.report.totals.alreadyRestored, 1);
  assert.equal(h.client.calls.filter((c) => c.method === 'PATCH').length, patches);
});

test('rollback refuses a snapshot from another label or environment', () => {
  const snap = buildSnapshot({ label: 'a', env: 'staging', createdAt: 'now', topics: [] });
  assert.throws(() => validateSnapshot(snap, { label: 'b', env: 'staging' }), /refusing/);
  assert.throws(() => validateSnapshot(snap, { label: 'a', env: 'production' }), /refusing/);
});

test('planRollback separates restore, skipped and missing', () => {
  const snap = { topics: [{ topicId: 'a', previousContent: 'x' }, { topicId: 'b', previousContent: 'y' }, { topicId: 'c', previousContent: 'z' }] };
  const plan = planRollback(snap, new Map([['a', 'new'], ['b', 'y']]));
  assert.deepEqual([plan.restore.length, plan.skipped, plan.missing], [1, ['b'], ['c']]);
});

test('credentials never reach the snapshot or report', async () => {
  const h = harness({ content: `[a.mp4](${DRIVE})`, mediaList: [media('A', 'a.mp4')] });
  h.deps.env = { AQ_ADMIN_EMAIL: 'secret-user@example.com', AQ_ADMIN_PASSWORD: 'hunter2-secret' };
  await run(['--label', 'x', '-e', 'staging', '--report', 'r.json'], h.deps);
  for (const data of h.files.values()) {
    assert.ok(!data.includes('hunter2-secret') && !data.includes('secret-user@example.com'));
  }
});
