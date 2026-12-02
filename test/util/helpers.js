const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')

const killportPath = path.join(__dirname, '..', '..', 'killport.js')
const { version } = require('../../package.json')
const children = []
const tempDirs = []

// resolves true if the port is in use on either ipv6 or ipv4
function checkPort (port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    let ipv4Check

    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE') resolve(true)
      else reject(err)
    })

    server.on('listening', () => {
      if (ipv4Check) {
        server.close(() => resolve(false))
      } else {
        server.close(() => {
          ipv4Check = true
          server.listen(port, '0.0.0.0')
        })
      }
    })

    server.listen(port)
  })
}

// returns a port that is not in use
async function getFreePort () {
  for (;;) {
    const port = await new Promise((resolve, reject) => {
      const server = net.createServer()
      server.once('error', reject)
      server.listen(0, () => {
        const { port } = server.address()
        server.close(() => resolve(port))
      })
    })
    if (!(await checkPort(port))) return port
  }
}

// starts a fixture and resolves with its child process once it reports in. child.ready is true if it got the port or connected to it
function startFixture (fixture, port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, fixture), String(port)], {
      shell: false,
      stdio: 'pipe'
    })
    children.push(child)

    const settle = (ready) => {
      child.ready = ready
      resolve(child)
    }
    child.stdout.on('data', (data) => {
      if (data.toString().includes(`port ${port}`)) settle(true)
    })
    child.stderr.on('data', () => settle(false))
    child.once('exit', () => settle(false))
    child.once('error', reject)
  })
}

// runs killport.js, or a fixture that wraps it, and returns what it logged and its exit code
function runKillport (args, { script = killportPath, env = process.env } = {}) {
  const { stdout, stderr, status } = spawnSync(process.execPath, [script, ...args.map(String)], {
    shell: false,
    stdio: 'pipe',
    encoding: 'utf8',
    env
  })
  return { stdout: stdout || '', stderr: stderr || '', status }
}

// path to one of the fixtures in this directory
function fixture (name) {
  return path.join(__dirname, name)
}

// returns a copy of the environment with PATH set to the given directory, which defaults to one that does not exist. an empty PATH would not work because the os then searches default directories
function envWithPath (dir = fixture('no-such-directory')) {
  const env = { ...process.env }
  // windows spells it Path
  for (const key of Object.keys(env)) {
    if (key.toUpperCase() === 'PATH') env[key] = dir
  }
  return env
}

// finds an executable on the PATH, returning its full path or undefined
function which (command) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    const candidate = path.join(dir, command)
    try {
      fs.accessSync(candidate, fs.constants.X_OK)
      return candidate
    } catch {}
  }
}

// makes a temporary directory holding links to just the given executables
function pathWith (...executables) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'killport-test-'))
  tempDirs.push(dir)
  for (const executable of executables) fs.symlinkSync(executable, path.join(dir, path.basename(executable)))
  return dir
}

// true while the child has neither exited nor been killed
function isRunning (child) {
  return child.exitCode === null && child.signalCode === null
}

// shuts down every process started during a test, frees the port and removes temporary directories
function stopFixtures (port) {
  for (const child of children.splice(0)) child.kill('SIGKILL')
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
  runKillport([port])
}

module.exports = {
  checkPort,
  envWithPath,
  fixture,
  getFreePort,
  isRunning,
  pathWith,
  runKillport,
  startFixture,
  stopFixtures,
  version,
  which
}
