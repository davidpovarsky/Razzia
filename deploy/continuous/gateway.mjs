import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const control = '/_tadazz_deploy/status';
const legacyHealth = '/_tadazz_deploy/legacy-health';
const roomsPath = '/api/internal/activity-release/rooms';
const enginePaths = new Set(['/ws', '/ws/', '/socket.io', '/socket.io/']);
const invitePaths = new Set([
  '/api/games/check', '/api/games/join', '/join',
  '/api/games/pilot-phone', '/api/games/pilot-phone/activity',
]);
const slotPattern = /^[a-z][a-z0-9-]{0,63}$/;
const revisionPattern = /^[0-9a-f]{40}$/;
const hintPattern = /^[A-Za-z0-9_-]{1,160}$/;
const excludedHeaders = new Set([
  'connection', 'keep-alive', 'proxy-connection', 'proxy-authenticate',
  'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade',
]);

class RouteError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function validateState(state) {
  if (state.schemaVersion !== 1 || !Number.isSafeInteger(state.generation) || state.generation < 1
      || !state.slots || !Object.hasOwn(state.slots, state.defaultSlot)) {
    throw new Error('Invalid Tadazz routing state');
  }
  const ports = new Set();
  for (const [id, slot] of Object.entries(state.slots)) {
    if (!slotPattern.test(id) || !revisionPattern.test(slot.revision)
        || !Number.isInteger(slot.port) || slot.port < 1024 || slot.port > 65535
        || ports.has(slot.port)) {
      throw new Error('Invalid or duplicate deployment slot');
    }
    ports.add(slot.port);
  }
  for (const id of [state.previousSlot, state.legacySlot]) {
    if (id != null && !Object.hasOwn(state.slots, id)) throw new Error('Invalid retained slot');
  }
  for (const [pathname, id] of Object.entries(state.immutableAssets ?? {})) {
    if (!pathname.startsWith('/') || pathname.startsWith('//') || !Object.hasOwn(state.slots, id)) {
      throw new Error('Invalid retained asset');
    }
  }
  return state;
}

function stateReader(path) {
  let current = validateState(JSON.parse(readFileSync(path, 'utf8')));
  return () => {
    try {
      const next = validateState(JSON.parse(readFileSync(path, 'utf8')));
      if (next.generation > current.generation) current = next;
    } catch {
      // Keep the last known route while a bad or unavailable file is repaired.
    }
    return current;
  };
}

function forwarded(headers, websocket = false) {
  const named = new Set((headers.connection ?? '').split(',').map((value) => value.trim().toLowerCase()));
  const filtered = Object.fromEntries(Object.entries(headers).filter(([name]) =>
    !excludedHeaders.has(name) && !named.has(name) && name !== 'x-tadazz-release-key'));
  if (websocket) {
    filtered.connection = 'Upgrade';
    filtered.upgrade = headers.upgrade;
  }
  return filtered;
}

function secretMatches(input, key) {
  if (typeof input !== 'string') return false;
  const actual = Buffer.from(input);
  const expected = Buffer.from(key);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function isEngine(path) {
  return enginePaths.has(path);
}

function normalizeInvite(value) {
  return typeof value === 'string' && hintPattern.test(value.trim()) ? value.trim().toUpperCase() : null;
}

function sendError(response, error) {
  if (response.headersSent) {
    response.destroy();
    return;
  }
  response.writeHead(error.status ?? 502, { 'content-type': 'text/plain; charset=utf-8' });
  response.end(error.status ? error.message : 'Tadazz upstream unavailable');
}

async function readInvite(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
    return {};
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > 65536) throw new RouteError(413, 'Invite request too large');
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  try {
    const json = JSON.parse(body);
    return {
      body,
      invite: normalizeInvite(json?.inviteCode ?? json?.code),
      gameId: typeof json?.gameId === 'string' && hintPattern.test(json.gameId) ? json.gameId : null,
    };
  } catch {
    return { body };
  }
}

