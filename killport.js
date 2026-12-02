#!/usr/bin/env node

const { spawnSync } = require('node:child_process')
const { setTimeout: sleep } = require('node:timers/promises')
const pkg = require('./package.json')

const DEFAULT_TIMEOUT = 5000
const POLL_INTERVAL = 100

const usage = `Usage: killport <port> [options]

Kill the process listening on the given TCP port.

Options:
  --graceful       ask the process to exit (SIGTERM) and only force it (SIGKILL)
                   if it is still running once the timeout has passed
  --timeout <ms>   how long to wait for the port to be released (default: ${DEFAULT_TIMEOUT})
  --silent         print nothing
  -v, --version    print the version number
  -h, --help       print this help`

// returns the port as a number, or null if it is not a plain whole number from 1 to 65535
function parsePort (value) {
  if (!/^\d+$/.test(String(value))) return null
  const port = Number(value)
  return port >= 1 && port <= 65535 ? port : null
}

function run (command, args) {
  return spawnSync(command, args, { encoding: 'utf8', shell: false, windowsHide: true })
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
function findPidsOnPort (port) {
  if (process.platform === 'win32') {
    const result = run('netstat', ['-ano'])
    if (result.error) throw lookupError('netstat', result.error)
    return parseNetstat(result.stdout || '', port)
  }

  // -t prints only PIDs; -n and -P skip slow host and port name lookups
  const result = run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'])
  if (!result.error) return toPids((result.stdout || '').split(/\s+/))

  // falls back to ss on linux systems without lsof
  if (result.error.code === 'ENOENT' && process.platform === 'linux') {
    const ss = run('ss', ['-ltnp', `sport = :${port}`])
    if (ss.error) throw lookupError('lsof or ss', ss.error)
    return toPids([...(ss.stdout || '').matchAll(/pid=(\d+)/g)].map(match => match[1]))
  }

  throw lookupError('lsof', result.error)
}

function lookupError (command, cause) {
  const message = cause.code === 'ENOENT' ? `could not find ${command}; please make sure it is installed` : cause.message
  return new Error(message, { cause })
}

// waits until none of the given PIDs are listening on the port and returns the ones still listening when the timeout runs out
async function waitForRelease (port, pids, timeout) {
  const deadline = Date.now() + timeout
  let remaining = pids
  while (remaining.length > 0) {
    const listening = findPidsOnPort(port)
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

  const pids = findPidsOnPort(validPort)
  const signalled = []
  const failed = []
  for (const pid of pids) {
    const error = signal(pid, graceful ? 'SIGTERM' : 'SIGKILL')
    if (error) failed.push({ pid, error })
    else signalled.push(pid)
  }

  let stillRunning = await waitForRelease(validPort, signalled, timeout)
  if (graceful && stillRunning.length > 0) {
    for (const pid of stillRunning) signal(pid, 'SIGKILL')
    stillRunning = await waitForRelease(validPort, stillRunning, timeout)
  }

  return {
    port: validPort,
    pids,
    killed: signalled.filter(pid => !stillRunning.includes(pid)),
    failed,
    stillRunning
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
      timeout = /^\d+$/.test(argv[i + 1] ?? '') ? Number(argv[++i]) : NaN
      if (Number.isNaN(timeout)) return usageError('--timeout needs a number of milliseconds.')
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

  if (result.pids.length === 0) {
    log(`No process found listening on port ${port}.`)
    return 0
  }
  for (const pid of result.killed) log(`Killed process ${pid} running on port ${port}.`)
  for (const { pid, error } of result.failed) {
    logError(`Error killing process ${pid}: ${error.code === 'EPERM' ? 'Permission denied' : error.message}`)
  }
  for (const pid of result.stillRunning) {
    logError(`Process ${pid} is still listening on port ${port} after waiting ${timeout} ms.`)
  }
  return result.failed.length > 0 || result.stillRunning.length > 0 ? 1 : 0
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
