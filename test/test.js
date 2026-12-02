const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { setTimeout: sleep } = require('node:timers/promises')
const { afterEach, before, describe, it } = require('node:test')
const killport = require('../killport.js')
const {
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
} = require('./util/helpers.js')

let port

before(async () => {
  port = await getFreePort()
})

afterEach(() => stopFixtures(port))

describe('killing processes', () => {
  it('should kill process of specified port', async () => {
    await startFixture('createIpv4Server.js', port)
    const { stdout, status } = runKillport([port])

    assert.ok(stdout.includes('Killed process'), 'Kill was not reported')
    assert.equal(status, 0)
    assert.equal(await checkPort(port), false, `Port ${port} is still in use`)
  })

  it('should kill multiple processes of specified port', async () => {
    const ipv4 = await startFixture('createIpv4Server.js', port)
    const ipv6 = await startFixture('createIpv6Server.js', port)
    assert.ok(ipv4.ready && ipv6.ready, 'Both servers should be listening')

    const { stdout, status } = runKillport([port])

    assert.ok(stdout.includes(`process ${ipv4.pid}`), 'IPv4 server was not killed')
    assert.ok(stdout.includes(`process ${ipv6.pid}`), 'IPv6 server was not killed')
    assert.equal(status, 0)
    assert.equal(await checkPort(port), false, `Port ${port} is still in use`)
  })

  it('should not kill processes that are connected to the port rather than listening on it', async () => {
    await startFixture('createIpv4Server.js', port)
    const client = await startFixture('createClient.js', port)
    assert.ok(client.ready, 'Client should be connected')

    runKillport([port])
    await sleep(250) // give the exit event time to arrive if the client was killed

    assert.ok(isRunning(client), 'Client connected to the port was killed')
    assert.equal(await checkPort(port), false, `Port ${port} is still in use`)
  })

  it('should kill a specified port while "--silent" mode is enabled', async () => {
    await startFixture('createIpv4Server.js', port)
    const { stdout, stderr, status } = runKillport([port, '--silent'])

    assert.equal(stdout, '', 'Something was logged to stdout in "--silent" mode')
    assert.equal(stderr, '', 'Something was logged to stderr in "--silent" mode')
    assert.equal(status, 0)
    assert.equal(await checkPort(port), false, `Port ${port} is still in use`)
  })

  it('should accept the port before or after flags', async () => {
    await startFixture('createIpv4Server.js', port)
    assert.equal(runKillport(['--silent', port]).status, 0)
    assert.equal(await checkPort(port), false, `Port ${port} is still in use`)
  })

  it('should stop a process with SIGTERM in "--graceful" mode', async () => {
    await startFixture('createIpv4Server.js', port)
    const { stdout, status } = runKillport([port, '--graceful'])

    assert.ok(stdout.includes('Killed process'), 'Kill was not reported')
    assert.equal(status, 0)
    assert.equal(await checkPort(port), false, `Port ${port} is still in use`)
  })

  it('should fall back to SIGKILL in "--graceful" mode when the process ignores SIGTERM', async () => {
    await startFixture('createStubbornServer.js', port)
    const { status } = runKillport([port, '--graceful', '--timeout', '300'])

    assert.equal(status, 0)
    assert.equal(await checkPort(port), false, `Port ${port} is still in use`)
  })

  it('should find processes with ss when lsof is not installed', { skip: process.platform !== 'linux' || !which('ss') }, async () => {
    const server = await startFixture('createIpv4Server.js', port)
    const { stdout, status } = runKillport([port], { env: envWithPath(pathWith(which('ss'))) })

    assert.ok(stdout.includes(`process ${server.pid}`), 'Server was not killed')
    assert.equal(status, 0)
    assert.equal(await checkPort(port), false, `Port ${port} is still in use`)
  })

  it('should parse netstat output on windows regardless of language', () => {
    const { stdout, status } = runKillport([port], { script: fixture('windowsNetstat.js') })
    const signalled = [...stdout.matchAll(/signalled (\d+)/g)].map(match => Number(match[1]))

    // 1111 and 2222 are listening; 3333 is a client, 4444 is on a different port and 5555 is udp
    assert.deepEqual(signalled, [1111, 2222])
    assert.equal(status, 0)
  })
})

