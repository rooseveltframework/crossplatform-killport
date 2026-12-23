#!/usr/bin/env node

const { execFile } = require('node:child_process')
const fs = require('node:fs/promises')
const path = require('node:path')
const { setTimeout: sleep } = require('node:timers/promises')
const pkg = require('./package.json')

const DEFAULT_TIMEOUT = 5000
const POLL_INTERVAL = 100
const LOOKUP_TIMEOUT = 30000

const usage = `Usage: killport <port> [options]

Kill the process listening on the given TCP port.

Options:
  --graceful       ask the process to exit (SIGTERM) and only force it (SIGKILL)
                   if it is still running once the timeout has passed
  --timeout <ms>   how long to wait for the port to be released after each signal
                   (default: ${DEFAULT_TIMEOUT})
  --silent         print nothing except usage errors
  -v, --version    print the version number
  -h, --help       print this help`

// returns the port as a number, or null if it is not a plain whole number from 1 to 65535
function parsePort (value) {
  if (!/^\d+$/.test(String(value))) return null
  const port = Number(value)
  return port >= 1 && port <= 65535 ? port : null
}

// returns the timeout in milliseconds, or null if it is not a finite number from 0 up. strings must be plain whole numbers
function parseTimeout (value) {
  const timeout = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  return typeof timeout === 'number' && timeout >= 0 && timeout < Infinity ? timeout : null
}

// runs a command and resolves with its output, plus an error if it could not run or did not finish in time. a nonzero exit code is not an error because lsof exits with 1 when it finds nothing
function run (command, args) {
  return new Promise((resolve) => {
    execFile(command, args, { encoding: 'utf8', maxBuffer: Infinity, timeout: LOOKUP_TIMEOUT, windowsHide: true }, (error, stdout) => {
      resolve({ error: error && typeof error.code !== 'number' ? error : undefined, stdout })
    })
  })
}

// collects the valid PIDs in a list of strings, leaving out this process
function toPids (values) {
  const pids = new Set()
  for (const value of values) {
    const pid = parseInt(value, 10)
    if (pid > 0 && pid !== process.pid) pids.add(pid)
  }
  return [...pids]
}

// netstat columns are: proto, local address, foreign address, state, PID. listening sockets are identified by a foreign address ending in :0 because the state column is translated into the system language
function parseNetstat (output, port) {
  const pids = []
  for (const line of output.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/)
    if (parts[0] !== 'TCP' || parts.length < 4) continue
    if (parts[1].endsWith(`:${port}`) && parts[2].endsWith(':0')) pids.push(parts.at(-1))
  }
  return toPids(pids)
}

// finds the PIDs of the processes listening on the given TCP port
async function findPidsOnPort (port) {
  if (process.platform === 'win32') {
    // windows looks for programs in the current directory before the PATH, so netstat is run by its full path
    const netstat = await run(path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'netstat.exe'), ['-ano'])
    if (netstat.error) throw lookupError('netstat', netstat.error)
    return parseNetstat(netstat.stdout, port)
  }

  // -t prints only PIDs; -n and -P skip slow host and port name lookups
  const lsof = await run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'])
  // busybox's lsof ignores its options and lists every open file, so output with anything but PIDs in it is not used
  const incompatible = !lsof.error && !/^[\d\s]*$/.test(lsof.stdout)
  if (!lsof.error && !incompatible) return toPids(lsof.stdout.split(/\s+/))

  // falls back to ss on linux systems without lsof or with an incompatible one
  if (process.platform === 'linux' && (incompatible || lsof.error.code === 'ENOENT')) {
    const ss = await run('ss', ['-ltnp', `sport = :${port}`])
    if (!ss.error) return toPids([...ss.stdout.matchAll(/pid=(\d+)/g)].map(match => match[1]))
    if (!incompatible) throw lookupError('lsof or ss', ss.error)
  }

  if (incompatible) throw new Error('lsof on this system does not support the options killport needs; please install the full version of lsof')
  throw lookupError('lsof', lsof.error)
}

function lookupError (command, cause) {
  let message = cause.message
  if (cause.code === 'ENOENT') message = `could not find ${command}; please make sure it is installed`
  else if (cause.killed) message = `${command} timed out after ${LOOKUP_TIMEOUT} ms`
  return new Error(message, { cause })
}

// whether anything at all is listening on the port, including processes that killport cannot see without elevated privileges. resolves with undefined on systems where this is not checked
async function isPortInUse (port) {
  if (process.platform === 'linux') {
    // the kernel's socket tables list every socket whoever owns it. state 0A is LISTEN and local addresses are hex ip:port
    for (const file of ['/proc/net/tcp', '/proc/net/tcp6']) {
      const table = await fs.readFile(file, 'utf8').catch(() => '')
      for (const line of table.split('\n')) {
        const [, local, , state] = line.trim().split(/\s+/)
        if (state === '0A' && parseInt(local.split(':')[1], 16) === port) return true
      }
    }
    return false
  }

  if (process.platform === 'darwin') {
    // netstat lists every tcp socket whoever owns it. its columns are proto, recv-q, send-q, local address, foreign address and state, and addresses end in .port
    const { stdout } = await run('netstat', ['-an', '-p', 'tcp'])
    return stdout.split('\n').some(line => {
      const parts = line.trim().split(/\s+/)
      return parts[0].startsWith('tcp') && parts[3]?.endsWith(`.${port}`) && parts.at(-1) === 'LISTEN'
    })
  }
}

