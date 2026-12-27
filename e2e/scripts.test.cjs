// Shell regression tests: no SDK, servers, downloads or emulator required.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync, spawnSync, spawn } = require('node:child_process')
const { once } = require('node:events')
const { test } = require('node:test')

// Minimal ZIP fixture: aapt metadata is mocked, but the file list is read
// from the actual archive (including wrong-architecture and misleading paths).
function makeApk(root, output, entries) {
  const contents = fs.mkdtempSync(path.join(root, 'apk-contents-'))
  for (const entry of entries) {
    fs.mkdirSync(path.dirname(path.join(contents, entry)), { recursive: true })
    fs.writeFileSync(path.join(contents, entry), 'APK fixture')
  }
  execFileSync('zip', ['-q', output, ...entries], { cwd: contents })
}

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sail-e2e-shell-'))
  const cleanup = []
  t.after(() => {
    try { for (const fn of cleanup) fn() } finally { fs.rmSync(root, { recursive: true, force: true }) }
  })
  const e2e = path.join(root, 'e2e'), bin = path.join(root, 'bin')
  fs.mkdirSync(e2e); fs.mkdirSync(bin)
  for (const file of ['lib.sh', 'owner.sh', 'owned-process.cjs', 'check-owner.sh', 'android.sh', 'cleanup.sh', 'start-emulator.sh', 'run-on-device.sh', 'backend.sh', 'regatta.sh', 'regatta.cjs', 'provision-backend.cjs', 'build-app.sh']) {
    fs.copyFileSync(path.join(__dirname, file), path.join(e2e, file))
    fs.chmodSync(path.join(e2e, file), 0o755)
  }
  const env = { ...process.env }
  for (const key of Object.keys(env)) {
    if (/^(E2E_|ANDROID_|ADB_|MAESTRO_|DOCKER_)/.test(key)) delete env[key]
  }
  Object.assign(env, { PATH: `${bin}:${process.env.PATH}`, HOME: root,
    E2E_WORK_DIR: path.join(root, 'work'), E2E_ARTIFACTS_DIR: path.join(root, 'artifacts'),
    CALLS: path.join(root, 'calls'), DEVICES: path.join(root, 'devices') })
  fs.writeFileSync(env.DEVICES, '')
  env.ANDROID_HOME = path.join(root, 'sdk')
  env.JAVA_HOME = path.join(root, 'java')
  const buildTools = path.join(env.ANDROID_HOME, 'build-tools', '36.0.0')
  fs.mkdirSync(buildTools, { recursive: true })
  const executable = (file, body) => fs.writeFileSync(file, `#!/usr/bin/env bash\nset -eu\n${body}\n`, { mode: 0o755 })
  const mock = (name, body) => executable(path.join(bin, name), body)
  const script = (name, body) => executable(path.join(e2e, name), body)
  executable(path.join(buildTools, 'aapt'), `echo "aapt $*" >>"$CALLS"
if [[ "$1" == list ]]; then exec unzip -Z1 "$2"; fi
printf "package: name='%s' versionCode='1'\\n" "\${BAD_APK_ID:-org.sailyachtresearch.sailinsight}"`)
  mock('ps', 'echo ps >>"$CALLS"; echo "Operation not permitted" >&2; exit 1')
  mock('adb', `printf 'adb serial=%s %s\\n' "\${ANDROID_SERIAL:-}" "$*" >>"$CALLS"
if [[ "\${1:-}" == devices ]]; then printf 'List of devices attached\\n'; cat "$DEVICES"; exit; fi
serial="\${ANDROID_SERIAL:-}"; if [[ "\${1:-}" == -s ]]; then serial="$2"; shift 2; fi
case "\${1:-}" in
get-state) awk -v serial="$serial" '$1==serial && $2=="device" {print "device";found=1} END {exit !found}' "$DEVICES" ;;
shell)
  if [[ "\${2:-}" == pm && "\${3:-}" == path ]]; then
    [[ "\${NO_INSTALLED_APP:-0}" == 0 ]] && echo "package:/data/app/base.apk"
    exit
  fi
  case "\${3:-}" in
    ro.boot.qemu.avd_name)
      if [[ -f "$DEVICES.avd" ]]; then read -r default_name <"$DEVICES.avd"; else default_name=wrong; fi
      echo "\${FAKE_AVD_NAME:-$default_name}" ;;
    sys.boot_completed) echo 1 ;; ro.product.cpu.abi) echo x86_64 ;; ro.build.version.sdk) echo 36 ;; esac ;;
esac`)
  mock('docker', `printf 'docker %s context=%s host=%s\\n' "$*" "\${DOCKER_CONTEXT:-}" "\${DOCKER_HOST:-}" >>"$CALLS"
case "$*" in *" port sailing-analytics 8888") echo 127.0.0.1:8888 ;; *" ps -q sailing-analytics") printf '%s\\n' "\${FAKE_CONTAINER:-0123456789ab}" ;; *"context show"*) echo default ;; *"context inspect"*) echo "\${CONTEXT_ENDPOINT:-unix:///var/run/docker.sock}" ;; esac`)
  mock('curl', 'printf "curl %s\\n" "$*" >>"$CALLS"; exit "${CURL_STATUS:-0}"')
  mock('maestro', 'printf "maestro %s\\n" "$*" >>"$CALLS"; exit "${MAESTRO_STATUS:-0}"')
  for (const name of ['install-maestro.sh', 'start-metro.sh', 'prepare.sh']) script(name, `printf '${name} %s\\n' "$*" >>"$CALLS"`)
  const run = (body, extra = {}) => spawnSync('bash', ['-c', body], { cwd: root, env: { ...env, ...extra }, encoding: 'utf8', timeout: 8000 })
  return { root, e2e, env, run, mock, script, executable, cleanup, source: `source '${e2e}/lib.sh'`,
    calls: () => fs.existsSync(env.CALLS) ? fs.readFileSync(env.CALLS, 'utf8') : '',
    devices: value => fs.writeFileSync(env.DEVICES, value) }
}
const ok = result => assert.equal(result.status, 0, result.stderr || result.stdout || String(result.error))

