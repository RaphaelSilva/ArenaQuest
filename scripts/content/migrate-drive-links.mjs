#!/usr/bin/env node
/**
 * scripts/content/migrate-drive-links.mjs — one-off migration of legacy Google
 * Drive links in topic Markdown to ID-based bucket media markers.
 *
 *   [VID-20230511-WA0028.mp4](https://drive.google.com/file/d/…/view)
 *     -> [VID-20230511-WA0028.mp4](media:<mediaId>)
 *
 * Works exclusively through the PUBLIC admin API (`GET /v1/admin/topics`,
 * `GET /v1/admin/topics/{id}/media`, `PATCH /v1/admin/topics/{id}`) and never
 * contacts Google Drive. Each link label is matched only against `ready` media
 * attached to the SAME topic; an unmatched or ambiguous link is left intact
 * and reported for manual review.
 *
 * IDEMPOTENT: an already-migrated `media:<id>` link is not a Drive link, so a
 * second run finds nothing to rewrite and performs zero writes.
 *
 * `--dry-run` reads and reports only: no PATCH, no confirmation prompt.
 * Before the first PATCH of a live run a snapshot is written under
 * `.arenaquest/`; `--rollback <snapshot>` replays it.
 *
 * Credentials come ONLY from the environment (`AQ_ADMIN_EMAIL`,
 * `AQ_ADMIN_PASSWORD`), never argv, snapshot, report or log.
 *
 * stdlib only, ESM. Pure exported helpers plus `run(argv, deps)` (injectable
 * client, confirmation, filesystem and clock) and a CLI entrypoint.
 *
 * Exit codes: 0 done, 1 hard gap (arguments, auth, a failed write).
 */

import { parseArgs as nodeParseArgs } from 'node:util';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { pathToFileURL } from 'node:url';

import { confirmProduction } from '../deploy/core.mjs';
import { API_ENVS as ENVS, createApiClient, resolveBaseUrl, withRetry } from '../lib/api-client.mjs';
import log from '../lib/log.mjs';

const DRIVE_HOSTS = new Set(['drive.google.com', 'docs.google.com']);
const KNOWN_EXTENSIONS = new Set(['mp4', 'mov', 'pdf', 'doc', 'docx', 'jpg', 'jpeg', 'png', 'webp']);
const DOCUMENT_EXTENSIONS = new Set(['doc', 'docx']);

// -- pure helpers -------------------------------------------------------------

/**
 * Inline Markdown links (`[label](url)`, an optional `"title"` allowed) whose
 * host is Google Drive. Images (`![alt](url)`) and every other link are ignored.
 * Each result carries its `start`/`end` offsets in the source.
 */
