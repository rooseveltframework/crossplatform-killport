// an ipv4 server that ignores SIGTERM
process.on('SIGTERM', () => {})
require('./createIpv4Server.js')