for (const [url, port] of [['http://127.0.0.1:8888', '8888'], ['http://localhost:9999/', '9999'], ['http://localhost', '80']]) {
  test(`backend URL exports host port and app alias: ${url}`, t => {
    const f = fixture(t), result = f.run(`${f.source}; printf '%s %s' "$E2E_BACKEND_PORT" "$E2E_APP_BACKEND_URL"`, { E2E_BACKEND_URL: url })
    ok(result); assert.equal(result.stdout, `${port} http://10.0.2.2:${port}`)
  })
}
for (const url of ['https://localhost:8888', 'http://10.0.2.2:8888', 'http://example.com', 'http://localhost.evil', 'http://user:pass@localhost', 'http://localhost/api', 'http://localhost?x=1', 'http://localhost#x', 'http://localhost:0', 'http://localhost:65536']) {
  test(`rejects unsupported backend URL: ${url}`, t => assert.equal(fixture(t).run(`source e2e/lib.sh`, { E2E_BACKEND_URL: url }).status, 1))
}
test('device wait is bounded', t => {
  const f = fixture(t), start = Date.now()
  assert.equal(f.run(`${f.source}; wait_android_device 1`, { E2E_ANDROID_SERIAL: 'missing' }).status, 1)
  assert.ok(Date.now() - start < 3000); assert.doesNotMatch(f.calls(), /wait-for-device/)
})
test('stuck commands are terminated at their deadline', t => {
  const f = fixture(t), start = Date.now()
  assert.equal(f.run(`${f.source}; run_with_timeout 1 sleep 30`).status, 124)
  assert.ok(Date.now() - start < 3000)
})
test('HTTP wait counts request time and bounds curl', t => {
  const f = fixture(t); f.mock('curl', 'printf "%s\\n" "$*" >>"$CALLS"; sleep 1; exit 1')
  const start = Date.now(); assert.equal(f.run(`${f.source}; wait_http http://localhost 2`).status, 1)
  assert.ok(Date.now() - start < 3500); assert.match(f.calls(), /--connect-timeout [12] --max-time [12]/)
})
const token = '0123456789abcdef01234567'
function runReceipt(f) {
  fs.mkdirSync(f.env.E2E_WORK_DIR, { recursive: true })
  fs.writeFileSync(path.join(f.env.E2E_WORK_DIR, 'run.owner'), token)
  fs.writeFileSync(path.join(f.env.E2E_WORK_DIR, 'backend.url'), 'http://127.0.0.1:8888')
  fs.writeFileSync(path.join(f.env.E2E_WORK_DIR, 'backend.owner'), '0123456789ab')
  fs.writeFileSync(path.join(f.env.E2E_WORK_DIR, 'docker.endpoint'), 'unix:///var/run/docker.sock')
  return { E2E_RUN_TOKEN: token, E2E_COMPOSE_PROJECT: 'sail-e2e-' + token, E2E_BACKEND_SERVER_NAME: 'sail-e2e-' + token }
}
async function ownerFixture(t) {
  const f = fixture(t), env = runReceipt(f), serial = 'emulator-5556', name = 'sail-' + token + '-a'
  const dir = path.join(f.env.E2E_WORK_DIR, 'avd')
  fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, name + '.ini'), '')
  fs.writeFileSync(path.join(f.env.E2E_WORK_DIR, serial + '.owner'), 'a\n')
  f.cleanup.push(() => ok(f.run(`${f.source}; stop_owned_process emulator-a`, env)))
  ok(f.run(`${f.source}; start_owned_process emulator-a "$E2E_ARTIFACTS_DIR/emulator.log" node -e 'setInterval(()=>{},1000)'`, env))
  const apk = path.join(f.env.E2E_WORK_DIR, 'sail-insight-e2e.apk'); makeApk(f.root, apk, ['lib/x86_64/libreactnative.so'])
  f.devices(serial + '\tdevice\nusb\tdevice\n')
  Object.assign(env, { E2E_ANDROID_SERIAL: serial, E2E_ANDROID_ABI: 'x86_64', FAKE_AVD_NAME: name })
  return { f, env, name }
}
for (const extra of [{ E2E_ANDROID_SERIAL: 'usb' }, { E2E_ANDROID_SERIAL: 'emulator-5554' }, { FAKE_AVD_NAME: 'personal-avd' },
  { E2E_BACKEND_URL: 'http://localhost:9999' }, { FAKE_CONTAINER: 'abcdef012345' }, { E2E_MAESTRO_ADB_HOST: 'other-host' }, { E2E_APP_ID: 'personal.app' }, { BAD_APK_ID: 'personal.app' }]) {
  test('refuses foreign target before device mutation: ' + JSON.stringify(extra), async t => {
    const { f, env } = await ownerFixture(t)
    assert.notEqual(f.run('e2e/run-on-device.sh one.yaml', { ...env, ...extra }).status, 0)
    assert.doesNotMatch(f.calls(), /reverse tcp:| install | uninstall |logcat -c|maestro .*test /)
  })
}
test('uses only the run-owned emulator on a multi-device host; propagates Maestro status', async t => {
  const { f, env } = await ownerFixture(t)
  ok(f.run('e2e/run-on-device.sh one.yaml', env))
  assert.match(f.calls(), /maestro --device emulator-5556 test /)
  assert.match(f.calls(), /-s emulator-5556 install -r/)
  assert.match(f.calls(), /-s emulator-5556 reverse tcp:8081 tcp:8081/)
  // The backend is not tunnelled: airplane mode must cut it like real networking.
  assert.doesNotMatch(f.calls(), /reverse tcp:8888/)
  assert.doesNotMatch(f.calls(), /uninstall|logcat -c|sail-insight-logs/)
  assert.equal(f.run('e2e/run-on-device.sh one.yaml', { ...env, MAESTRO_STATUS: '7' }).status, 7)
})
test('unowned backend is never started, granted a role, or torn down', t => {
  const f = fixture(t)
  assert.notEqual(f.run('e2e/backend.sh start', { E2E_USE_EXISTING_BACKEND: '1' }).status, 0)
  assert.notEqual(f.run('node e2e/provision-backend.cjs').status, 0)
  assert.notEqual(f.run('e2e/backend.sh stop').status, 0)
  assert.doesNotMatch(f.calls(), / up | down|fetch|curl|docker /)
})
test('refuses an existing Compose project before doing anything destructive', t => {
  const f = fixture(t), env = runReceipt(f)
  f.mock('docker', 'echo "docker $*" >>"$CALLS"; case "$*" in *"context show"*) echo default ;; *"context inspect"*) echo unix:///var/run/docker.sock ;; *"container ls"*) echo 0123456789ab ;; esac')
  assert.notEqual(f.run('e2e/backend.sh start', env).status, 0)
  assert.doesNotMatch(f.calls(), / down| up |curl |provision/)
})
test('launcher never accepts real devices, inherited flow lists or pre-existing services', t => {
  const f = fixture(t)
  for (const extra of [{ ANDROID_SERIAL: 'usb' }, { E2E_REGATTA_SERIAL_B: 'usb' }, { E2E_FLOWS: 'one.yaml' },
    { E2E_ALLOW_EXISTING_METRO: '1' }, { E2E_USE_EXISTING_BACKEND: '1' }]) {
    assert.equal(f.run('e2e/android.sh', extra).status, 2)
  }
  assert.equal(f.calls(), '')
})
test('every area gets its own phone, the regatta two; only the first uses a fixed port', t => {
  const f = fixture(t)
  f.script('start-emulator.sh', 'echo "slot=$1 server=$ANDROID_ADB_SERVER_PORT console=${E2E_EMULATOR_PORT:-}" >>"$CALLS"; [[ "$1" != z ]]')
  const env = { ...f.env, E2E_ADB_SERVER_PORT: '27247', E2E_EMULATOR_PORT: '5556', E2E_ANDROID_ABI: 'x86_64' }; delete env.E2E_WORK_DIR
  assert.equal(spawnSync('bash', ['e2e/android.sh', 'course', 'regatta'], { cwd: f.root, env, timeout: 8000 }).status, 1)
  assert.deepEqual(f.calls().match(/^slot=.*$/mg).sort(), ['slot=a server=27247 console=5556', 'slot=b server=27247 console=', 'slot=z server=27247 console='])
  assert.doesNotMatch(f.calls(), /maestro .*test /)
})
test('refuses unknown areas', t => {
  const f = fixture(t)
  for (const args of ['nothing', 'course nothing', 'flows']) assert.equal(f.run('e2e/android.sh ' + args).status, 2)
  assert.equal(f.calls(), '')
})
test('the uploaded report contains neither links nor the password', async t => {
  const { f, env } = await ownerFixture(t)
  f.mock('maestro', `while [[ "$1" != --output ]]; do shift; done
echo "<failure>app://open?checkinUrl=http%3A%2F%2Fx%3Fsecret%3Dabc is not $E2E_PASSWORD</failure>" >"$2"`)
  ok(f.run('e2e/run-on-device.sh one.yaml', { ...env, E2E_PASSWORD: 'E2e-1$!Aa9' }))
  assert.equal(fs.readFileSync(path.join(f.env.E2E_ARTIFACTS_DIR, 'maestro-junit.xml'), 'utf8'), '<failure>(link) is not (password)</failure>\n')
})
test('no inherited cleanup receipt can terminate an unrelated live PID', async t => {
  const { f, env } = await ownerFixture(t)
  fs.writeFileSync(path.join(f.env.E2E_WORK_DIR, 'metro.pid'), String(process.pid))
  fs.writeFileSync(path.join(f.env.E2E_WORK_DIR, 'emulator-b.pid'), String(process.pid))
  ok(f.run('e2e/cleanup.sh', env)); assert.doesNotMatch(f.calls(), /emu kill| down|^ps$/m)
  assert.ok(fs.existsSync(path.join(f.env.E2E_WORK_DIR, 'process-emulator-a', 'exited')))
})
for (const [signal, status] of [['SIGTERM', 143], ['SIGINT', 130]]) test('wrapper cleans up on ' + signal, async t => {
  const f = fixture(t), ready = path.join(f.root, 'ready')
  f.script('prepare.sh', `touch '${ready}'; sleep 0.4`); f.script('cleanup.sh', 'echo cleanup >>"$CALLS"')
  const env = { ...f.env }; delete env.E2E_WORK_DIR
  const child = spawn(path.join(f.e2e, 'android.sh'), [], { env, stdio: 'ignore' })
  t.after(() => child.kill('SIGKILL')); const exited = once(child, 'exit')
  for (let i = 0; i < 100 && !fs.existsSync(ready); i++) await new Promise(resolve => setTimeout(resolve, 20))
  assert.ok(fs.existsSync(ready)); child.kill(signal); assert.equal((await exited)[0], status)
  assert.equal((f.calls().match(/cleanup\n/g) || []).length, 1)
})
test('Docker guard refuses an ambiguous or remote target before Compose', t => {
  const f = fixture(t), env = runReceipt(f)
  assert.notEqual(f.run('e2e/backend.sh start', { ...env, DOCKER_CONTEXT: 'remote', DOCKER_HOST: 'unix:///var/run/docker.sock' }).status, 0)
  assert.equal(f.calls(), '')
  assert.notEqual(f.run('e2e/backend.sh start', { ...env, DOCKER_CONTEXT: 'remote', CONTEXT_ENDPOINT: 'ssh://other-machine' }).status, 0)
  assert.match(f.calls(), /context inspect .*remote/)
  assert.doesNotMatch(f.calls(), /--host|compose| down| up /)
})
test('Docker cleanup uses the original socket even if ambient context and host changed', t => {
  const f = fixture(t), env = runReceipt(f)
  fs.writeFileSync(path.join(f.env.E2E_WORK_DIR, 'compose-started'), token)
  ok(f.run('e2e/backend.sh stop', { ...env, DOCKER_HOST: 'ssh://wrong', DOCKER_CONTEXT: 'remote' }))
  assert.match(f.calls(), /docker --host unix:\/\/\/var\/run\/docker.sock compose .* down -v context= host=/)
  assert.doesNotMatch(f.calls(), /ssh:|context=remote/)
})
test('no installed expected package means no Maestro invocation', async t => {
  const { f, env } = await ownerFixture(t)
  assert.notEqual(f.run('e2e/run-on-device.sh one.yaml', { ...env, NO_INSTALLED_APP: '1' }).status, 0)
  assert.doesNotMatch(f.calls(), /maestro .*test /)
})
test('build refuses stale APK in ordinary Gradle output; accepts only new exact devDebug output', t => {
  const f = fixture(t), env = runReceipt(f)
  f.mock('corepack', ':')
  fs.writeFileSync(path.join(f.e2e, 'verify-babel-e2e-url.cjs'), '')
  const android = path.join(f.root, 'android')
  const stale = path.join(android, 'app/build/outputs/apk/dev/debug')
  fs.mkdirSync(stale, { recursive: true }); fs.writeFileSync(path.join(stale, 'app-dev-debug.apk'), 'stale APK')
  const fresh = path.join(f.root, 'new.apk')
  makeApk(f.root, fresh, ['lib/x86_64/libreactnative.so'])
  const wrapper = path.join(android, 'gradlew')
  fs.writeFileSync(wrapper, `#!/usr/bin/env bash
set -eu
for arg; do case "$arg" in
-PsailE2EAppBuildDir=*) build="\${arg#*=}" ;;
-PreactNativeArchitectures=*) abi="\${arg#*=}" ;;
esac; done
printf 'gradle abi=%s\\n' "$abi" >>"$CALLS"
test -d "$build"
if [[ "\${MAKE_APK:-0}" == 1 ]]; then
  mkdir -p "$build/outputs/apk/dev/debug"
  cp "$FIXTURE_APK" "$build/outputs/apk/dev/debug/app-dev-debug.apk"
fi
`, { mode: 0o755 })
  const apk = path.join(f.env.E2E_WORK_DIR, 'sail-insight-e2e.apk')
  assert.notEqual(f.run('e2e/build-app.sh', env).status, 0)
  assert.ok(!fs.existsSync(apk))
  ok(f.run('e2e/build-app.sh', { ...env, E2E_ANDROID_ABI: 'x86_64', FIXTURE_APK: fresh, MAKE_APK: '1' }))
  assert.deepEqual(fs.readFileSync(apk), fs.readFileSync(fresh))
  assert.match(f.calls(), /gradle abi=x86_64/)
})
for (const abi of ['arm64-v8a', 'x86_64']) {
  test('APK archive verifies exact native library directory for ' + abi, t => {
    const f = fixture(t), env = runReceipt(f)
    const apk = path.join(f.env.E2E_WORK_DIR, 'sail-insight-e2e.apk')
    const other = abi === 'x86_64' ? 'arm64-v8a' : 'x86_64'
    const verify = `${f.source}; verify_apk "$E2E_APK"`
    makeApk(f.root, apk, [`lib/${other}/libreactnative.so`, `assets/lib/${abi}/libfake.so`, `lib/${abi}/manifest.txt`])
    const wrong = f.run(verify, { ...env, E2E_ANDROID_ABI: abi })
    assert.notEqual(wrong.status, 0)
    assert.match(wrong.stderr, /no native libraries/)
    makeApk(f.root, apk, [`lib/${abi}/libreactnative.so`])
    ok(f.run(verify, { ...env, E2E_ANDROID_ABI: abi }))
  })
}
test('device runner rejects mismatched APK ABI before installation or Maestro', async t => {
  const { f, env } = await ownerFixture(t)
  const result = f.run('e2e/run-on-device.sh one.yaml', { ...env, E2E_ANDROID_ABI: 'arm64-v8a' })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /no native libraries for arm64-v8a/)
  assert.doesNotMatch(f.calls(), /reverse tcp:| install |maestro .*test /)
})
test('E2E build rejects combined, ARMv7, and unknown ABIs before dispatching Gradle', t => {
  const f = fixture(t), env = runReceipt(f)
  f.mock('corepack', 'echo corepack >>"$CALLS"')
  for (const abi of ['arm64-v8a,x86_64', 'armeabi-v7a', 'unknown']) {
    const result = f.run('e2e/build-app.sh', { ...env, E2E_ANDROID_ABI: abi })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /must be arm64-v8a or x86_64/)
  }
  assert.equal(f.calls(), '')
})

