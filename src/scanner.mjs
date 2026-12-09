import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  'target',
  '.next',
  '.nuxt',
  '.turbo',
  'coverage',
  'vendor',
  '.cargo-home',
  '.npm-cache',
  'dist-stage',
]);

const CODE_EXTS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx']);

const RULES = [
  {
    id: 'ipc-flood',
    title: 'Uncoalesced IPC / Webview Stream Sends',
    preset: 'openbot-23031',
    adapter: 'examples/electron-main-coalescer.mjs',
    fix: 'Cap bursts at <= 30 Hz in Rust TSFN (97.5% IPC reduction, 28 us push p99, 0.56 ms event-loop lag p99)',
    regex: /\b(webContents\.send|ipcRenderer\.(?:send|invoke)|ipcMain\.emit|\.postMessage)\s*\(/,
  },
  {
    id: 'sync-blocking',
    title: 'Synchronous Main-Thread SQLite & Disk/Exec Blocking',
    preset: 'openmausbot',
    adapter: 'examples/vscode-exthost-wal-queue.mjs',
    fix: 'Move SQLite WAL CAS & ledger I/O off libuv (214x less main-thread blocking, 0.56 ms WAL append p99, zero SQLITE_BUSY stalls)',
    regex: /\b(better-sqlite3|readFileSync|writeFileSync|appendFileSync|readdirSync|statSync|lstatSync|execSync|execFileSync|spawnSync)\b/,
  },
  {
    id: 'orphan-proc',
    title: 'Unconfined Subprocess / PTY Spawns (Orphan Tree Risk)',
    preset: 'cancel-race-100',
    adapter: 'examples/worktree-multi-agent-bridge.mjs',
    fix: 'Enforce Win32 JobObject (KILL_ON_JOB_CLOSE) + Unix PGID containment (0 orphan PIDs)',
    regex: /\b(child_process|spawn|fork|execFile|pty\.spawn)\s*\(/,
  },
  {
    id: 'worktree-scan',
    title: 'In-Process Git Worktree / Recursive Workspace Walks',
    preset: 'opencode-68417',
    adapter: 'examples/worktree-multi-agent-bridge.mjs',
    fix: 'Offload bounded Git worktree & symbol graph scans to native Rust threads (205x less main-thread blocking, 0.94 ms event-loop lag p99, 9.11 ms 25-worktree wave p99)',
    regex: /\b(git\s+worktree|simple-git|isomorphic-git|chokidar|fast-glob|globby)\b/,
  },
];

export function runRepoAudit(targetPath, opts = {}) {
  const maxFiles = opts.maxFiles || 8000;
  const maxExamplesPerRule = opts.maxExamples || 5;
  const root = path.resolve(targetPath || process.cwd());

  if (!fs.existsSync(root)) {
    throw new Error(`Audit path does not exist: ${root}`);
  }

  const t0 = performance.now();
  const stack = [root];
  let filesScanned = 0;
  const detectedDeps = [];

  const pkgJsonPath = path.join(root, 'package.json');
  if (fs.existsSync(pkgJsonPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
      const allDeps = {
        ...(pkg.dependencies || {}),
        ...(pkg.devDependencies || {}),
        ...(pkg.optionalDependencies || {}),
      };
      for (const dep of [
        'electron',
        'electron-builder',
        '@types/vscode',
        'vscode',
        'better-sqlite3',
        'sqlite3',
        'node-pty',
        'chokidar',
        'simple-git',
        'execa',
      ]) {
        if (allDeps[dep]) {
          detectedDeps.push(`${dep}@${allDeps[dep]}`);
        }
      }
    } catch {
      // ignore malformed package.json
    }
  }

  const findings = {};
  for (const r of RULES) {
    findings[r.id] = { count: 0, files: new Set(), examples: [] };
  }

  while (stack.length > 0 && filesScanned < maxFiles) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const ent of entries) {
      if (ent.name.startsWith('.') && ent.name !== '.vscode') continue;
      const full = path.join(current, ent.name);
      if (ent.isDirectory()) {
        if (!SKIP_DIRS.has(ent.name)) {
          stack.push(full);
        }
      } else if (ent.isFile()) {
        if (ent.name.endsWith('.min.js') || ent.name.endsWith('.bundle.js')) continue;
        const ext = path.extname(ent.name).toLowerCase();
        if (!CODE_EXTS.has(ext)) continue;

        let stat;
        try {
          stat = fs.statSync(full);
        } catch {
          continue;
        }
        if (stat.size > 1_500_000) continue;

        let content;
        try {
          content = fs.readFileSync(full, 'utf8');
        } catch {
          continue;
        }

        filesScanned += 1;
        const rel = path.relative(root, full).replace(/\\/g, '/');
        if (rel.startsWith('bench/') && root === path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')) {
          // still allow auditing external repos cleanly
        }

        const lines = content.split(/\r?\n/);
        for (let idx = 0; idx < lines.length; idx++) {
          const line = lines[idx];
          if (line.length > 500) continue;
          const trimmed = line.trim();
          if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;
          const codeOnly = trimmed.replace(/\s\/\/.*$/, '');

          for (const rule of RULES) {
            if (rule.regex.test(codeOnly)) {
              const bucket = findings[rule.id];
              bucket.count += 1;
              bucket.files.add(rel);
              if (bucket.examples.length < maxExamplesPerRule) {
                bucket.examples.push({
                  loc: `${rel}:${idx + 1}`,
                  snippet: trimmed.slice(0, 96),
                });
              }
            }
          }
        }

        if (filesScanned >= maxFiles) break;
      }
    }
  }

  const elapsedMs = Number((performance.now() - t0).toFixed(1));
  let totalHits = 0;
  for (const r of RULES) totalHits += findings[r.id].count;

  const out = [];
  out.push('# `@ferrite/detox-ipc` — Static Electron / Node.js Jank Audit Report');
  out.push('');
  out.push(`- **Target Directory:** \`${path.basename(root) || root}\``);
  out.push(`- **Source Files Scanned:** \`${filesScanned}\` (\`${elapsedMs} ms\`)`);
  out.push(
    `- **Detected Runtime Stack:** ${
      detectedDeps.length ? detectedDeps.map((d) => `\`${d}\``).join(', ') : 'Node.js / JS workspace'
    }`
  );
  out.push(`- **Main-Thread / Subprocess Risk Sites Flagged:** \`${totalHits}\``);
  out.push('');
  out.push('| Risk Category | Call Sites | Files | Matching Benchmark Preset | Native Rust Fix |');
  out.push('| :--- | ---: | ---: | :--- | :--- |');

  for (const r of RULES) {
    const b = findings[r.id];
    out.push(
      `| **${r.title}** | \`${b.count}\` | \`${b.files.size}\` | \`--preset ${r.preset}\` | ${r.fix} |`
    );
  }

  out.push('');
  for (const r of RULES) {
    const b = findings[r.id];
    if (b.examples.length === 0) continue;
    out.push(`### ${r.title} (\`${b.count}\` sites — Adapter: \`${r.adapter}\`)`);
    for (const ex of b.examples) {
      out.push(`- \`${ex.loc}\` -> \`${ex.snippet.replace(/`/g, "'")}\``);
    }
    out.push('');
  }

  out.push('---');
  out.push('### Next Step: Run Live Native Rust Benchmark on This Machine (30s)');
  out.push('```bash');
  out.push('npx detox-ipc-bench --preset all');
  out.push('```');
  out.push('Docs & Drop-In Adapters: https://ferrite-native.github.io/detox-ipc-eval/');

  return {
    filesScanned,
    elapsedMs,
    totalHits,
    detectedDeps,
    reportMarkdown: out.join('\n'),
  };
}
