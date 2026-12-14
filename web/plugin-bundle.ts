import { execFileSync } from "node:child_process";
import type { Plugin } from "vite";

// A self-hosted install works before a public release. Ship just the local
// marketplace, not the repository, deployment config or employee credentials.
const pluginArchive = "assets/tovahive-codex.tar.gz";
export function buildMarketplace(root: string) {
  const files = [
    ".agents/plugins/marketplace.json",
    "plugins/tovahive/plugin.json",
    "plugins/tovahive/hooks/hooks.json",
    "plugins/tovahive/skills/tovahive/SKILL.md",
    "plugins/tovahive/assets/tovahive.svg",
    "LICENSE",
  ];
  // Avoid embedding the build machine's username, group or extended attributes.
  const owner = execFileSync("tar", ["--version"], { encoding: "utf8" }).includes("bsdtar")
    ? ["--uid", "0", "--gid", "0", "--uname", "root", "--gname", "root"]
    : ["--owner=0", "--group=0", "--numeric-owner"];
  return execFileSync("tar", ["--format", "ustar", ...owner, "-czf", "-", ...files], {
    cwd: root, env: { ...process.env, COPYFILE_DISABLE: "1" },
  });
}

export function codexMarketplace(root: string, prefix: string): Plugin {
  return {
    name: "tovahive-codex-marketplace",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: pluginArchive, source: buildMarketplace(root) });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url !== prefix + "/" + pluginArchive) return next();
        res.setHeader("Content-Type", "application/gzip");
        res.end(buildMarketplace(root));
      });
    },
  };
}