for (const [extra, expected] of [
  [{}, '5037'],
  [{ ANDROID_ADB_SERVER_PORT: '27247' }, '27247'],
  [{ E2E_ADB_SERVER_PORT: '27247', ANDROID_ADB_SERVER_PORT: '5037' }, '27247'],
]) {
  test('ADB server port is validated and inherited: ' + JSON.stringify(extra), t => {
    const f = fixture(t), env = runReceipt(f)
    const result = f.run(`${f.source}; require_run; bash -c 'printf "%s" "$ANDROID_ADB_SERVER_PORT"'`, { ...env, ...extra })
    ok(result); assert.equal(result.stdout, expected)
  })
}
for (const value of ['0', '65536', 'abc', '27247; echo bad']) {
  test('rejects invalid local ADB port: ' + value, t => {
    const f = fixture(t)
    assert.notEqual(f.run(f.source, { E2E_ADB_SERVER_PORT: value }).status, 0)
    assert.equal(f.calls(), '')
  })
}
for (const extra of [{ ADB_SERVER_SOCKET: 'tcp:elsewhere:27247' }, { ANDROID_ADB_SERVER_ADDRESS: 'elsewhere' }, { E2E_MAESTRO_ADB_PORT: '27247' }]) {
  test('custom local server does not allow external targets: ' + JSON.stringify(extra), async t => {
    const { f, env } = await ownerFixture(t)
    assert.notEqual(f.run('e2e/run-on-device.sh one.yaml', { ...env, E2E_ADB_SERVER_PORT: '27247', ...extra }).status, 0)
    assert.doesNotMatch(f.calls(), /reverse tcp:| install |maestro .*test /)
  })
}
function maestroKey(dir) {
  fs.mkdirSync(path.join(dir, '.android'), { recursive: true })
  fs.writeFileSync(path.join(dir, '.android/adbkey'), 'fixture key')
  return dir
}
test('custom ADB server without a Maestro ADB key fails before Maestro instead of waiting for authorization', async t => {
  const { f, env } = await ownerFixture(t)
  const result = f.run('e2e/run-on-device.sh one.yaml', { ...env, E2E_ADB_SERVER_PORT: '27247' })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /needs .*adbkey/)
  assert.doesNotMatch(f.calls(), /maestro .*test /)
})
test('custom ADB server uses the owned emulator direct endpoint for Maestro', async t => {
  const { f, env } = await ownerFixture(t)
  maestroKey(path.join(f.env.E2E_WORK_DIR, 'maestro-home'))
  // Log the environment seen by the real shell entry point, not just its args.
  const adb = fs.readFileSync(path.join(f.root, 'bin/adb'), 'utf8')
  fs.writeFileSync(path.join(f.root, 'bin/adb'), adb.replace('set -eu', 'set -eu\necho "server=$ANDROID_ADB_SERVER_PORT" >>"$CALLS"'))
  const result = f.run('e2e/run-on-device.sh one.yaml', { ...env, E2E_ADB_SERVER_PORT: '27247' })
  ok(result)
  assert.match(f.calls(), /server=27247/)
  assert.doesNotMatch(f.calls(), /server=5037/)
  assert.match(f.calls(), /maestro --platform android --host 127.0.0.1 --port 5557 test /)
  assert.doesNotMatch(f.calls(), /maestro .*--port (27247|5037) /)
  assert.equal(f.run('e2e/run-on-device.sh one.yaml', { ...env, E2E_ADB_SERVER_PORT: '27247', MAESTRO_STATUS: '7' }).status, 7)
})
test('custom ADB server still rejects a foreign emulator', async t => {
  const { f, env } = await ownerFixture(t)
  assert.notEqual(f.run('e2e/run-on-device.sh one.yaml', { ...env, E2E_ADB_SERVER_PORT: '27247', FAKE_AVD_NAME: 'personal-avd' }).status, 0)
  assert.doesNotMatch(f.calls(), /reverse tcp:| install |maestro .*test /)
})
test('a run with ps denied launches, verifies, installs on and cleans up only its own AVD', t => {
  const f = fixture(t), sdk = f.env.ANDROID_HOME
  for (const file of ['platform-tools/adb', 'platforms/android-36/android.jar', 'system-images/android-36/google_apis_playstore/x86_64/package.xml']) {
    const target = path.join(sdk, file)
    fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, '')
  }
  fs.mkdirSync(path.join(sdk, 'emulator'))
  f.mock('avdmanager', '[[ "$3" == --name ]]; touch "$ANDROID_AVD_HOME/$4.ini"')
  f.executable(path.join(sdk, 'emulator/emulator'), `
while [[ "$1" != -avd ]]; do shift; done
printf '%s\\n' "$2" >"$DEVICES.avd"
printf 'emulator-%s\\tdevice\\n' "$4" >>"$DEVICES"
trap 'echo owned-emulator-stopped >>"$CALLS"; exit 0' TERM
while true; do sleep 0.1; done`)
  const apk = path.join(f.root, 'fixture.apk'); makeApk(f.root, apk, ['lib/x86_64/libreactnative.so'])
  f.script('prepare.sh', `cp '${apk}' "$E2E_WORK_DIR/sail-insight-e2e.apk"
  echo 0123456789ab >"$E2E_WORK_DIR/backend.owner"
  echo unix:///var/run/docker.sock >"$E2E_WORK_DIR/docker.endpoint"`)
  fs.writeFileSync(path.join(f.root, 'e2e/camera-image.cjs'), '')
  f.devices('emulator-5554\toffline\nusb\tdevice\n')
  const env = { ...f.env, E2E_ANDROID_ABI: 'x86_64', E2E_ADB_SERVER_PORT: '27247',
    E2E_MAESTRO_HOME: maestroKey(fs.mkdtempSync(path.join(f.root, 'maestro-home-'))) }; delete env.E2E_WORK_DIR
  ok(spawnSync('bash', ['e2e/android.sh', 'flows', '.maestro/account/auth-login-validation.yaml'], { cwd: f.root, env, encoding: 'utf8', timeout: 12000 }))
  assert.match(f.calls(), /-s emulator-5556 shell getprop ro\.boot\.qemu\.avd_name[\s\S]*-s emulator-5556 install -r/)
  assert.match(f.calls(), /maestro --platform android --host 127.0.0.1 --port 5557 test .*auth-login-validation.yaml/)
  assert.match(f.calls(), /^owned-emulator-stopped$/m)
  assert.doesNotMatch(f.calls(), /^ps$|emu kill|-s (emulator-5554|usb) /m)
})

