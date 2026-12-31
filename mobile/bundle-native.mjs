import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const buyer = path.join(root, "mobile/apps/rider");
const require = createRequire(path.join(buyer, "package.json"));
const { build } = require("esbuild");
await build({
  entryPoints: [path.join(root, "mobile/native-bridge-entry.mjs")],
  outfile: path.join(root, "scripts/native-bridge.bundle.mjs"),
  nodePaths: [path.join(buyer, "node_modules")],
  bundle: true, format: "esm", platform: "browser", target: "es2022",
});
