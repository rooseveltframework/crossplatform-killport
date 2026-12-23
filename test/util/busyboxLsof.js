// runs killport as if on alpine linux, whose busybox lsof ignores its options and lists every open file as PID, program, fd and target, and which has no ss. prints the PIDs it tries to kill
const childProcess = require('node:child_process')

const output = '1\t/sbin/init\t0\t/dev/null\n4242\t/usr/local/bin/node\t21\tsocket:[34567]\n'
const originalExecFile = childProcess.execFile
childProcess.execFile = (command, args, options, callback) => {
  if (command === 'lsof') return callback(null, output, '')
  if (command === 'ss') return callback(Object.assign(new Error('spawn ss ENOENT'), { code: 'ENOENT' }), '', '')
  return originalExecFile(command, args, options, callback)
}
process.kill = (pid) => console.log(`signalled ${pid}`)

require('../../killport.js').cli()
