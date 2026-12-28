import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const distDir = path.join(root, "dist");

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });

execFileSync(path.join(root, "node_modules", ".bin", "tsc"), ["-p", path.join(root, "tsconfig.json")], {
  stdio: "inherit"
});

fs.copyFileSync(path.join(root, "manifest.json"), path.join(distDir, "manifest.json"));
for (const file of fs.readdirSync(path.join(root, "public"))) {
  fs.copyFileSync(path.join(root, "public", file), path.join(distDir, file));
}

console.log("Built unpacked MV3 extension into extension/dist/");