describe('reporting', () => {
  it('should log version number when supplied "-v", "-version" or "--version" argument', () => {
    for (const arg of ['-v', '-version', '--version']) {
      const { stdout, status } = runKillport([arg])

      assert.ok(stdout.includes(version), `Version was not included in logs when supplying "${arg}" argument`)
      assert.equal(status, 0)
    }
  })

  it('should print usage when supplied "-h" or "--help" argument', () => {
    for (const arg of ['-h', '--help']) {
      const { stdout, status } = runKillport([arg])

      assert.ok(stdout.includes('Usage: killport'), `Usage was not printed when supplying "${arg}" argument`)
      assert.equal(status, 0)
    }
  })

  it('should log that no process is listening when the port is free', () => {
    const { stdout, status } = runKillport([port])

    assert.ok(stdout.includes(`No process found listening on port ${port}`), 'Free port was not reported')
    assert.equal(status, 0)
  })

  it('should log that no process was found when the lookup comes back empty', async () => {
    await startFixture('createIpv4Server.js', port)
    const { stdout } = runKillport([port], { script: fixture('noProcessFound.js') })

    assert.ok(stdout.includes(`No process found listening on port ${port}`), `Process was found running on port ${port}`)
  })
})

describe('errors', () => {
  it('should reject anything other than a whole number from 1 to 65535', () => {
    for (const arg of ['not-valid-port', '0', '65536', '0x1F90', '1e3', '8080.0', ' 8080', '']) {
      const { stderr, status } = runKillport([arg])

      assert.ok(stderr.includes('Please provide a valid port number'), `"${arg}" was accepted as a port number`)
      assert.equal(status, 1)
    }
  })

  it('should fail when no port is supplied', () => {
    const { stderr, status } = runKillport([])

    assert.ok(stderr.includes('Please provide a valid port number'))
    assert.equal(status, 1)
  })

  it('should reject unknown options and extra arguments', () => {
    for (const [args, message] of [[['--nope', port], 'Unknown option: --nope'], [[port, '9999'], 'Unexpected argument: 9999'], [[port, '--timeout'], '--timeout needs']]) {
      const { stderr, status } = runKillport(args)

      assert.ok(stderr.includes(message), `Expected "${message}" for ${args.join(' ')}`)
      assert.equal(status, 1)
    }
  })

  it('should fail when the tools for finding the process are missing', async () => {
    await startFixture('createIpv4Server.js', port)
    // with a bogus PATH, killport cannot find lsof, ss or netstat to look the process up
    const { stderr, status } = runKillport([port], { env: envWithPath() })

    assert.ok(stderr.includes(`Error finding process on port ${port}`), 'No error thrown when attempting to close port')
    assert.equal(status, 1)
  })

  it('should fail with a permission denied error when it cannot kill the process', async () => {
    await startFixture('createIpv4Server.js', port)
    const { stderr, status } = runKillport([port], { script: fixture('permissionDeniedError.js') })

    assert.ok(stderr.includes('Permission denied'), 'No permission error was thrown')
    assert.equal(status, 1)
  })

  it('should fail with other errors when killing the process fails for another reason', async () => {
    await startFixture('createIpv4Server.js', port)
    const { stderr, status } = runKillport([port], { script: fixture('nonPermissionDeniedError.js') })

    assert.ok(stderr.includes('Invalid signal'), 'No non-permission error was thrown')
    assert.ok(!stderr.includes('Permission denied'), 'A permission error was thrown')
    assert.equal(status, 1)
  })

  it('should fail when the process is still listening after the timeout', async () => {
    await startFixture('createIpv4Server.js', port)
    const { stderr, status } = runKillport([port, '--timeout', '300'], { script: fixture('processKeepsRunning.js') })

    assert.ok(stderr.includes(`still listening on port ${port}`), 'Surviving process was not reported')
    assert.equal(status, 1)
  })
})

describe('node api', () => {
  it('should not run the command line program when required', () => {
    const { stdout, stderr, status } = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(require.resolve('../killport.js'))}); console.log('still running')`], { encoding: 'utf8' })

    assert.equal(stderr, '')
    assert.equal(stdout.trim(), 'still running')
    assert.equal(status, 0)
  })

  it('should kill the process and report what it did', async () => {
    const server = await startFixture('createIpv4Server.js', port)
    const result = await killport(port)

    assert.deepEqual(result, { port, pids: [server.pid], killed: [server.pid], failed: [], stillRunning: [] })
    assert.equal(await checkPort(port), false, `Port ${port} is still in use`)
  })

  it('should resolve with no PIDs when nothing is listening', async () => {
    assert.deepEqual((await killport(String(port))).pids, [])
  })

  it('should reject an invalid port', async () => {
    await assert.rejects(killport(0), RangeError)
    await assert.rejects(killport('8080.0'), RangeError)
  })
})
