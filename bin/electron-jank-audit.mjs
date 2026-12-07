#!/usr/bin/env node
import { runRepoAudit } from '../src/scanner.mjs';

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log([
    'electron-jank-audit — Zero-dependency static analyzer for Electron & VS Code repositories (MIT)',
    '',
    'Usage:',
    '  npx github:ferrite-native/electron-jank-audit [target-dir] [--json]',
    '',
    'Detects:',
    '  1. Uncoalesced webContents.send / ipcRenderer / postMessage flood sites',
    '  2. Synchronous main-thread better-sqlite3 & fs.*Sync / execSync calls',
    '  3. Unconfined child_process.spawn / pty.spawn sites (Windows orphan tree risk)',
    '  4. In-process Git worktree & recursive workspace walkers',
  ].join('\n'));
  process.exit(0);
}

const asJson = args.includes('--json');
const target = args.find((a) => !a.startsWith('-')) || process.cwd();
const res = runRepoAudit(target);
if (asJson) {
  console.log(JSON.stringify({
    filesScanned: res.filesScanned,
    elapsedMs: res.elapsedMs,
    totalHits: res.totalHits,
    detectedDeps: res.detectedDeps,
  }, null, 2));
} else {
  console.log(res.reportMarkdown);
}
