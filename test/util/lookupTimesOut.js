// makes the port lookup fail the way it does when the command takes too long and is killed
const childProcess = require('node:child_process')

childProcess.execFile = (command, args, options, callback) => {
  callback(Object.assign(new Error(`Command failed: ${command}`), { code: null, killed: true, signal: 'SIGTERM' }), '', '')
}

require('../../killport.js').cli()
