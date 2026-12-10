/**
 * Runs the API and the Vite dev server together for local development.
 * Zero dependencies: just child_process. Ctrl-C stops both.
 */
import { spawn } from "node:child_process";

const npm = process.platform === "win32" ? "npm.cmd" : "npm";

const children = [
  spawn(npm, ["--prefix", "backend", "run", "dev"], { stdio: "inherit" }),
  spawn(npm, ["--prefix", "frontend", "run", "dev"], { stdio: "inherit" })
];

let shuttingDown = false;

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill("SIGTERM");
  }
  setTimeout(() => process.exit(code), 300);
}

for (const child of children) {
  child.on("exit", (code) => {
    if (!shuttingDown) shutdown(code ?? 1);
  });
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
