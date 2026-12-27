// Builds the invitation link of the run account's event EVENT_NAME, i.e. what
// the organizer's QR code encodes, with the app's URL scheme so the dev app
// opens it directly. With MARK_NAME: of that mark's QR code. Result: output.inviteLink.
var base = E2E_BACKEND_URL
var login = http.post(base + '/security/api/restsecurity/access_token', {
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: 'username=' + encodeURIComponent(E2E_USERNAME) + '&password=' + encodeURIComponent(E2E_PASSWORD),
})
var token = json(login.body).access_token
var events = json(http.get(base + '/sailingserver/api/v1/trackedevents?includeArchived=true', {
  headers: { Authorization: 'Bearer ' + token },
}).body).trackedEvents
var event = events.filter(function (e) { return e.leaderboardName === EVENT_NAME })[0]
if (!event) throw new Error('Event not found: ' + EVENT_NAME)
// The phone's address of the backend: the app opens web pages there.
var checkinUrl = E2E_APP_BACKEND_URL + '/tracking/checkin?event_id=' + encodeURIComponent(event.eventId) +
  '&leaderboard_name=' + encodeURIComponent(event.leaderboardName) +
  '&secret=' + encodeURIComponent(event.regattaSecret)
if (MARK_NAME) {
  var marks = json(http.get(base + '/sailingserver/api/v1/leaderboards/' + encodeURIComponent(EVENT_NAME) + '/marks', {
    headers: { Authorization: 'Bearer ' + token },
  }).body).marks
  checkinUrl += '&mark_id=' + encodeURIComponent(marks.filter(function (m) { return m.name === MARK_NAME })[0].id)
}
output.inviteLink = 'orgsailyachtresearchsailinsight://open?checkinUrl=' + encodeURIComponent(checkinUrl)
