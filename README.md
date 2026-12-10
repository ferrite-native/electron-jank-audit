# `electron-jank-audit`

[![CI](https://github.com/ferrite-native/electron-jank-audit/actions/workflows/ci.yml/badge.svg)](https://github.com/ferrite-native/electron-jank-audit/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981.svg)](./LICENSE)

**Zero-dependency static analyzer for Electron, Code-OSS forks, and VS Code extensions.** Scans up to `8,000` TypeScript/JavaScript files in `< 100 ms` to pinpoint single-threaded `libuv` & renderer bottlenecks:

1. **Uncoalesced IPC Stream Sends:** High-frequency `webContents.send()`, `ipcRenderer.send()`, and `.postMessage()` dispatches lacking a `<= 30 Hz` frame backpressure cap.
2. **Main-Thread Synchronous Blocking:** `better-sqlite3`, `fs.*Sync()`, and `execSync()` calls inside Electron's main process or VS Code's `ExtensionHost`.
3. **Orphan Subprocess Tree Risk:** `child_process.spawn()` / `pty.spawn()` calls lacking Win32 Job Object (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) or Unix `PGID` process-group confinement.
4. **In-Process Workspace Walks:** Main-thread Git worktree and recursive directory scanners.

---

## Run in 3 Seconds (Zero Dependencies, MIT Licensed)

```bash
npx github:ferrite-native/electron-jank-audit ./path-to-your-electron-app
```

JSON summary output for CI pipelines:
```bash
npx github:ferrite-native/electron-jank-audit ./path-to-your-electron-app --json
```

---

## Remediating Flagged Hotspots

Teams that want a drop-in native Rust Node-API replacement (`<= 30 Hz` TSFN coalescer, off-thread SQLite WAL CAS queue, bounded Git-worktree scanner, and Win32 JobObject / Unix PGID process confinement with zero `electron-rebuild`) can benchmark **[`@ferrite/detox-ipc`](https://github.com/ferrite-native/detox-ipc-eval)** locally in 30 seconds.

---

## License

MIT — see [`LICENSE`](./LICENSE).

---

### Direct Engineering & Enterprise Contact
- **Email:** [`alezworks.dev@gmail.com`](mailto:alezworks.dev@gmail.com?subject=%5BDetox-IPC%20Inbound%5D%20Engineering%20Inquiry) • **Q&A:** [GitHub Discussions](https://github.com/ferrite-native/detox-ipc-eval/discussions)
