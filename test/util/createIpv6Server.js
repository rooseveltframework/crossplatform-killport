const net = require('node:net')
const server = net.createServer()
const port = process.argv[2]

server.once('error', (err) => {
  server.close()
  console.error(err.code)
})
server.once('listening', () => { console.log(`IPv6 server is listening on port ${port}`) })

// ipv6Only lets this share the port with an ipv4 server
server.listen({ port, host: '::', ipv6Only: true })
