First make sure [Node.js](https://nodejs.org) is installed on your system.

Then, to install `crossplatform-killport` to your system:

```
npm i -g crossplatform-killport
```

Kill whatever process is using port 8080:

```
killport 8080
```

Windows users may need to run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` in PowerShell to permit the script to run. See [docs](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_execution_policies) from Microsoft for more information.

Use via `npx` (this will allow you to use it without installing it to your system by downloading it from `npm` temporarily):

```
npx crossplatform-killport 8080
```

Use from within a Node.js project's root directory:

```
node_modules/.bin/killport 8080
```

Options:

- `--graceful`: Ask the process to exit (`SIGTERM`) first, and only force it (`SIGKILL`) if it is still running once the timeout has passed. Windows has no equivalent of `SIGTERM`, so there the process is always terminated immediately.
- `--timeout <ms>`: How long to wait for the port to be released after each signal, so up to twice as long in `--graceful` mode. Default: `5000`.
- `--silent`: Print nothing except usage errors.
- `-v`, `--version`: Print the version number.
- `-h`, `--help`: Print usage.

The exit code is `0` if the port is free afterwards (including when nothing was listening on it) and `1` otherwise: an invalid argument, a process that could not be killed, a process still listening once the timeout has passed, a process listening on the port that killport cannot see, or a failure to look up the process.

Killport finds processes with `lsof` on Linux and Mac (falling back to `ss` on Linux if `lsof` is not installed or lacks the options killport needs, as BusyBox's `lsof` does) and with `netstat` on Windows. On Linux and Mac, these can only see your own processes without elevated privileges, so killing another user's process takes `sudo`.

Use from within Node.js code:

```javascript
import killport from 'crossplatform-killport'

const { killed, failed, stillRunning, free } = await killport(8080, { graceful: false, timeout: 5000 })
```

The `graceful` and `timeout` options work like the `--graceful` and `--timeout` flags. In CommonJS, use `const killport = require('crossplatform-killport')` and call it from an async function.

The promise resolves with:

- `port`: The port number.
- `pids`: The PIDs found listening on the port.
- `killed`: The PIDs that were killed.
- `failed`: `{ pid, error }` for each process that could not be signalled, e.g. `error.code === 'EPERM'` without sufficient permissions.
- `stillRunning`: The PIDs still listening on the port once the timeout passed.
- `free`: Whether the port is free afterwards. It is `false` if anything is still listening on it, including a process killport cannot see.

It rejects with a `RangeError` for an invalid port or timeout, or with an `Error` if the processes could not be looked up.
