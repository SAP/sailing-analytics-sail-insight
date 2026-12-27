// Reads the rounding direction of mark number MARK of RACE in the event EVENT_NAME
// from the server: "Port" or "Starboard".
// The flows ask again until the app's change has arrived; leave a second in between.
var start = Date.now()
while (Date.now() - start < 1000) {}
var base = E2E_BACKEND_URL
var token = json(http.post(base + '/security/api/restsecurity/access_token', {
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: 'username=' + encodeURIComponent(E2E_USERNAME) + '&password=' + encodeURIComponent(E2E_PASSWORD),
}).body).access_token
var course = json(http.get(base + '/sailingserver/api/v1/courseconfiguration/getFromCourse/' + encodeURIComponent(EVENT_NAME) + '/' + RACE + '/Default', {
  headers: { Authorization: 'Bearer ' + token },
}).body)
output.rounding = course.waypoints[MARK].passingInstruction
