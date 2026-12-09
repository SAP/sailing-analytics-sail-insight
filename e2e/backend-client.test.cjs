// Compile and exercise the real TS clients and networking through an offline
// fake fetch. Nothing in this test connects to the configured origins.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')
const babel = require('@babel/core')

const root = path.resolve(__dirname, '..')
const src = fs.realpathSync(path.join(root, 'src'))
const local = 'http://127.0.0.1:8888'
const defaultUrl = 'https://default.example.test'
const explicit = 'https://explicit.example.test'
const fallback = 'https://fallback.example.test'
const apiPrefixes = {
  AUTH_API_PREFIX: '/security/api/restsecurity', DATA_API_PREFIX: '/sailingserver/api/v1',
  SHARED_DATA_API_PREFIX: '/sharedsailingserver/api/v1', DATA_API_V2_PREFIX: '/sailingserver/api/v2',
  RACE_API_PREFIX: '/sailingserver/rc',
}

function fixture({ e2e = true, dev = true, statuses = [] } = {}) {
  const calls = [], modules = new Map()
  const load = (target) => {
    // All app modules are transformed by Babel, including relative imports
    // inserted by module-resolver. Never resolve a file outside this tree.
    const file = fs.realpathSync(target.endsWith('.ts') ? target : target + '.ts')
    const relative = path.relative(src, file)
    assert.ok(relative && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative), 'App import must stay inside src')
    if (modules.has(file)) return modules.get(file)
    const previous = process.env.E2E_BACKEND_URL
    if (e2e) process.env.E2E_BACKEND_URL = local
    else delete process.env.E2E_BACKEND_URL
    let code
    try { ({ code } = babel.transformFileSync(file, { cwd: root, root, envName: dev ? 'development' : 'production' })) }
    finally {
      if (previous === undefined) delete process.env.E2E_BACKEND_URL
      else process.env.E2E_BACKEND_URL = previous
    }
    const exports = {}
    modules.set(file, exports)
    vm.runInNewContext(code, {
      exports, setTimeout, clearTimeout, __DEV__: dev,
      async fetch(url, options) {
        calls.push({ url, options })
        const status = statuses.shift() ?? 200
        return new Response(JSON.stringify(status === 200 ? { access_token: 'synthetic-result' } : 'unavailable'), { status })
      },
      require(id) {
        const isRelative = id.startsWith('./') || id.startsWith('../')
        const target = isRelative ? path.resolve(path.dirname(file), id) : path.join(src, id)
        const name = isRelative ? path.relative(src, target) : id
        if (name === 'api/authorization') return { tokenSigner: ({ headers }) => headers }
        if (name === 'api/schemas' || name === 'models') return {}
        if (name === 'models/User') return { mapResToUser: v => v }
        if (name === 'models/ApiAccessToken') return { mapResToAccessTokenData: v => v }
        if (name === 'environment') return { ...apiPrefixes, DEV_MODE: true, isPlatformAndroid: true }
        if (name === 'environment/init') return { DEFAULT_SERVER_URL: defaultUrl, LOGIN_FALLBACK_SERVER_URLS: [fallback] }
        if (name === 'selectors/settings') return { getServerUrlSetting: () => undefined }
        if (name === 'store') return { getStore: () => ({ getState: () => ({}) }) }
        if (name === 'helpers/Logger') return { groupedDebug() {} }
        if (name === '@react-native-firebase/crashlytics') return () => { throw new Error('No native Firebase in host checks') }
        if (name === 'react-native') return { Platform: { OS: 'android' } }
        if (isRelative || /^(api|helpers)\//.test(name)) return load(target)
        return require(id)
      },
    }, { filename: file })
    return exports
  }
  return { calls, auth: load(path.join(src, 'api/endpoints/auth')).default, data: load(path.join(src, 'api/endpoints/resources')).default, network: load(path.join(src, 'api/networking')), config: load(path.join(src, 'api/config')) }
}
const origins = ({ calls }) => calls.map(({ url }) => new URL(url).origin)

test('actual E2E login on forced HTTP 503 never resends credentials to fallback hosts', async () => {
  const f = fixture({ statuses: [503] })
  await assert.rejects(f.auth().accessToken('tester', 'synthetic'), { status: 503 })
  assert.deepEqual(origins(f), [local])
  assert.match(f.calls[0].options.body, /password=synthetic/)
})
test('E2E default and explicit auth/data origins issue real requests only to the owned backend', async () => {
  const f = fixture()
  assert.equal((await f.auth().accessToken('tester', 'synthetic')).access_token, 'synthetic-result')
  await f.auth(explicit).requestPasswordReset('tester', '')
  await f.data(explicit).requestRegattas()
  assert.deepEqual(origins(f), [local, local, local])
  assert.equal(f.config.getDataApiGenerator(explicit)('/gps_fixes')(), local + '/sailingserver/api/v1/gps_fixes')
  assert.ok(f.calls.every(({ options }) => options.redirect === 'error'))
})
test('E2E raw networking blocks foreign and lookalike origins before signing or fetch', async () => {
  const f = fixture()
  for (const url of [explicit + '/api', local + '@explicit.example.test/api', 'http://127.0.0.1:8889/api']) {
    await assert.rejects(f.network.request(url, { signer: () => assert.fail('signer should not run') }), /outside the owned backend/)
  }
  assert.deepEqual(f.calls, [])
})
for (const options of [{ e2e: false }, { e2e: true, dev: false }]) {
  test('ordinary debug and release preserve explicit origin, default origin and login fallback: ' + JSON.stringify(options), async () => {
    const f = fixture({ ...options, statuses: [503, 200, 200, 200] })
    await f.auth(explicit).accessToken('tester', 'synthetic')
    await f.data(explicit).requestRegattas()
    await f.data().requestRegattas()
    assert.deepEqual(origins(f), [explicit, fallback, explicit, defaultUrl])
    assert.ok(f.calls.every(({ options }) => !options.redirect))
  })
}
