// Deletes the boats of the run's account.
var token = json(http.post(E2E_BACKEND_URL + '/security/api/restsecurity/access_token', {
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: 'username=' + encodeURIComponent(E2E_USERNAME) + '&password=' + encodeURIComponent(E2E_PASSWORD),
}).body).access_token
var response = http.put(E2E_BACKEND_URL + '/security/api/restsecurity/preferences/boats', {
  headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
  body: '{}',
})
if (!response.ok) throw new Error('Boats not deleted: HTTP ' + response.status)
