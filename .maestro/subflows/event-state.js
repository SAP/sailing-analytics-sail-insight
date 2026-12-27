// Reads from the server whether the event EVENT_NAME is archived (output.archived) and
// whether tracking of its first race has ended (output.finished).
// The flows ask again until the app's change has arrived; leave a second in between.
var start = Date.now()
while (Date.now() - start < 1000) {}
var base = E2E_BACKEND_URL
var token = json(http.post(base + '/security/api/restsecurity/access_token', {
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: 'username=' + encodeURIComponent(E2E_USERNAME) + '&password=' + encodeURIComponent(E2E_PASSWORD),
}).body).access_token
function get(path) {
  return json(http.get(base + '/sailingserver/api/' + path, { headers: { Authorization: 'Bearer ' + token } }).body)
}
output.archived = get('v1/trackedevents?includeArchived=true').trackedEvents
  .filter(function (e) { return e.leaderboardName === EVENT_NAME })[0].isArchived
var race = get('v2/leaderboards/' + encodeURIComponent(EVENT_NAME) + '?raceDetails=ALL').trackedRacesInfo[0].fleets[0].trackedRace
output.finished = !!race && race.status === 'FINISHED'
