// Checks whether the server has a photo of the run account's boat BOAT_NAME.
// EXPECTED: yes or no.
var login = http.post(E2E_BACKEND_URL + '/security/api/restsecurity/access_token', {
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: 'username=' + encodeURIComponent(E2E_USERNAME) + '&password=' + encodeURIComponent(E2E_PASSWORD),
})
var boats = json(http.get(E2E_BACKEND_URL + '/security/api/restsecurity/preferences/boats', {
  headers: { Authorization: 'Bearer ' + json(login.body).access_token },
}).body)
var stored = boats[BOAT_NAME].imageUuid ? 'yes' : 'no'
if (stored !== EXPECTED) throw new Error('Photo stored for ' + BOAT_NAME + ': ' + stored)
