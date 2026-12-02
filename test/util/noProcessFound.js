// makes the port lookup come back empty
const childProcess = require('node:child_process')

const originalSpawnSync = childProcess.spawnSync
childProcess.spawnSync = (command, args, options) => {
  if (['lsof', 'netstat', 'ss'].includes(command)) return { stdout: '' }
  return originalSpawnSync(command, args, options)
}

require('../../killport.js').cli()
