import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const loopback = '127.0.0.1'
const gatewayPath = fileURLToPath(new URL('./gateway.mjs', import.meta.url))
const releasePath = fileURLToPath(new URL('./release.py', import.meta.url))
const run = promisify(execFile)
const key = randomUUID()
const phoneKey = randomUUID()
const backupHost = 'backup.example'
const cookie = 'fixture-session=release-owner'
const saveEndpoint = '/api/qa-release/editor/draft'
const editorEndpoint = '/qa-release/editor'
const jobEndpoint = '/api/qa-release/jobs/finish'

function assetContent(revision) {
  return `export const editorVersion = '${revision}';\n`
}

function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify(body))
}

async function requestJson(request) {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  return JSON.parse(Buffer.concat(chunks))
}

async function listen(server) {
  server.listen(0, loopback)
  await once(server, 'listening')
  return server.address().port
}

async function unusedPort() {
  const server = createServer()
  const port = await listen(server)
  await new Promise((resolve) => server.close(resolve))
  return port
}

function websocketFrame(payload) {
  const bytes = Buffer.from(JSON.stringify(payload))
  assert.ok(bytes.length < 126)
  return Buffer.concat([Buffer.from([0x81, bytes.length]), bytes])
}

function acceptWebSocket(request, socket) {
  const accept = createHash('sha1')
    .update(request.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64')
  socket.write([
    'HTTP/1.1 101 Switching Protocols',
    'Connection: Upgrade',
    'Upgrade: websocket',
    `Sec-WebSocket-Accept: ${accept}`,
    '',
    '',
  ].join('\r\n'))
}

function createDatabase(path) {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE draft (id INTEGER PRIMARY KEY, text TEXT NOT NULL, writes INTEGER NOT NULL);
    CREATE TABLE operations (id TEXT PRIMARY KEY, kind TEXT NOT NULL);
    INSERT INTO draft VALUES (1, 'initial title', 0);
  `)
  return db
}

async function startBackend(t, { slot, revision, databasePath }) {
  const rooms = new Map()
  const db = new DatabaseSync(databasePath)
  const asset = `/assets/qa-editor-${revision.slice(0, 8)}.js`
  const sockets = new Set()
  const pollingSessions = new Map()
  const pending = new Map()
  let ready = true

  function finishOperation(id, kind, content) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = db.prepare('INSERT OR IGNORE INTO operations VALUES (?, ?)').run(id, kind)
      if (kind === 'save' && result.changes === 1) {
        db.prepare('UPDATE draft SET text = ?, writes = writes + 1 WHERE id = 1').run(content)
      }
      db.exec('COMMIT')
      return result.changes === 1
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  async function handle(request, response) {
    const url = new URL(request.url, 'http://fixture.local')
    const path = url.pathname
    if (path === '/' || path === '/api/health') {
      return json(response, ready ? 200 : 503, { slot, revision, status: ready ? 'ok' : 'starting' })
    }
    if ((path === '/ws' || path === '/ws/') && url.searchParams.get('transport') === 'polling') {
      const existing = url.searchParams.get('sid')
      const gameId = existing ? pollingSessions.get(existing) : url.searchParams.get('gameId')
      if (!rooms.has(gameId)) return json(response, 404, { slot })
      response.writeHead(200, { 'Content-Type': 'text/plain' })
      if (existing) return response.end('4' + JSON.stringify({ slot, gameId }))
      const sid = randomUUID()
      pollingSessions.set(sid, gameId)
      return response.end('0' + JSON.stringify({ sid, upgrades: ['websocket'], pingInterval: 25000, pingTimeout: 20000 }))
    }
    if (path.startsWith('/api/internal/activity-release')) {
      if (request.headers['x-tadazz-release-key'] !== key) return json(response, 403, {})
      return json(response, ready ? 200 : 503, {
        generation: slot, revision, draining: false, activeRooms: rooms.size, rooms: [...rooms.values()],
        ready, launchAffinity: true, status: ready ? 'ok' : 'starting',
      })
    }
    if (request.method === 'POST' && path === '/api/games/create') {
      const { gameId, inviteCode } = await requestJson(request)
      rooms.set(gameId, { gameId, inviteCode })
      return json(response, 201, { slot, gameId, inviteCode })
    }
    if (request.method === 'POST' && (path === '/api/games/check' || path === '/api/games/join')) {
      const { inviteCode } = await requestJson(request)
      const room = [...rooms.values()].find((item) => item.inviteCode === inviteCode)
      return json(response, room ? 200 : 404, { slot, room })
    }
    if (request.method === 'POST' && (
      path === '/api/games' || /^\/api\/client-access\/games\/[^/]+\/launch$/u.test(path)
    )) {
      if (request.headers.cookie !== cookie) return json(response, 401, {})
      const room = rooms.get(url.searchParams.get('gameId'))
      const body = await requestJson(request)
      return json(response, room ? 200 : 404, { slot, room, body })
    }
    if (request.method === 'POST' && ['/api/games/pilot-phone', '/api/games/pilot-phone/activity'].includes(path)) {
      if (request.headers['x-tada-pilot-secret'] !== phoneKey) return json(response, 401, {})
      const body = await requestJson(request)
      const room = body.gameId
        ? rooms.get(body.gameId)
        : [...rooms.values()].find(({ inviteCode }) => inviteCode === (body.inviteCode ?? body.code))
      return json(response, room ? 200 : 404, { slot, room, body })
    }
    if (path === asset) {
      response.writeHead(200, { 'Content-Type': 'text/javascript' })
      return response.end(assetContent(revision))
    }
    if ([editorEndpoint, saveEndpoint, jobEndpoint, '/api/auth/session'].includes(path)) {
      if (request.headers.cookie !== cookie) return json(response, 401, {})
      if (path === '/api/auth/session') return json(response, 200, { account: 'fixture-account', slot })
      if (path === editorEndpoint) {
        return json(response, 200, { slot, revision, asset, draft: db.prepare('SELECT * FROM draft').get() })
      }
      const { id, content } = await requestJson(request)
      const block = pending.get(id)
      if (block) {
        block.started.resolve()
        await block.continue.promise
      }
      const applied = finishOperation(id, path === saveEndpoint ? 'save' : 'job', content)
      return json(response, 200, { slot, applied, draft: db.prepare('SELECT * FROM draft').get() })
    }
    json(response, 404, { slot })
  }

  const faults = []
  const server = createServer((request, response) => {
    handle(request, response).catch((error) => {
      faults.push(error)
      json(response, 500, {})
    })
  })
  server.on('upgrade', (request, socket) => {
    const url = new URL(request.url, 'http://fixture.local')
    const gameId = url.searchParams.get('gameId') ?? pollingSessions.get(url.searchParams.get('sid'))
    if (!['/ws', '/ws/'].includes(url.pathname) || !rooms.has(gameId)) {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n')
      return
    }
    acceptWebSocket(request, socket)
    let sequence = 0
    function pulse() {
      if (!socket.destroyed) socket.write(websocketFrame({ slot, gameId, sequence: ++sequence }))
    }
    pulse()
    const timer = setInterval(pulse, 20)
    sockets.add(socket)
    socket.on('error', () => undefined)
    socket.once('close', () => {
      sockets.delete(socket)
      clearInterval(timer)
    })
  })

  const port = await listen(server)
  t.after(async () => {
    for (const block of pending.values()) block.continue.resolve()
    for (const socket of sockets) socket.destroy()
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
    db.close()
    assert.deepEqual(faults, [])
  })

  return {
    slot, revision, port, asset, rooms,
    setReady(value) { ready = value },
    block(id) {
      const block = { started: Promise.withResolvers(), continue: Promise.withResolvers() }
      pending.set(id, block)
      return block
    },
  }
}

async function until(read, description, timeout = 6000) {
  const stop = Date.now() + timeout
  while (Date.now() < stop) {
    if (await read()) return
    await delay(20)
  }
  assert.fail(typeof description === 'function' ? description() : description)
}

async function getJson(origin, path, { expected = 200, ...options } = {}) {
  const response = await fetch(origin + path, { signal: AbortSignal.timeout(3000), ...options })
  const content = await response.text()
  assert.equal(response.status, expected, `${options.method || 'GET'} ${path}: ${content}`)
  return expected < 400 ? JSON.parse(content) : content
}

function send(origin, path, body, expected = 200) {
  return getJson(origin, path, {
    expected,
    method: path === saveEndpoint ? 'PUT' : 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify(body),
  })
}

async function availableAsset(origin, backend) {
  const result = await fetch(origin + backend.asset, { signal: AbortSignal.timeout(3000) })
  assert.equal(result.status, 200)
  assert.equal(await result.text(), assetContent(backend.revision))
}

async function startGateway(t, statePath) {
  const port = await unusedPort()
  const gateway = spawn(process.execPath, [gatewayPath, '--state', statePath, '--port', String(port)], {
    env: { ...process.env, TADAZZ_RELEASE_KEY: key },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const exited = once(gateway, 'exit')
  let logs = ''
  gateway.stdout.on('data', (chunk) => { logs += chunk })
  gateway.stderr.on('data', (chunk) => { logs += chunk })
  t.after(async () => {
    if (gateway.exitCode === null && gateway.signalCode === null) gateway.kill()
    await exited
  })
  const origin = `http://${loopback}:${port}`
  await until(async () => {
    if (gateway.exitCode !== null) assert.fail(`gateway stopped early: ${logs}`)
    try {
      await getJson(origin, '/api/health')
      return true
    } catch {
      return false
    }
  }, `gateway readiness: ${logs}`)
  return origin
}

async function observeRoom(t, origin, gameId, slot, sid) {
  const query = new URLSearchParams({
    EIO: '4', transport: 'websocket', qaConnection: randomUUID(), ...(sid ? { sid } : { gameId }),
  })
  const ws = new WebSocket(origin.replace(/^http:/u, 'ws:') + '/ws?' + query)
  const events = []
  const interruptions = []
  ws.addEventListener('message', (event) => events.push(JSON.parse(event.data)))
  ws.addEventListener('close', () => interruptions.push('close'))
  ws.addEventListener('error', (event) => interruptions.push(event.message || 'error'))
  t.after(() => ws.close())
  await until(() => events.length > 0,
    () => `room ${gameId} did not connect to ${slot}, state ${ws.readyState}: ${interruptions}`)
  assert.equal(events[0].slot, slot)
  assert.equal(events[0].gameId, gameId)
  return { ws, events, interruptions, slot, gameId }
}

async function pollRoom(origin, affinity) {
  const parameters = new URLSearchParams({ EIO: '4', transport: 'polling', ...affinity })
  const response = await fetch(origin + '/ws/?' + parameters, { signal: AbortSignal.timeout(3000) })
  assert.equal(response.status, 200)
  const packet = await response.text()
  assert.equal(packet[0], affinity.sid ? '4' : '0')
  return JSON.parse(packet.slice(1))
}

test('release preserves website, authenticated activity and room affinity over two busy promotions and rollback', {
  timeout: 45000,
}, async (t) => {
  const temp = await mkdtemp(join(tmpdir(), 'tadazz-release-qa-'))
  t.after(() => rm(temp, { recursive: true, force: true }))
  const dbPath = join(temp, 'fixture.sqlite')
  const database = createDatabase(dbPath)
  t.after(() => database.close())
  const first = await startBackend(t, { slot: 'blue', revision: '1'.repeat(40), databasePath: dbPath })
  const second = await startBackend(t, { slot: 'green', revision: '2'.repeat(40), databasePath: dbPath })
  const third = await startBackend(t, { slot: 'amber', revision: '3'.repeat(40), databasePath: dbPath })
  const statePath = join(temp, 'routing.json')
  const receiptPath = join(temp, 'qualification.json')
  const initialAssetsPath = join(temp, 'initial-assets.json')

  function readState() {
    return readFile(statePath, 'utf8').then(JSON.parse)
  }

  function operate(action, args = []) {
    return run('python3', [releasePath, action, '--state', statePath, ...args], {
      env: { ...process.env, TADAZZ_RELEASE_KEY: key, TADAZZ_BACKUP_HOST: backupHost },
      timeout: 7500,
    })
  }

  async function promote(candidate, modify = (receipt) => receipt) {
    const state = await readState()
    const receipt = {
      schemaVersion: 1, baseGeneration: state.generation,
      candidate: { id: candidate.slot, revision: candidate.revision, port: candidate.port },
      qualifiedRevisions: Object.values(state.slots).map(({ revision }) => revision),
      proofs: {
        roomContinuity: true, sessionContinuity: true, editorAndSiteDataCompatibility: true,
        compatibleSchema: true, inFlightRequests: true, immutableAssets: true, singletonBackgroundJobs: true,
        privateAndPhoneIngress: true,
      },
      privateIngress: {
        phone: 'room-aware-edge', sip: 'room-aware-edge', privateLookup: 'room-aware-edge',
        privateJoin: 'room-aware-edge', privateCreate: 'room-aware-edge',
      },
      immutableAssets: {
        [candidate.asset]: createHash('sha256').update(assetContent(candidate.revision)).digest('hex'),
      },
      offsiteBackup: {
        location: `ssh://${backupHost}/tadazz/fixture.tar.gz`,
        sha256: 'c'.repeat(64),
        restoreVerified: true,
        baseGeneration: state.generation,
        revision: state.slots[state.defaultSlot].revision,
      },
    }
    await writeFile(receiptPath, JSON.stringify(modify(receipt)), { mode: 0o600 })
    await operate('promote', ['--receipt', receiptPath])
  }

  await writeFile(initialAssetsPath, JSON.stringify({
    [first.asset]: createHash('sha256').update(assetContent(first.revision)).digest('hex'),
  }), { mode: 0o600 })
  await operate('initialize', ['--slot', first.slot, '--revision', first.revision,
    '--port', String(first.port), '--assets', initialAssetsPath])
  const origin = await startGateway(t, statePath)
  let sampling = true
  const sampledSlots = new Set()
  const unavailable = []
  const samples = (async () => {
    while (sampling) {
      try {
        for (const path of ['/', '/api/health']) sampledSlots.add((await getJson(origin, path)).slot)
      } catch (error) {
        unavailable.push(String(error))
      }
      await delay(12)
    }
  })()
  t.after(async () => { sampling = false; await samples })
  const beginRoom = (gameId, inviteCode) => send(origin, '/api/games/create', { gameId, inviteCode }, 201)
  const joinRoom = (inviteCode) => send(origin, '/api/games/join', { inviteCode })
  const checkRoom = (inviteCode) => send(origin, '/api/games/check', { inviteCode })
  const editor = () => getJson(origin, editorEndpoint, { headers: { Cookie: cookie } })
  const session = () => getJson(origin, '/api/auth/session', { headers: { Cookie: cookie } })
  const releaseStatus = () => getJson(origin, '/_tadazz_deploy/status', {
    headers: { 'X-Tadazz-Release-Key': key },
  })
  const ids = { blue: randomUUID(), green: randomUUID(), amber: randomUUID(), rollback: randomUUID() }

  await until(() => sampledSlots.has(first.slot), 'no pre-cutover HTTP samples')
  await getJson(origin, '/_tadazz_deploy/status', { expected: 404 })
  await getJson(origin, '/api/internal/activity-release/rooms', {
    expected: 404, headers: { 'X-Tadazz-Release-Key': key },
  })
  assert.equal((await beginRoom(ids.blue, '153201')).slot, first.slot)
  const oldConnection = await observeRoom(t, origin, ids.blue, first.slot)
  const oldPolling = await pollRoom(origin, { gameId: ids.blue })
  const openedEditor = await editor()
  const unsavedText = 'editor change typed before promotion'
  const saveId = randomUUID()
  const jobId = randomUUID()
  const waitingSave = first.block(saveId)
  const waitingJob = first.block(jobId)
  const oldSave = send(origin, saveEndpoint, { id: saveId, content: unsavedText })
  const oldJob = send(origin, jobEndpoint, { id: jobId })
  oldSave.catch(() => undefined)
  oldJob.catch(() => undefined)
  await Promise.all([waitingSave.started.promise, waitingJob.started.promise])
  assert.equal(openedEditor.slot, first.slot)
  assert.ok((await releaseStatus()).slots[first.slot].requests >= 2)

  const before = await readFile(statePath, 'utf8')
  second.setReady(false)
  await assert.rejects(promote(second))
  second.setReady(true)
  await assert.rejects(promote(second, (receipt) => ({
    ...receipt, proofs: { ...receipt.proofs, compatibleSchema: false },
  })))
  await assert.rejects(promote(second, (receipt) => ({
    ...receipt, offsiteBackup: { ...receipt.offsiteBackup, location: 'file:///var/backups/fixture.tar.gz' },
  })))
  await assert.rejects(promote(second, (receipt) => ({
    ...receipt, privateIngress: { ...receipt.privateIngress, sip: 'direct-to-old-port' },
  })))
  assert.equal(await readFile(statePath, 'utf8'), before)
  assert.equal((await getJson(origin, '/')).slot, first.slot)
  await promote(second)
  await until(() => sampledSlots.has(second.slot), 'second generation did not serve traffic')
  assert.equal(first.rooms.size, 1)
  assert.equal((await beginRoom(ids.green, '153202')).slot, second.slot)
  const middleConnection = await observeRoom(t, origin, ids.green, second.slot)
  assert.equal((await checkRoom('153201')).slot, first.slot)
  assert.equal((await joinRoom('153201')).slot, first.slot)
  for (const path of ['/api/games', '/api/client-access/games/fixture-quiz/launch']) {
    const body = { requestedGameId: ids.blue, mode: 'resume' }
    const result = await send(origin, path + '?gameId=' + ids.blue, body)
    assert.deepEqual(result, { slot: first.slot, room: { gameId: ids.blue, inviteCode: '153201' }, body })
  }
  for (const [path, body] of [
    ['/api/games/pilot-phone', { action: 'join_or_poll', inviteCode: '153201', callId: 'first-dial' }],
    ['/api/games/pilot-phone', { gameId: ids.blue, callId: 'old-room' }],
    ['/api/games/pilot-phone/activity', { code: '153201', callId: 'old-room' }],
  ]) {
    const result = await getJson(origin, path, {
      method: 'POST',
      headers: { 'X-Tada-Pilot-Secret': phoneKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    assert.deepEqual(result, { slot: first.slot, room: { gameId: ids.blue, inviteCode: '153201' }, body })
  }
  await observeRoom(t, origin, ids.blue, first.slot)
  assert.deepEqual(await pollRoom(origin, { sid: oldPolling.sid }), { slot: first.slot, gameId: ids.blue })
  await observeRoom(t, origin, ids.blue, first.slot, oldPolling.sid)
  await availableAsset(origin, first)
  assert.deepEqual(await session(), { account: 'fixture-account', slot: second.slot })

  waitingSave.continue.resolve()
  waitingJob.continue.resolve()
  assert.deepEqual(await oldSave, {
    slot: first.slot, applied: true, draft: { id: 1, text: unsavedText, writes: 1 },
  })
  assert.equal((await oldJob).applied, true)
  assert.equal((await send(origin, saveEndpoint, { id: saveId, content: unsavedText })).applied, false)
  assert.equal((await send(origin, jobEndpoint, { id: jobId })).applied, false)
  assert.equal((await editor()).draft.text, unsavedText)
  assert.equal((await editor()).draft.writes, 1)

  const afterFirst = await readFile(statePath, 'utf8')
  await assert.rejects(promote(third, (receipt) => ({
    ...receipt, offsiteBackup: { ...receipt.offsiteBackup, baseGeneration: 1, revision: first.revision },
  })))
  assert.equal(await readFile(statePath, 'utf8'), afterFirst)
  await promote(third)
  await until(() => sampledSlots.has(third.slot), 'third generation did not serve traffic')
  assert.equal(first.rooms.size, 1)
  assert.equal(second.rooms.size, 1)
  assert.equal((await beginRoom(ids.amber, '153203')).slot, third.slot)
  const newestConnection = await observeRoom(t, origin, ids.amber, third.slot)
  for (const [code, gameId, backend] of [['153201', ids.blue, first], ['153202', ids.green, second]]) {
    assert.equal((await joinRoom(code)).slot, backend.slot)
    await observeRoom(t, origin, gameId, backend.slot)
    await availableAsset(origin, backend)
  }
  assert.deepEqual(await pollRoom(origin, { sid: oldPolling.sid }), { slot: first.slot, gameId: ids.blue })
  const newestTitle = 'second edit on newest backend'
  const newestSaveId = randomUUID()
  const pendingRollbackSave = third.block(newestSaveId)
  const newestSave = send(origin, saveEndpoint, { id: newestSaveId, content: newestTitle })
  newestSave.catch(() => undefined)
  await pendingRollbackSave.started.promise
  assert.ok((await releaseStatus()).slots[third.slot].requests >= 1)

  await operate('rollback')
  await until(async () => (await getJson(origin, '/api/health')).slot === second.slot, 'rollback did not reselect green')
  assert.equal((await beginRoom(ids.rollback, '153204')).slot, second.slot)
  assert.equal((await joinRoom('153203')).slot, third.slot)
  await observeRoom(t, origin, ids.amber, third.slot)
  assert.equal((await editor()).draft.text, unsavedText)
  pendingRollbackSave.continue.resolve()
  assert.equal((await newestSave).slot, third.slot)
  assert.equal((await send(origin, saveEndpoint, { id: newestSaveId, content: newestTitle })).applied, false)
  assert.equal((await editor()).draft.text, newestTitle)
  assert.equal((await editor()).draft.writes, 2)
  await availableAsset(origin, third)

  const persistent = [oldConnection, middleConnection, newestConnection]
  const lastSequences = persistent.map(({ events }) => events.at(-1).sequence)
  await until(() => persistent.every(({ events }, index) => events.at(-1).sequence > lastSequences[index]),
    'live WebSocket stopped delivering events after promotion or rollback')
  for (const stream of persistent) {
    assert.equal(stream.ws.readyState, WebSocket.OPEN)
    assert.deepEqual(stream.interruptions, [])
    assert.ok(stream.events.every((event) => event.slot === stream.slot && event.gameId === stream.gameId))
  }
  assert.equal(database.prepare('SELECT count(*) AS count FROM operations WHERE kind = ?').get('job').count, 1)
  sampling = false
  await samples
  assert.deepEqual(unavailable, [])
  assert.deepEqual([...sampledSlots].sort(), [first.slot, second.slot, third.slot].sort())
  assert.ok((await readdir(temp)).every((name) => !/\.tar(?:\.gz)?$/u.test(name)))
})