// waits until none of the given PIDs are listening on the port and returns the ones still listening when the timeout runs out
async function waitForRelease (port, pids, timeout) {
  const deadline = Date.now() + timeout
  let remaining = pids
  while (remaining.length > 0) {
    const listening = await findPidsOnPort(port)
    remaining = remaining.filter(pid => listening.includes(pid))
    if (remaining.length === 0 || Date.now() >= deadline) break
    await sleep(POLL_INTERVAL)
  }
  return remaining
}

// sends a signal and returns the error if it fails. a process that has already exited counts as a success
function signal (pid, name) {
  try {
    process.kill(pid, name)
  } catch (err) {
    if (err.code !== 'ESRCH') return err
  }
}

// kills the processes listening on a TCP port and waits for the port to be released. graceful sends SIGTERM first and SIGKILL only if the process is still running after the timeout
async function killport (port, { graceful = false, timeout = DEFAULT_TIMEOUT } = {}) {
  const validPort = parsePort(port)
  if (validPort === null) throw new RangeError(`Invalid port number: ${port}`)
  const validTimeout = parseTimeout(timeout)
  if (validTimeout === null) throw new RangeError(`Invalid timeout: ${timeout}`)

  const pids = await findPidsOnPort(validPort)
  const signalled = []
  const failed = []
  for (const pid of pids) {
    const error = signal(pid, graceful ? 'SIGTERM' : 'SIGKILL')
    if (error) failed.push({ pid, error })
    else signalled.push(pid)
  }

  let stillRunning = await waitForRelease(validPort, signalled, validTimeout)
  if (graceful && stillRunning.length > 0) {
    for (const pid of stillRunning) signal(pid, 'SIGKILL')
    stillRunning = await waitForRelease(validPort, stillRunning, validTimeout)
  }

  return {
    port: validPort,
    pids,
    killed: signalled.filter(pid => !stillRunning.includes(pid)),
    failed,
    stillRunning,
    // the port can also be held by a process killport cannot see, such as one owned by another user
    free: failed.length === 0 && stillRunning.length === 0 && !(await isPortInUse(validPort))
  }
}

// runs the command line program and sets the exit code to 0 if the port is free afterwards or 1 otherwise
async function cli (argv = process.argv.slice(2)) {
  const code = await runCli(argv)
  process.exitCode = code
  return code
}

async function runCli (argv) {
  let silent = false
  let graceful = false
  let timeout = DEFAULT_TIMEOUT
  let portArg
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--silent') silent = true
    else if (arg === '--graceful') graceful = true
    else if (arg === '--timeout') {
      timeout = parseTimeout(argv[++i])
      if (timeout === null) return usageError('--timeout needs a number of milliseconds.')
    } else if (arg === '-v' || arg === '-version' || arg === '--version') {
      console.log(pkg.version)
      return 0
    } else if (arg === '-h' || arg === '--help') {
      console.log(usage)
      return 0
    } else if (arg.startsWith('-')) return usageError(`Unknown option: ${arg}`)
    else if (portArg === undefined) portArg = arg
    else return usageError(`Unexpected argument: ${arg}`)
  }

  const port = parsePort(portArg)
  if (port === null) return usageError('Please provide a valid port number from 1 to 65535.')

  const log = (message) => { if (!silent) console.log(message) }
  const logError = (message) => { if (!silent) console.error(message) }

  let result
  try {
    result = await killport(port, { graceful, timeout })
  } catch (err) {
    logError(`Error finding process on port ${port}: ${err.message}`)
    return 1
  }

  if (result.pids.length === 0 && result.free) {
    log(`No process found listening on port ${port}.`)
    return 0
  }
  for (const pid of result.killed) log(`Killed process ${pid} running on port ${port}.`)
  for (const { pid, error } of result.failed) {
    logError(`Error killing process ${pid}: ${error.code === 'EPERM' ? 'Permission denied' : error.message}`)
  }
  // graceful mode waits for the timeout once after SIGTERM and again after SIGKILL
  for (const pid of result.stillRunning) {
    logError(`Process ${pid} is still listening on port ${port} after waiting ${graceful ? timeout * 2 : timeout} ms.`)
  }
  if (!result.free && result.failed.length === 0 && result.stillRunning.length === 0) {
    logError(`Port ${port} is in use, but killport cannot see which process is using it. Try again with elevated privileges, such as with sudo.`)
  }
  return result.free ? 0 : 1
}

// prints a usage error, even in --silent mode
function usageError (message) {
  console.error(`${message}\nRun "killport --help" for usage.`)
  return 1
}

module.exports = killport
module.exports.killport = killport
module.exports.cli = cli

if (require.main === module) cli()
