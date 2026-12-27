const MASK = '[REDACTED]'
// Keep one alias list for structured fields and inline/formatted fields.
const sensitiveFields = [
  '(?:access[-_ ]?|refresh[-_ ]?|id[-_ ]?)?token', 'password', 'passwd',
  '(?:proxy[-_ ]?)?authorization', 'cookie', 'set[-_ ]?cookie', '(?:client[-_ ]?)?secret',
  'api[-_ ]?key', '(?:user|author)[-_ ]?name', 'email', '(?:full|first|last)[-_ ]?name', 'phone',
  '(?:(?:current[-_ ]?)?tracking[-_ ]?)?device[-_ ]?(?:id(?:entifier)?|uuid)',
  'user[-_ ]?(?:id(?:entifier)?|uuid)', 'string[-_ ]?representation',
].join('|')
const sensitive = new RegExp('^(?:' + sensitiveFields + ')$', 'i')
const inlineSensitive = new RegExp(
  `((?:^|[\\s,({;?&\\[])["']?(?:${sensitiveFields})["']?\\s*[:=]\\s*)[^\\r\\n]*`,
  'gi',
)

// Retain the host and known route names only. Dynamic path values, credentials,
// fragments and *all* query values are unnecessary for request diagnostics.
const routes = new Set(('sailingserver sharedsailingserver api v1 v2 security restsecurity rc access_token ' +
  'remove_access_token user create_user forgot_password has_permission ownership acl regattas races times ' +
  'maneuvers competitors courseconfiguration getFromCourse leaderboards starttime addracecolumns removeracecolumn ' +
  'denoteForTracking createandadd createandaddwithboat add updateToTHandicap marks gps_fixes markproperties ' +
  'positioning device_mappings start end starttracking stoptracking settrackingtimes autocourse boats events ' +
  'racestates createEvent update wind putWind racelog preferences boatclasses countrycodes team image mark ' +
  'addMarkToRegatta addMarkFix addCourseDefinitionToRaceLog createCourse trackedevents tracking_devices').split(' '))
export function diagnosticUrl(input: unknown): string {
  const match = /^(https?:\/\/)([^/?#\s]+)([^?#\s]*)/i.exec(typeof input === 'string' ? input : '')
  if (!match) return '[URL omitted]'
  const host = match[2].split('@').pop() || ''
  const safeHost = /^[a-z\d.[\]:-]+$/i.test(host) ? host : MASK
  return match[1] + safeHost + match[3].split('/').map(s => !s || routes.has(s) ? s : MASK).join('/')
}

const safeText = (text: string): string => text
  .replace(/https?:\/\/[^\s"'<>]+/gi, diagnosticUrl)
  .replace(/\b(?:Bearer|Basic)\s+[^\s"'<>;,]+/gi, MASK)
  // Unstructured values can span words and contain delimiters (e.g. cookies).
  // Suppress the rest of that line rather than guessing which words are private.
  .replace(inlineSensitive, '$1' + MASK)
  .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, MASK)
  .replace(/[\w.+%-]+(?:@|%40)[A-Z\d.-]+\.[A-Z]{2,}/gi, MASK)

export function sanitizeDiagnostic(input: any): any {
  const seen = new WeakSet<object>()
  let remaining = 128
  const visit = (value: any, depth = 0): any => {
    if (--remaining < 0 || depth > 7) return '[Diagnostic limit]'
    if (typeof value === 'string') {
      const text = value.slice(0, 16384)
      if (/^\s*[\[{]/.test(text)) {
        try { return visit(JSON.parse(text), depth + 1) } catch (_) {
          // A truncated/malformed document cannot be safely traversed by field.
          return '[Unstructured response omitted]'
        }
      }
      return safeText(text)
    }
    if (value == null || typeof value !== 'object') return value
    if (seen.has(value)) return '[Circular]'
    seen.add(value)
    const result: any = Array.isArray(value) ? [] : Object.create(null)
    if (value instanceof Error) {
      result.name = visit(value.name, depth + 1)
      result.message = visit(value.message, depth + 1)
    }
    for (const key of Object.keys(value).slice(0, 64)) {
      if (remaining <= 0) break
      if (['__proto__', 'constructor', 'toJSON'].includes(key)) continue
      result[safeText(key)] = sensitive.test(key) ? MASK : visit(value[key], depth + 1)
    }
    return result
  }
  try { return visit(input) } catch (_) { return '[Unavailable diagnostic]' }
}

export function serializeDiagnostic(value: any): string {
  try {
    // HTTP errors often set message and data to the entire response. Only the
    // opt-in detail viewer should format that content, never the persistent log.
    if (value && typeof value === 'object' && 'status' in value) {
      const url = value.diagnosticRoute || value.url
      value = { name: value.name || 'HTTP', status: value.status, method: value.requestMethod || value.method,
        route: url ? diagnosticUrl(url) : undefined }
    }
    const safe = sanitizeDiagnostic(value)
    return typeof safe === 'string' ? safe : JSON.stringify(safe) || '[Unavailable diagnostic]'
  } catch (_) { return '[Unavailable diagnostic]' }
}
