import { cp, mkdir, writeFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const flavors = {
  buyer: { name: "Jovick Dine", id: "com.jovick.dine", start: "index.html" },
  restaurant: { name: "Jovick Restaurant", id: "com.jovick.restaurant", start: "restaurant-dashboard.html" },
  rider: { name: "Jovick Rider", id: "com.jovick.rider", start: "rider/index.html" },
};
const publicDirs = ["scripts", "styles", "images", "icons", "rider", "app-icons"];
const publicFiles = (await readdir(root)).filter((f) =>
  f.endsWith(".html") || f.endsWith(".webmanifest") || f === "app-sw.js");
for (const [flavor, app] of Object.entries(flavors)) {
  const project = path.join(root, "mobile", "apps", flavor);
  const www = path.join(project, "www");
  await mkdir(www, { recursive: true });
  for (const dir of publicDirs) await cp(path.join(root, dir), path.join(www, dir), { recursive: true });
  for (const file of publicFiles) await cp(path.join(root, file), path.join(www, file));
  if (flavor !== "buyer") {
    // Capacitor loads index.html first. Keep the website's home at another path.
    await cp(path.join(www, "index.html"), path.join(www, "home.html"));
    await writeFile(path.join(www, "index.html"),
      `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=./${app.start}"></head><body><a href="./${app.start}">Open ${app.name}</a></body></html>`);
  }
  const version = "7.4.3";
  await writeFile(path.join(project, "capacitor.config.json"), JSON.stringify({
    appId: app.id, appName: app.name, webDir: "www",
    ...(flavor === "rider" ? { android: { useLegacyBridge: true } } : {}),
  }, null, 2));
  await writeFile(path.join(project, "package.json"), JSON.stringify({
    name: "jovick-" + flavor, version: "0.1.0", private: true,
    dependencies: { "@capacitor/core": version, "@capacitor/android": version, "@capacitor/ios": version,
      "@capacitor/geolocation": "7.1.8", "@capacitor/local-notifications": "7.0.7", "esbuild": "0.25.0",
      ...(flavor === "rider" ? { "@capacitor-community/background-geolocation": "1.3.2",
        "@capacitor-firebase/messaging": "7.5.0", firebase: "11.10.0" } : {}) },
    devDependencies: { "@capacitor/cli": version },
  }, null, 2));
}
console.log("Prepared buyer, restaurant and rider Capacitor projects in mobile/apps.");