test('a stale receipt and matching AVD name cannot authorize install', async t => {
  const { f, env } = await ownerFixture(t)
  ok(f.run(`${f.source}; stop_owned_process emulator-a`, env))
  const result = f.run('e2e/run-on-device.sh one.yaml', env)
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /no live child/)
  assert.doesNotMatch(f.calls(), /reverse tcp:| install |maestro .*test /)
})

test('E2E Metro keeps its transform cache inside the run directory', () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sail-e2e-metro-'))
  try {
    // FileStore keeps its root private: write one entry and look where it lands.
    const script = `const c = require(${JSON.stringify(path.join(__dirname, 'metro-e2e.config.cjs'))});
      if (c.cacheStores.length !== 1) process.exit(3);
      c.cacheStores[0].set(Buffer.from('e2ecache', 'hex'), {probe: 1}).then(() => process.exit(0))`
    execFileSync('node', ['-e', script], { env: { ...process.env, E2E_WORK_DIR: work } })
    const written = fs.readdirSync(path.join(work, 'metro-cache'), { recursive: true })
    assert.ok(written.some(f => fs.statSync(path.join(work, 'metro-cache', f)).isFile()), 'no cache entry in run directory')
    const missing = spawnSync('node', ['-e', script], { env: { ...process.env, E2E_WORK_DIR: '' }, encoding: 'utf8' })
    assert.notEqual(missing.status, 0)
    assert.match(fs.readFileSync(path.join(__dirname, 'start-metro.sh'), 'utf8'), /--config "\$ROOT_DIR\/e2e\/metro-e2e\.config\.cjs"/)
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
})

test('positional flow paths retain embedded whitespace', async t => {
  const { f, env } = await ownerFixture(t)
  // Maestro receives exactly one argument for this target.
  f.mock('maestro', 'printf "arg=<%s>\\n" "$@" >>"$CALLS"')
  ok(f.run('e2e/run-on-device.sh "/tmp/path with spaces/one.yaml"', env))
  assert.match(f.calls(), /^arg=<\/tmp\/path with spaces\/one\.yaml>$/m)
})
test('reads the invitation from a screenshot of the QR code', async () => {
  const checkinUrl = 'http://10.0.2.2:8888/tracking/checkin?event_id=1&leaderboard_name=A%20B&secret=s'
  const screenshot = await require('qrcode').toBuffer('https://app.example/invite?checkinUrl=' + encodeURIComponent(checkinUrl))
  assert.equal(execFileSync('node', [path.join(__dirname, 'regatta.cjs'), 'invite'], { input: screenshot, encoding: 'utf8' }),
    `orgsailyachtresearchsailinsight://open?checkinUrl=${encodeURIComponent(checkinUrl)}\n`)
})
