import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const apiDir = path.join(root, "src", "app", "api");
const backupDir = path.join(root, ".api_routes_backup_tmp");
const outDir = path.join(root, "out");

let moved = false;

try {
  if (fs.existsSync(outDir)) {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
  if (fs.existsSync(apiDir)) {
    fs.renameSync(apiDir, backupDir);
    moved = true;
  }

  console.log("Building static web app for GitHub Pages (output: export)...");
  execSync("npx next build", {
    stdio: "inherit",
    env: {
      ...process.env,
      GITHUB_PAGES: "true",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  });

  // Ensure GitHub Pages serves _next/ static assets without Jekyll filtering
  fs.writeFileSync(path.join(outDir, ".nojekyll"), "");
  console.log("Static export complete in ./out with .nojekyll!");
} finally {
  if (moved && fs.existsSync(backupDir)) {
    fs.renameSync(backupDir, apiDir);
  }
}
