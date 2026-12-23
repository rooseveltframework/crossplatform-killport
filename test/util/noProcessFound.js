// makes the lookup of the processes on the port come back empty, the way it does for processes owned by another user
const childProcess = require('node:child_process')

const originalExecFile = childProcess.execFile
childProcess.execFile = (command, args, options, callback) => {
  if (['lsof', 'ss'].includes(command)) return callback(null, '', '')
  return originalExecFile(command, args, options, callback)
}

require('../../killport.js').cli()
