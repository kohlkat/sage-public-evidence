/**
 * Portable static-archive production build.
 * Sets SAGE_ARCHIVE_CHECK without POSIX `VAR=value cmd` syntax so
 * `npm run verify` works in PowerShell, cmd.exe, and Unix shells.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");
const result = spawnSync(process.execPath, [nextBin, "build"], {
  stdio: "inherit",
  env: { ...process.env, SAGE_ARCHIVE_CHECK: "1" },
});

if (result.error) {
  console.error(result.error);
  process.exit(1);
}

process.exit(result.status ?? 1);