export function findDriveLinks(markdown) {
  const links = [];
  const pattern = /\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)/g;
  let match;
  while ((match = pattern.exec(markdown)) !== null) {
    if (match.index > 0 && markdown[match.index - 1] === '!') continue;
    if (!isDriveUrl(match[2])) continue;
    links.push({
      label: match[1],
      url: match[2],
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return links;
}

/** True for an http(s) URL on a Google Drive host. */
export function isDriveUrl(url) {
  try {
    const parsed = new URL(url);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && DRIVE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Lower-case extension (no dot) when it is one the media pipeline knows, else null. */
export function knownExtension(name) {
  const m = /\.([a-z0-9]{2,5})\s*$/i.exec(String(name).trim());
  const ext = m ? m[1].toLowerCase() : null;
  return ext && KNOWN_EXTENSIONS.has(ext) ? ext : null;
}

/**
 * Comparable stem: NFC -> diacritics folded -> lower case -> one known extension
 * stripped -> every run of punctuation/whitespace collapsed to one space.
 * `VID-20230511-WA0028.mp4` and `VID 20230511 WA0028` yield the same stem.
 */
export function normalizeStem(name) {
  let text = String(name ?? '').normalize('NFC').trim();
  const ext = knownExtension(text);
  if (ext) text = text.slice(0, text.lastIndexOf('.'));
  return text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** A label extension is compatible with a media file when equal, or `.doc(x)` -> `.pdf`. */
function extensionsCompatible(labelExt, mediaExt) {
  if (!labelExt || !mediaExt) return true;
  if (labelExt === mediaExt) return true;
  return DOCUMENT_EXTENSIONS.has(labelExt) && mediaExt === 'pdf';
}

/**
 * Match one link label against a topic's media. Only `ready` media count.
 * Returns `{ state: 'matched', media }`, `{ state: 'unmatched' }` or
 * `{ state: 'ambiguous', candidates }` (deduplicated by media id).
 */
export function matchLink(label, mediaList) {
  const stem = normalizeStem(label);
  if (!stem) return { state: 'unmatched' };
  const labelExt = knownExtension(label);
  const seen = new Map();
  for (const media of mediaList) {
    if (media.status !== 'ready') continue;
    if (!extensionsCompatible(labelExt, knownExtension(media.originalName))) continue;
    if (normalizeStem(media.originalName) === stem || (media.title && normalizeStem(media.title) === stem)) {
      seen.set(media.id, media);
    }
  }
  const candidates = [...seen.values()];
  if (candidates.length === 1) return { state: 'matched', media: candidates[0] };
  if (candidates.length === 0) return { state: 'unmatched' };
  return { state: 'ambiguous', candidates };
}

/**
 * Rewrite a topic's Markdown. Only matched links change; each becomes
 * `[<original label>](media:<id>)`. Returns `{ content, results }` where
 * `results` lists every Drive link in source order with its outcome.
 */
export function rewriteContent(markdown, mediaList) {
  const links = findDriveLinks(markdown);
  const results = links.map((link) => {
    const match = matchLink(link.label, mediaList);
    return {
      label: link.label,
      url: link.url,
      state: match.state,
      ...(match.state === 'matched' ? { mediaId: match.media.id, mediaName: match.media.originalName } : {}),
      ...(match.state === 'ambiguous'
        ? { candidates: match.candidates.map((c) => ({ id: c.id, name: c.originalName })) }
        : {}),
    };
  });
  // Replace from the last link to the first so earlier offsets stay valid.
  let content = markdown;
  for (let i = links.length - 1; i >= 0; i -= 1) {
    if (results[i].state !== 'matched') continue;
    content = `${content.slice(0, links[i].start)}[${links[i].label}](media:${results[i].mediaId})${content.slice(links[i].end)}`;
  }
  return { content, results };
}

/** Snapshot document — never carries a credential. */
export function buildSnapshot({ label, env, createdAt, topics }) {
  return {
    label,
    env,
    createdAt,
    topics: topics.map((t) => ({
      topicId: t.topicId,
      title: t.title,
      previousContent: t.previousContent,
      updatedContent: t.updatedContent,
    })),
  };
}

/** Validate a parsed snapshot against the target; throws a clear Error. */
export function validateSnapshot(snapshot, { label, env }) {
  if (!snapshot || !Array.isArray(snapshot.topics)) throw new Error('snapshot is malformed: no "topics" array');
  if (snapshot.label !== label || snapshot.env !== env) {
    throw new Error(
      `snapshot belongs to ${snapshot.label}/${snapshot.env}, not ${label}/${env} — refusing to restore`,
    );
  }
  for (const t of snapshot.topics) {
    if (typeof t?.topicId !== 'string' || typeof t?.previousContent !== 'string') {
      throw new Error('snapshot is malformed: a topic row lacks topicId or previousContent');
    }
  }
  return snapshot;
}

/** Topics whose live content differs from the snapshot's `previousContent`. */
export function planRollback(snapshot, currentById) {
  const restore = [];
  const skipped = [];
  const missing = [];
  for (const t of snapshot.topics) {
    const current = currentById.get(t.topicId);
    if (current === undefined) missing.push(t.topicId);
    else if (current === t.previousContent) skipped.push(t.topicId);
    else restore.push(t);
  }
  return { restore, skipped, missing };
}

export function snapshotPathFor(label, env, now, explicit) {
  const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
  return explicit ?? join('.arenaquest', `drive-migration-snapshot-${label}-${env}-${stamp}.json`);
}

// -- argument parsing ---------------------------------------------------------

export function parseArgs(argv) {
  let parsed;
  try {
    parsed = nodeParseArgs({
      args: argv,
      options: {
        label: { type: 'string' },
        env: { type: 'string', short: 'e' },
        topic: { type: 'string' },
        'dry-run': { type: 'boolean' },
        yes: { type: 'boolean' },
        report: { type: 'string' },
        snapshot: { type: 'string' },
        rollback: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
      allowPositionals: false,
    });
  } catch (err) {
    throw new Error(`invalid arguments: ${err.message}`);
  }
  const { values } = parsed;
  if (values.help) return { help: true };
  if (!values.label || values.label.trim() === '') throw new Error('--label <label> is required');
  if (!ENVS.includes(values.env)) {
    const got = values.env === undefined ? 'nothing' : `"${values.env}"`;
    throw new Error(`-e/--env must be one of ${ENVS.join('|')} (got ${got})`);
  }
  if (values.rollback && values.topic) throw new Error('--rollback and --topic are mutually exclusive');
  if (values.rollback && values.snapshot) throw new Error('--rollback and --snapshot are mutually exclusive');
  return {
    help: false,
    label: values.label,
    env: values.env,
    topic: values.topic ?? null,
    dryRun: Boolean(values['dry-run']),
    yes: Boolean(values.yes),
    report: values.report ?? null,
    snapshot: values.snapshot ?? null,
    rollback: values.rollback ?? null,
  };
}

function usage() {
  console.log(`
  Usage: node scripts/content/migrate-drive-links.mjs --label <label> -e <env> [options]

  Replaces legacy Google Drive links in topic Markdown with bucket media
  markers [label](media:<mediaId>), matching each label against the READY media
  of the same topic. Unmatched or ambiguous links are left intact and reported.

  Required
    --label <label>        Tenant label (config/labels/<label>.jsonc)
    -e, --env <env>        Target environment: staging | production

  Options
    --topic <uuid>         Only this topic
    --dry-run              Report only: no PATCH, no confirmation
    --yes                  Skip the production confirmation (same as CONFIRM=1)
    --report <path>        Also write the report as JSON
    --snapshot <path>      Snapshot path (default .arenaquest/drive-migration-snapshot-<label>-<env>-<ts>.json)
    --rollback <snapshot>  Restore previousContent from a snapshot
    -h, --help             Show this help

  Credentials (environment only, never argv)
    AQ_ADMIN_EMAIL / AQ_ADMIN_PASSWORD   admin or content_creator account
`);
}

// -- API helpers --------------------------------------------------------------

const unwrap = (body) => (Array.isArray(body) ? body : (body?.data ?? []));

async function fetchTopics(client, onlyTopic) {
  const retry = (fn) => withRetry(fn);
  if (onlyTopic) {
    const topic = await retry(() => client.request('GET', `/v1/admin/topics/${onlyTopic}`));
    return [topic];
  }
  return unwrap(await retry(() => client.request('GET', '/v1/admin/topics')));
}

async function patchContent(client, topicId, content) {
  // Only `content`: status, visibility, tags, order and prerequisites stay as they are.
  await withRetry(() => client.request('PATCH', `/v1/admin/topics/${topicId}`, { body: { content } }));
}

// -- orchestration ------------------------------------------------------------

function defaultDeps() {
  return {
    client: null,
    confirm: confirmProduction,
    writeFile: (path, data) => {
      mkdirSync(dirname(resolvePath(path)), { recursive: true });
      writeFileSync(path, data, 'utf8');
    },
    readFile: (path) => readFileSync(path, 'utf8'),
    now: () => Date.now(),
    env: process.env,
    logger: log,
  };
}

/**
 * Run the CLI. Returns `{ exitCode, report }`; never calls `process.exit`.
 * `deps` may inject `client`, `confirm`, `writeFile`, `readFile`, `now`, `env`, `logger`.
 */
export async function run(argv, deps = {}) {
  const d = { ...defaultDeps(), ...deps };
  const lg = d.logger;

  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    lg.fail(err.message);
    usage();
    return { exitCode: 1, report: null };
  }
  if (args.help) {
    usage();
    return { exitCode: 0, report: null };
  }

  let client = d.client;
  if (!client) {
    let baseUrl;
    try {
      baseUrl = resolveBaseUrl(args.label, args.env);
    } catch (err) {
      lg.fail(err.message);
      for (const hint of err.hints ?? []) lg.hint(hint);
      return { exitCode: 1, report: null };
    }
    const email = d.env.AQ_ADMIN_EMAIL;
    const password = d.env.AQ_ADMIN_PASSWORD;
    if (!email || !password) {
      lg.fail('AQ_ADMIN_EMAIL and AQ_ADMIN_PASSWORD must be set in the environment.');
      lg.hint('They are read from the environment only — never pass a password on the command line.');
      return { exitCode: 1, report: null };
    }
    client = createApiClient({ baseUrl, email, password });
  }

  lg.heading(`Migrate Drive links: ${args.label} -> ${args.env}${args.dryRun ? ' (dry run)' : ''}`);

  try {
    return args.rollback ? await runRollback(args, d, client) : await runMigrate(args, d, client);
  } catch (err) {
    lg.fail(err.message);
    return { exitCode: 1, report: null };
  }
}

async function runMigrate(args, d, client) {
  const lg = d.logger;
  const topics = await fetchTopics(client, args.topic);

  const planned = [];
  const topicReports = [];
  const totals = { topicsScanned: topics.length, links: 0, matched: 0, unmatched: 0, ambiguous: 0, topicsToUpdate: 0 };

  for (const topic of topics) {
    const content = typeof topic.content === 'string' ? topic.content : '';
    if (findDriveLinks(content).length === 0) continue;
    const media = unwrap(await withRetry(() => client.request('GET', `/v1/admin/topics/${topic.id}/media`)));
    const { content: updated, results } = rewriteContent(content, media);
    for (const r of results) {
      totals.links += 1;
      totals[r.state] += 1;
    }
    const changed = updated !== content;
    if (changed) planned.push({ topicId: topic.id, title: topic.title, previousContent: content, updatedContent: updated });
    topicReports.push({ topicId: topic.id, title: topic.title, willUpdate: changed, links: results });
  }
  totals.topicsToUpdate = planned.length;

  printReport(lg, topicReports, totals);

  const report = { label: args.label, env: args.env, dryRun: args.dryRun, mode: 'migrate', totals, topics: topicReports, failures: [] };
  let snapshotPath = null;
  let exitCode = 0;

  if (!args.dryRun && planned.length > 0) {
    try {
      await d.confirm({ env: args.env, label: args.label, yes: args.yes });
    } catch (err) {
      lg.fail(err.message);
      return { exitCode: 1, report };
    }

    // The snapshot lands on disk BEFORE the first write.
    const createdAt = new Date(d.now()).toISOString();
    snapshotPath = snapshotPathFor(args.label, args.env, d.now(), args.snapshot);
    d.writeFile(snapshotPath, `${JSON.stringify(buildSnapshot({ label: args.label, env: args.env, createdAt, topics: planned }), null, 2)}\n`);
    lg.info(`Snapshot written: ${snapshotPath}`);

    for (const t of planned) {
      try {
        await patchContent(client, t.topicId, t.updatedContent);
        lg.ok(`Updated: ${t.title}`);
      } catch (err) {
        report.failures.push({ topicId: t.topicId, title: t.title, error: err.message });
        lg.fail(`${t.title}: ${err.message}`);
        exitCode = 1;
      }
    }
    if (exitCode === 1) lg.hint('Re-run the same command to retry; --rollback <snapshot> restores the originals.');
  } else if (args.dryRun) {
    lg.info(`Dry run: ${planned.length} topic(s) would be updated; nothing was written.`);
  }

  report.snapshot = snapshotPath;
  if (args.report) d.writeFile(args.report, `${JSON.stringify(report, null, 2)}\n`);
  return { exitCode, report };
}

async function runRollback(args, d, client) {
  const lg = d.logger;
  const snapshot = validateSnapshot(JSON.parse(d.readFile(args.rollback)), args);

  const current = new Map();
  for (const t of snapshot.topics) {
    try {
      const topic = await withRetry(() => client.request('GET', `/v1/admin/topics/${t.topicId}`));
      current.set(t.topicId, typeof topic?.content === 'string' ? topic.content : '');
    } catch (err) {
      if (err?.status !== 404) throw err;
    }
  }
  const plan = planRollback(snapshot, current);
  for (const id of plan.missing) lg.warn(`Topic ${id} no longer exists — skipped`);
  lg.info(`Rollback: ${plan.restore.length} to restore, ${plan.skipped.length} already restored, ${plan.missing.length} missing.`);

  const report = {
    label: args.label,
    env: args.env,
    dryRun: args.dryRun,
    mode: 'rollback',
    totals: { toRestore: plan.restore.length, alreadyRestored: plan.skipped.length, missing: plan.missing.length },
    restored: [],
    failures: [],
  };
  let exitCode = 0;

  if (!args.dryRun && plan.restore.length > 0) {
    try {
      await d.confirm({ env: args.env, label: args.label, yes: args.yes });
    } catch (err) {
      lg.fail(err.message);
      return { exitCode: 1, report };
    }
    for (const t of plan.restore) {
      try {
        await patchContent(client, t.topicId, t.previousContent);
        report.restored.push(t.topicId);
        lg.ok(`Restored: ${t.title}`);
      } catch (err) {
        report.failures.push({ topicId: t.topicId, title: t.title, error: err.message });
        lg.fail(`${t.title}: ${err.message}`);
        exitCode = 1;
      }
    }
  } else if (args.dryRun) {
    lg.info('Dry run: nothing was written.');
  }

  if (args.report) d.writeFile(args.report, `${JSON.stringify(report, null, 2)}\n`);
  return { exitCode, report };
}

function printReport(lg, topicReports, totals) {
  for (const t of topicReports) {
    lg.info(`${t.title}${t.willUpdate ? '' : '  (no change)'}`);
    for (const l of t.links) {
      if (l.state === 'matched') console.log(`      matched    ${l.label} -> media:${l.mediaId}`);
      else if (l.state === 'ambiguous') {
        console.log(`      ambiguous  ${l.label} — candidates: ${l.candidates.map((c) => `${c.name} (${c.id})`).join(', ')}`);
      } else console.log(`      unmatched  ${l.label}`);
    }
  }
  lg.info(
    `Scanned ${totals.topicsScanned} topic(s): ${totals.links} Drive link(s) — ` +
      `${totals.matched} matched, ${totals.unmatched} unmatched, ${totals.ambiguous} ambiguous; ` +
      `${totals.topicsToUpdate} topic(s) to update.`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  run(process.argv.slice(2))
    .then(({ exitCode }) => {
      process.exitCode = exitCode;
    })
    .catch((error) => {
      log.fail(error.message);
      process.exitCode = 1;
    });
}