class EngineSessions {
  #entries = new Map();

  constructor() {
    const timer = setInterval(() => {
      const now = Date.now();
      for (const [sid, entry] of this.#entries) if (entry.until <= now) this.#entries.delete(sid);
    }, 60000);
    timer.unref();
  }

  bind(sid, id, timing) {
    if (!hintPattern.test(sid) || this.#entries.size >= 100000) return;
    const ttl = Math.max(60000, (timing?.pingInterval ?? 25000) + (timing?.pingTimeout ?? 20000) + 30000);
    this.#entries.set(sid, { id, ttl, until: Date.now() + ttl });
  }

  find(sid, state) {
    const entry = this.#entries.get(sid);
    if (!entry) return null;
    if (entry.until <= Date.now() || !Object.hasOwn(state.slots, entry.id)) {
      this.#entries.delete(sid);
      return null;
    }
    entry.until = Date.now() + entry.ttl;
    return entry.id;
  }

  counts() {
    const counts = {};
    for (const { id, until } of this.#entries.values()) {
      if (until > Date.now()) counts[id] = (counts[id] ?? 0) + 1;
    }
    return counts;
  }
}

function backendJson(slot, path, { key, maxBytes }) {
  return new Promise((resolve, reject) => {
    const request = http.get({
      hostname: '127.0.0.1', port: slot.port, path,
      headers: key ? { 'x-tadazz-release-key': key } : {},
    }, async (response) => {
      try {
        if (response.statusCode !== 200) throw new Error('Backend probe unavailable');
        const chunks = [];
        let size = 0;
        for await (const chunk of response) {
          size += chunk.length;
          if (size > maxBytes) throw new Error('Backend probe exceeds size limit');
          chunks.push(chunk);
        }
        resolve(JSON.parse(Buffer.concat(chunks)));
      } catch (error) {
        response.destroy();
        reject(error);
      }
    });
    const deadline = setTimeout(() => request.destroy(new Error('Backend probe deadline elapsed')), 1500);
    request.once('error', reject);
    request.once('close', () => clearTimeout(deadline));
  });
}

async function roomOwner(state, key, gameId, invite) {
  const results = await Promise.all(Object.entries(state.slots)
    .filter(([id]) => id !== state.legacySlot)
    .map(async ([id, slot]) => {
      try {
        const value = await backendJson(slot, roomsPath, { key, maxBytes: 8 * 1024 * 1024 });
        if (value.revision !== slot.revision || !Array.isArray(value.rooms)) {
          throw new Error('Unexpected room registry revision');
        }
        return { id, found: value.rooms.some((room) =>
          (gameId && room.gameId === gameId) || (invite && normalizeInvite(room.inviteCode) === invite)) };
      } catch {
        return { id, unavailable: true };
      }
    }));
  const hits = results.filter((result) => result.found);
  if (hits.length > 1) throw new RouteError(503, 'Tadazz room route is ambiguous');
  if (hits.length === 1) return hits[0].id;
  if (results.some((result) => result.unavailable)) throw new RouteError(503, 'Tadazz room routing unavailable');
  return state.legacySlot ?? null;
}

function hints(url) {
  const pathRoom = /^\/api\/games\/([A-Za-z0-9_-]+)(?:\/|$)/.exec(url.pathname)?.[1];
  const fromPath = pathRoom && !['check', 'join', 'create', 'launch', 'list', 'pilot-phone'].includes(pathRoom) ? pathRoom : null;
  const rawGameId = url.searchParams.get('gameId') ?? fromPath;
  return {
    gameId: rawGameId && hintPattern.test(rawGameId) ? rawGameId : null,
    invite: normalizeInvite(url.searchParams.get('inviteCode')),
    generation: url.searchParams.get('generation'),
  };
}

function pinInitialPolling(upstream, response, id, sessions) {
  let prefix = Buffer.alloc(0);
  let bound = false;
  // Inspect only the leading Engine.IO open packet while streaming it unchanged.
  upstream.on('data', (chunk) => {
    if (bound) return;
    if (prefix.length + chunk.length > 65536) {
      bound = true;
      return;
    }
    prefix = Buffer.concat([prefix, chunk]);
    const packet = prefix.toString('utf8').split('\x1e', 1)[0];
    if (!packet.startsWith('0')) {
      bound = true;
      return;
    }
    try {
      const opening = JSON.parse(packet.slice(1));
      if (typeof opening.sid === 'string') sessions.bind(opening.sid, id, opening);
      bound = true;
    } catch {
      // A packet can span more than one chunk.
    }
  });
  upstream.pipe(response);
}

export function createGateway({ statePath, key }) {
  if (!key) throw new Error('TADAZZ_RELEASE_KEY is required');
  const currentState = stateReader(statePath);
  const sessions = new EngineSessions();
  const inflight = new Map();

  function track(id, kind) {
    const counts = inflight.get(id) ?? { requests: 0, sockets: 0 };
    inflight.set(id, counts);
    counts[kind]++;
    let complete = false;
    return () => {
      if (!complete) counts[kind]--;
      complete = true;
    };
  }

  async function select(state, url, method, bodyHints = {}, websocket = false) {
    const engine = isEngine(url.pathname);
    const sid = engine ? url.searchParams.get('sid') : null;
    const pinned = sid ? sessions.find(sid, state) : null;
    if (pinned) return pinned;
    if (['GET', 'HEAD'].includes(method) && Object.hasOwn(state.immutableAssets ?? {}, url.pathname)) {
      return state.immutableAssets[url.pathname];
    }
    const inviteRequest = method === 'POST' && invitePaths.has(url.pathname);
    const gameRequest = url.pathname.startsWith('/api/games/');
    const resumeRequest = method === 'POST' && url.searchParams.has('gameId')
      && (url.pathname === '/api/games'
        || /^\/api\/client-access\/games\/[A-Za-z0-9_-]+\/launch$/.test(url.pathname));
    if (!engine && !inviteRequest && !gameRequest && !resumeRequest && !websocket) return state.defaultSlot;
    const { gameId: queryGameId, invite, generation } = hints(url);
    const gameId = bodyHints.gameId ?? queryGameId;
    const normalized = bodyHints.invite ?? invite;
    if (gameId || normalized) {
      const owner = await roomOwner(state, key, gameId, normalized);
      if (owner) {
        if (sid) sessions.bind(sid, owner);
        return owner;
      }
    }
    if (engine && generation && Object.hasOwn(state.slots, generation)) {
      if (sid) sessions.bind(sid, generation);
      return generation;
    }
    if (engine && state.legacySlot && !generation) return state.legacySlot;
    if (sid) throw new RouteError(400, 'Unknown Engine.IO session');
    return state.defaultSlot;
  }

  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      const state = currentState();
      if (url.pathname === control) {
        if (!secretMatches(request.headers['x-tadazz-release-key'], key)) throw new RouteError(404, 'Not found');
        const slots = Object.fromEntries([...inflight].map(([id, counts]) => [id, { ...counts }]));
        response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        response.end(JSON.stringify({ generation: state.generation, defaultSlot: state.defaultSlot,
          slots, engineSessions: sessions.counts() }));
        return;
      }
      if (url.pathname === legacyHealth) {
        if (request.method !== 'GET' || url.search || !secretMatches(request.headers['x-tadazz-release-key'], key)) {
          throw new RouteError(404, 'Not found');
        }
        const generation = state.legacySlot;
        const slot = generation && state.slots[generation];
        if (!slot) throw new RouteError(404, 'Not found');
        const health = await backendJson(slot, '/api/health', { maxBytes: 4096 });
        if (health?.status !== 'ok') throw new RouteError(503, 'Legacy backend unavailable');
        response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        response.end(JSON.stringify({ status: 'ok', generation, revision: slot.revision, port: slot.port }));
        return;
      }
      if (url.pathname.startsWith('/api/internal/activity-release')) throw new RouteError(404, 'Not found');
      const invite = request.method === 'POST' && invitePaths.has(url.pathname) ? await readInvite(request) : {};
      const id = await select(state, url, request.method, invite);
      const finish = track(id, 'requests');
      response.once('close', finish);
      response.once('finish', finish);
      const headers = forwarded(request.headers);
      const initialPolling = isEngine(url.pathname) && request.method === 'GET'
        && !url.searchParams.has('sid') && url.searchParams.get('transport') === 'polling';
      if (initialPolling) headers['accept-encoding'] = 'identity';
      if (invite.body) headers['content-length'] = invite.body.length;
      const outgoing = http.request({
        hostname: '127.0.0.1', port: state.slots[id].port, method: request.method, path: request.url, headers,
      }, (upstream) => {
        response.writeHead(upstream.statusCode, forwarded(upstream.headers));
        upstream.once('error', (err) => response.destroy(err));
        if (initialPolling && upstream.statusCode === 200) pinInitialPolling(upstream, response, id, sessions);
        else upstream.pipe(response);
      });
      outgoing.once('error', (err) => sendError(response, err));
      request.once('aborted', () => outgoing.destroy());
      response.once('close', () => {
        if (!response.writableFinished) outgoing.destroy();
      });
      if (invite.body) outgoing.end(invite.body);
      else request.pipe(outgoing);
    } catch (error) {
      sendError(response, error);
    }
  });

  server.on('upgrade', async (request, downstream, head) => {
    try {
      downstream.on('error', () => {});
      const url = new URL(request.url, 'http://localhost');
      if (url.pathname === control || url.pathname === legacyHealth || url.pathname.startsWith('/api/internal/activity-release')) {
        throw new RouteError(404, 'Not found');
      }
      const state = currentState();
      const id = await select(state, url, request.method, {}, true);
      const finish = track(id, 'sockets');
      downstream.once('close', finish);
      const outgoing = http.request({
        hostname: '127.0.0.1', port: state.slots[id].port, path: request.url, method: request.method,
        headers: forwarded(request.headers, true),
      });
      outgoing.on('upgrade', (response, upstream, upstreamHead) => {
        const headers = [];
        for (let i = 0; i < response.rawHeaders.length; i += 2) {
          headers.push(`${response.rawHeaders[i]}: ${response.rawHeaders[i + 1]}`);
        }
        downstream.write(`HTTP/1.1 ${response.statusCode} ${response.statusMessage}\r\n${headers.join('\r\n')}\r\n\r\n`);
        if (upstreamHead.length) downstream.write(upstreamHead);
        if (head.length) upstream.write(head);
        upstream.on('error', () => downstream.destroy());
        downstream.on('error', () => upstream.destroy());
        upstream.once('close', () => downstream.destroy());
        downstream.once('close', () => upstream.destroy());
        upstream.pipe(downstream);
        downstream.pipe(upstream);
      });
      const fail = (status) => downstream.end(`HTTP/1.1 ${status} ${http.STATUS_CODES[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      outgoing.on('response', (upstream) => {
        upstream.resume();
        fail(upstream.statusCode);
      });
      outgoing.on('error', () => fail(502));
      downstream.once('close', () => outgoing.destroy());
      outgoing.end();
    } catch (error) {
      const status = error.status ?? 502;
      downstream.end(`HTTP/1.1 ${status} ${http.STATUS_CODES[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { state: { type: 'string' }, port: { type: 'string' } } });
  const port = Number(values.port);
  if (!values.state || !Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('Usage: node gateway.mjs --state <path> --port <loopback-port>');
  }
  createGateway({ statePath: values.state, key: process.env.TADAZZ_RELEASE_KEY }).listen(port, '127.0.0.1');
}
