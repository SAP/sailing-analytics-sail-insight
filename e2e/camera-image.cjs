// Writes the picture the emulator's camera shows: the QR code of an invitation to the
// event "Scanned Regatta". The backend's admin organizes it, because the server blocks
// registrations for a while after each new account.
// Usage: camera-image.cjs FILE.png
const { randomUUID } = require('node:crypto')
const { writeFileSync } = require('node:fs')
const { PNG } = require('pngjs')
const QRCode = require('qrcode')

const { E2E_BACKEND_URL: backend, E2E_APP_BACKEND_URL: appBackend } = process.env
const post = async (path, fields, headers) => {
  const response = await fetch(`${backend}${path}`, { method: 'POST', headers, body: new URLSearchParams(fields) })
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`)
  return response.json()
}

const main = async () => {
  const eventName = 'Scanned Regatta'
  const secret = randomUUID()
  const { access_token: token } = await post('/security/api/restsecurity/access_token', { username: 'admin', password: 'admin' })
  const { eventid } = await post('/sailingserver/api/v1/events/createEvent', {
    secret, eventName, venuename: 'Kiel', baseurl: appBackend,
    startdate: new Date().toISOString(), enddate: new Date(Date.now() + 86400000).toISOString(),
    ispublic: false, competitorRegistrationType: 'OPEN_UNMODERATED', createleaderboardgroup: true,
    createregatta: true, numberofraces: 3, rankingMetric: 'ONE_DESIGN', boatclassname: 'Laser 2',
  }, { Authorization: `Bearer ${token}` })
  const link = `${appBackend}/tracking/checkin?event_id=${eventid}&leaderboard_name=${encodeURIComponent(eventName)}&secret=${secret}`
  // The app shows the picture's middle height, but only 9-47% of its width.
  const code = PNG.sync.read(await QRCode.toBuffer(link, { width: 320 }))
  const picture = new PNG({ width: 960, height: 960 })
  picture.data.fill(255)
  PNG.bitblt(code, picture, 0, 0, code.width, code.height, 270 - (code.width >> 1), 480 - (code.height >> 1))
  writeFileSync(process.argv[2], PNG.sync.write(picture))
}

main().catch((error) => { console.error(error.message); process.exitCode = 1 })
