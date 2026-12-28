#!/usr/bin/env node
// Server side of the two-device regatta E2E (e2e/regatta.sh).
//   invite                reads a screenshot of the organizer's QR code and prints its invitation as a deep link
//   verify  REGATTA_NAME  waits until the server ranks both boats in R1 as expected and prints a summary
//   sail    SERIAL:SPEED  [SERIAL:SPEED ...]  moves each emulator's GPS along the R1 course in real time
//   hold    SERIAL [SERIAL ...]   keeps the emulators' GPS south of the start line (until killed)
// Uses the organizer's own account (the E2E run's account) and public REST endpoints only.

const base = (process.env.E2E_BACKEND_URL || 'http://127.0.0.1:8888').replace(/\/$/, '')
const scheme = 'orgsailyachtresearchsailinsight'

const call = async (path, { token, method = 'GET', form } = {}) => {
  const headers = {}
  let body
  if (token) headers.Authorization = `Bearer ${token}`
  if (form) { headers['Content-Type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString() }
  const response = await fetch(`${base}${path}`, { method, headers, body, redirect: 'error' })
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path}: HTTP ${response.status} ${text.slice(0, 200)}`)
  return text ? JSON.parse(text) : undefined
}

const login = async () => {
  const { access_token: token } = await call('/security/api/restsecurity/access_token', {
    method: 'POST', form: { username: process.env.E2E_USERNAME, password: process.env.E2E_PASSWORD },
  })
  return token
}

// The link in the QR code goes through the Branch web page; the app's URL scheme opens the
// installed dev app directly.
const inviteLink = (screenshot) => {
  const { data, width, height } = require('pngjs').PNG.sync.read(screenshot)
  const code = require('jsqr')(new Uint8ClampedArray(data), width, height)
  if (!code) throw new Error("The organizer's screen shows no readable QR code")
  return `${scheme}://open?checkinUrl=${encodeURIComponent(new URL(code.data).searchParams.get('checkinUrl'))}`
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

const leaderboard = (token, name) =>
  call(`/sailingserver/api/v2/leaderboards/${encodeURIComponent(name)}?raceDetails=ALL`, { token })

// Exactly the two boats, both finished R1, the organizer's (faster) one first.
const verify = async (token, name, { timeoutMs = 300000 } = {}) => {
  const deadline = Date.now() + timeoutMs
  let summary
  while (Date.now() < deadline) {
    const board = await leaderboard(token, name)
    summary = (board.competitors || []).map(c => {
      const r1 = (c.columns || {}).R1 || {}
      return {
        name: c.name, sailId: c.sailID, rank: r1.rank, trackedRank: r1.trackedRank,
        points: r1.totalPoints, finished: r1.finished, data: r1.data,
      }
    })
    const result = summary.filter(c => c.finished).map(c => `${c.rank ?? c.trackedRank}. ${c.name} ${c.sailId}`).sort().join(', ')
    if (summary.length === 2 && result === '1. Organizer Boat GER 1, 2. Guest Boat DEN 2') return { race: 'R1', competitors: summary }
    await sleep(5000)
  }
  throw new Error(`R1 was not scored as expected in time: ${JSON.stringify(summary)}`)
}

// --- simulated sailing ----------------------------------------------------
// R1: from south of the start line (54.348 N) up to the windward mark W
// (54.356 N, 10.1515 E), round it and back across the line.
// Boats start and finish side by side (offset) but round W the same way: west of
// it going up, across its north side, east of it going down.
const course = (offset) => [
  [54.3460, 10.1505 + offset], [54.3500, 10.1512], [54.3565, 10.1512],
  [54.3566, 10.1520], [54.3500, 10.1518], [54.3460, 10.1518 + offset],
]
const metersBetween = ([lat1, lon1], [lat2, lon2]) => {
  const rad = Math.PI / 180
  const x = (lon2 - lon1) * rad * Math.cos(((lat1 + lat2) / 2) * rad)
  return Math.hypot(x, (lat2 - lat1) * rad) * 6371000
}

// The emulator console (localhost:<even port>) sets the device's own GPS, which the
// tracking library uses. Its greeting names the auth token file.
const consoleFor = async (serial) => {
  const net = require('net')
  const fs = require('fs')
  require('node:child_process').execFileSync(require('node:path').join(__dirname, 'check-owner.sh'), ['device', serial])
  const port = Number(String(serial).replace(/^emulator-/, ''))
  if (!Number.isInteger(port)) throw new Error(`Not an emulator serial: ${serial}`)
  const socket = net.connect(port, '127.0.0.1')
  let buffer = ''
  socket.on('data', (data) => { buffer += data.toString() })
  await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('error', reject) })
  for (let i = 0; i < 50 && !/OK\r?\n/.test(buffer); i++) await sleep(100)
  const tokenFile = (buffer.match(/'([^']*emulator_console_auth_token)'/) || [])[1]
  if (tokenFile) socket.write(`auth ${fs.readFileSync(tokenFile, 'utf8').trim()}\r\n`)
  return {
    fix: ([lat, lon], knots) => socket.write(`geo fix ${lon.toFixed(6)} ${lat.toFixed(6)} 0 8 ${knots.toFixed(1)}\r\n`),
    close: () => socket.end('quit\r\n'),
  }
}

const sailBoat = async (serial, speed, offset) => {
  const emulator = await consoleFor(serial)
  const points = course(offset)
  const knots = speed * 1.943844
  for (let i = 0; i < points.length - 1; i++) {
    const [from, to] = [points[i], points[i + 1]]
    const steps = Math.max(1, Math.round(metersBetween(from, to) / speed))
    for (let step = 0; step < steps; step++) {
      const t = step / steps
      emulator.fix([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t], knots)
      await sleep(1000)
    }
  }
  // Stay a little beyond the finish so the last fixes are uploaded.
  for (let i = 0; i < 20; i++) { emulator.fix(points[points.length - 1], 0); await sleep(1000) }
  emulator.close()
}

const main = async () => {
  const [command, name, ...more] = process.argv.slice(2)
  if (command === 'invite') return console.log(inviteLink(require('node:fs').readFileSync(0)))
  if (!name) throw new Error('Usage: regatta.cjs invite | verify REGATTA_NAME | sail SERIAL:SPEED...')
  if (command === 'hold') {
    // Before tracking starts the device must already be near the course: the tracking
    // library rejects later fixes as a "teleport" from the emulator's default location.
    const consoles = await Promise.all([name, ...more].map(consoleFor))
    for (;;) {
      consoles.forEach((emulator, i) => emulator.fix(course(i * 0.0006)[0], 0))
      await sleep(2000)
    }
  }
  if (command === 'sail') {
    await Promise.all([name, ...more].map((arg, i) => {
      const [serial, speed] = arg.split(':')
      return sailBoat(serial, Number(speed), i * 0.0006)
    }))
    return
  }
  require('node:child_process').execFileSync(require('node:path').join(__dirname, 'check-owner.sh'), ['backend'])
  const token = await login()
  if (command === 'verify') console.log(JSON.stringify(await verify(token, name), null, 2))
  else throw new Error(`Unknown command ${command}`)
}

main().catch((error) => { console.error(`[e2e] regatta: ${error.message}`); process.exit(1) })
