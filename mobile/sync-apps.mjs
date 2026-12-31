import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
function run(args, cwd = root) {
  const result = spawnSync(process.execPath, args, { cwd, stdio: "inherit" });
  if (result.error || result.status !== 0) throw result.error || new Error("Build step failed.");
}
run(["mobile/bundle-native.mjs"]);
run(["mobile/build-apps.mjs"]);
for (const flavor of ["buyer", "restaurant", "rider"]) {
  const project = path.join(root, "mobile/apps", flavor);
  run(["./node_modules/@capacitor/cli/bin/capacitor", "sync"], project);
  // Keep generated paths project-relative when node_modules is a local junction.
  for (const [file, replacement] of [
    ["android/capacitor.settings.gradle", "../node_modules"],
    ["ios/App/Podfile", "../../node_modules"],
  ]) {
    const target = path.join(project, file);
    const content = await readFile(target, "utf8");
    const normalized = content.replace(/(?:\.\.\/)+buyer\/node_modules/g, replacement);
    if (normalized !== content) await writeFile(target, normalized);
  }
}
