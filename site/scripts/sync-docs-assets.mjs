import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const siteRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const repoRoot = process.env.NIX_AGENT_REPO_ROOT
  ? path.resolve(process.env.NIX_AGENT_REPO_ROOT)
  : path.resolve(siteRoot, "..");
const destDir = path.join(siteRoot, "public");
mkdirSync(destDir, { recursive: true });

for (const asset of ["banner.png", "demo.gif"]) {
  const src = path.join(repoRoot, "assets", asset);
  const dest = path.join(destDir, asset);
  if (!existsSync(src)) {
    console.error(`Missing docs asset: ${src}`);
    process.exit(1);
  }
  copyFileSync(src, dest);
  console.log(`Synced ${src} -> ${dest}`);
}
