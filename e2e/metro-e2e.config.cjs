// Metro config for E2E runs only. Metro's transform cache key ignores
// environment variables, so a bundle transformed with E2E_BACKEND_URL must not
// share the default os.tmpdir() cache with ordinary development Metro.
const path = require('path')

const root = path.resolve(__dirname, '..')
const workDir = process.env.E2E_WORK_DIR
if (!workDir) throw new Error('E2E_WORK_DIR is required for the E2E Metro config.')
const { FileStore } = require(path.join(root, 'node_modules/metro-cache'))
const base = require(path.join(root, 'metro.config.js'))

module.exports = {
  ...base,
  cacheStores: [new FileStore({ root: path.join(workDir, 'metro-cache') })],
}
