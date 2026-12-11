// The control socket is in a private run directory. Only the supervisor can
// signal its own child; clients never read or signal a PID from disk.
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')

const [action, dir, command, ...args] = process.argv.slice(2)
const childCwd = process.cwd()
process.chdir(dir)
// A relative socket path avoids the UNIX path-length limit on long checkouts.
const socket = './control.sock'

if (action === 'serve') {
  let child, live = false, stopping = false, escalation
  const server = net.createServer({ allowHalfOpen: true }, peer => {
    let request = ''
    peer.on('error', () => {})
    peer.setTimeout(1000, () => peer.destroy())
    peer.on('data', data => { request += data; if (request.length > 6) peer.destroy() })
    peer.on('end', () => {
      if (request === 'stop') stop()
      peer.end(request === 'stop' || (request === 'status' && live && !stopping) ? 'ok' : 'no')
    })
  })
  function stop() {
    if (stopping) return
    stopping = true
    if (live) signalChild()
  }
  function signalChild() {
    child.kill('SIGTERM')
    escalation = setTimeout(() => { if (live) child.kill('SIGKILL') }, 3000)
  }
  function finished() {
    live = false
    clearTimeout(escalation)
    fs.writeFileSync('exited', '')
    server.close()
  }
  server.listen(socket, () => {
    child = spawn(command, args, { cwd: childCwd, stdio: ['ignore', 'inherit', 'inherit'] })
    child.once('spawn', () => { live = true; if (stopping) signalChild() })
    child.once('exit', finished)
    child.on('error', error => {
      console.error(error)
      if (child.pid === undefined) finished() // Spawn failure, not a failed signal.
    })
  })
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
} else if (action === 'status' || action === 'stop') {
  const peer = net.createConnection(socket, () => peer.end(action))
  peer.setTimeout(1000, () => peer.destroy())
  peer.on('error', () => {})
  let reply = ''
  peer.on('data', data => { reply += data })
  peer.on('close', () => { process.exitCode = reply === 'ok' ? 0 : 1 })
} else {
  process.exitCode = 2
}
