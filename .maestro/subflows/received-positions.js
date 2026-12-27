// Reads from the server how many of the sailor's positions in R1 of the event EVENT_NAME
// lie at one of the LATITUDES (comma-separated): output.received counts the latitudes found.
// Only the administrator of the test server may read positions.
// The flows ask again until the app has sent them; leave a second in between.
var start = Date.now()
while (Date.now() - start < 1000) {}
var token = json(http.post(E2E_BACKEND_URL + '/security/api/restsecurity/access_token', {
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: 'username=admin&password=admin',
}).body).access_token
var response = http.get(E2E_BACKEND_URL + '/sailingserver/api/v1/regattas/' + encodeURIComponent(EVENT_NAME) +
  '/races/R1/competitors/positions?raw=true', { headers: { Authorization: 'Bearer ' + token } })
if (!response.ok) throw new Error('Positions: HTTP ' + response.status)
var track = json(response.body).competitors[0].track
output.received = LATITUDES.split(',').filter(function (latitude) {
  return track.some(function (fix) { return Math.abs(fix['lat-deg'] - latitude) < 0.00005 })
}).length
