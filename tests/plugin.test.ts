import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { buildMarketplace } from "../web/plugin-bundle";

test("the dashboard delivers a standalone, credential-free Codex marketplace", () => {
  const root = new URL("../", import.meta.url);
  const archive = buildMarketplace(fileURLToPath(root));
  const files = execFileSync("tar", ["-tzf", "-"], { input: archive, encoding: "utf8" }).trim().split(/\r?\n/);
  const source = (file: string) => {
    const content = execFileSync("tar", ["-xOzf", "-", file], { input: archive, encoding: "utf8" });
    assert.equal(content, readFileSync(new URL(file, root), "utf8"));
    return content;
  };
  const catalog = ".agents/plugins/marketplace.json";
  const market = JSON.parse(source(catalog));
  assert.equal(market.name, "tovahub");
  assert.equal(market.plugins.length, 1);
  const entry = market.plugins[0];
  assert.deepEqual(entry.source, { source: "local", path: "./plugins/tovahive" });
  const base = entry.source.path.slice(2);
  const manifest = base + "/plugin.json";
  const plugin = JSON.parse(source(manifest));
  assert.equal(plugin.name, "tovahive");
  assert.equal(entry.name, plugin.name);
  const settings = plugin.extensions["com.openai"];
  const skill = base + "/skills/tovahive/SKILL.md";
  const hooks = base + "/" + settings.hooks.slice(2);
  const logo = base + "/" + settings.interface.logo.slice(2);
  assert.deepEqual(files.sort(), ["LICENSE", catalog, manifest, skill, hooks, logo].sort());
  assert.match(source(skill), /^---\r?\nname: tovahive\r?\n/);
  assert.match(source(logo), /^<svg/);
  assert.deepEqual(JSON.parse(source(hooks)), JSON.parse(readFileSync(new URL(hooks, root), "utf8")));
});
