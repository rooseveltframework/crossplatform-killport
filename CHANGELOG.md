## 1.1.0

- Added `--graceful` flag to send `SIGTERM` before resorting to `SIGKILL`.
- Added `--timeout` flag. Killport now waits until the port has actually been released before exiting.
- Added `-h` and `--help` flags.
- Added a Node.js API: `require('crossplatform-killport')` now exports a `killport(port, options)` function instead of running the command line program.
- Added a fallback to `ss` on Linux systems that do not have `lsof` installed.
- Changed the message logged when nothing is listening to "No process found listening on port".
- Changed error messages to no longer include stack traces.
- Fixed killport exiting with code `0` when it failed to free the port. It now exits with code `1`.
- Fixed unknown options and extra arguments being silently ignored.
- Fixed processes connected to the port, rather than listening on it, being killed. Previously, killing port 443 would also kill your browser.
- Fixed ports below 1024 failing with a permission error before any attempt to kill the process.
- Fixed processes listening only on `127.0.0.1` being reported as not running on some systems.
- Fixed port detection on Windows systems set to languages other than English.
- Fixed port numbers like `0x1F90`, `1e3` and `8080.0` being accepted.
- Updated dependencies.

## 1.0.4

- Added ability to supply the port number before the `--silent` flag as well as after it.
- Fixed a crash that occurred when a port number outside of the valid 1-65535 range was supplied.
- Fixed a bug on Windows that prevented processes listening on addresses other than `0.0.0.0`, such as IPv6 addresses, from being killed.
- Fixed a bug causing duplicate PIDs reported for the same port to killed more than once.
- Updated dependencies.

## 1.0.3

- Fixed a bug that caused port detection to not properly handle port termination for both IPv4 and IPv6 addresses.
- Fixed a bug that prevented some processes from being killed.
- Added `-v`, `-version`, and `--version` flags to see version.
- Added tests.
- Updated dependencies.

## 1.0.2

- The script will now throw a better error when you don't have permission to kill the process.

## 1.0.1

- Made the script a bit more aggressive in its attempt to kill the process.
- Updated dependencies.

## 1.0.0

- Initial version.
