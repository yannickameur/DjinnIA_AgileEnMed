import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

let commit = "";
try {
  const sha = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: new URL(".", import.meta.url),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
  if (/^[a-f0-9]{40}$/.test(sha)) commit = sha;
} catch {
  // Source archives can be built without Git.
}

const { version } = JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8"));

export default defineConfig({
  define: {
    __BUILD_COMMIT__: JSON.stringify(commit),
    __BUILD_RELEASE__: JSON.stringify(version),
  },
  server: { proxy: { "/api": "http://localhost:3000" } },
});
