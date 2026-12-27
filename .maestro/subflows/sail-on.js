// Gives the phone a few seconds to record its new position.
var start = Date.now()
while (Date.now() - start < 6000) {}
