// connects to the port without listening on it
const net = require('node:net')
const port = process.argv[2]

const socket = net.connect(port, '127.0.0.1', () => { console.log(`client is connected to port ${port}`) })
socket.on('error', () => {}) // the server going away is expected
setInterval(() => {}, 1000) // stay alive after the connection closes
