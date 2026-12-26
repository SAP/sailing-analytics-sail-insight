// Creates the event EVENT_NAME (Kiel, Laser 2, 3 races, ends today) with the requests
// the app sends: createEvent in src/actions/events.ts, then saveCheckInToEventInventory
// in src/actions/checkIn.ts and createEvent in src/sagas/EventsSaga.ts.
// Result: output.firstEvent, true for the account's first event.
function request(method, path, body, headers) {
  var response = http.request(E2E_BACKEND_URL + path, { method: method, headers: headers, body: body })
  if (!response.ok) throw new Error(method + ' ' + path + ': ' + response.status + ' ' + response.body)
  return response.body ? json(response.body) : undefined
}
function form(fields) {
  return Object.keys(fields).map(function (k) { return k + '=' + encodeURIComponent(fields[k]) }).join('&')
}
var formType = 'application/x-www-form-urlencoded'
var token = request('POST', '/security/api/restsecurity/access_token',
  form({ username: E2E_USERNAME, password: E2E_PASSWORD }), { 'Content-Type': formType }).access_token
function api(method, path, body, type) {
  return request(method, '/sailingserver/api/v1' + path, body,
    { Authorization: 'Bearer ' + token, 'Content-Type': type || 'application/json' })
}

output.firstEvent = api('GET', '/trackedevents?includeArchived=true').trackedEvents.length === 0

var secret = 'e2e-' + Date.now() + '-' + Math.random().toString(36).slice(2)
var now = new Date()
var endOfDay = new Date(now)
endOfDay.setHours(23, 59, 59, 999)
var created = api('POST', '/events/createEvent', form({
  secret: secret, startdate: now.toISOString(), enddate: endOfDay.toISOString(), baseurl: E2E_APP_BACKEND_URL,
  eventName: EVENT_NAME, venuename: 'Kiel', ispublic: false, competitorRegistrationType: 'OPEN_UNMODERATED',
  createleaderboardgroup: true, createregatta: true, numberofraces: 3, rankingMetric: 'ONE_DESIGN', boatclassname: 'Laser 2',
}), formType)
var name = encodeURIComponent(EVENT_NAME)
api('PUT', '/trackedevents/' + created.eventid + '/' + name, JSON.stringify({
  isArchived: false, trackedElements: [], regattaSecret: secret, url: E2E_APP_BACKEND_URL,
}))
api('PUT', '/regattas/' + name, JSON.stringify({
  controlTrackingFromStartAndFinishTimes: true, useStartTimeInference: false, autoRestartTrackingUponCompetitorSetChange: true,
  defaultCourseAreaUuid: api('GET', '/events/' + created.eventid).venue.courseAreas[0].id,
}))
;['R1', 'R2', 'R3'].forEach(function (race) {
  api('POST', '/leaderboards/' + name + '/denoteForTracking?raceColumnName=' + race + '&raceName=' + race + '&fleetName=Default', '')
})
