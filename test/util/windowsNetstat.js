// runs killport as if on german windows with sample netstat output and prints the PIDs it tries to kill
const childProcess = require('node:child_process')
const port = process.argv[2]

Object.defineProperty(process, 'platform', { value: 'win32' })

const sample = [
  '',
  'Aktive Verbindungen',
  '',
  '  Proto  Lokale Adresse         Remoteadresse          Status           PID',
  `  TCP    0.0.0.0:${port}           0.0.0.0:0              ABHÖREN          1111`,
  `  TCP    [::]:${port}              [::]:0                 ABHÖREN          2222`,
  `  TCP    127.0.0.1:${port}         127.0.0.1:50000        HERGESTELLT      1111`,
  `  TCP    127.0.0.1:50000        127.0.0.1:${port}         HERGESTELLT      3333`,
  `  TCP    0.0.0.0:${port}1          0.0.0.0:0              ABHÖREN          4444`,
  `  UDP    0.0.0.0:${port}           *:*                                    5555`,
  ''
].join('\r\n')

// the first lookup finds the processes and later ones find nothing
let calls = 0
childProcess.spawnSync = (command) => {
  if (command !== 'netstat') throw new Error(`unexpected command: ${command}`)
  return { stdout: calls++ === 0 ? sample : '' }
}
process.kill = (pid) => console.log(`signalled ${pid}`)

require('../../killport.js').cli()
