import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
const gameFailures = new Set(["script_syntax", "script_runtime", "empty_game", "blocked_resource", "page_load"]);
// Only the HTML crosses the container boundary. No host directory, env or network.
export async function testStartup(html, onFailure = () => {}) {
  const name = "djinnia-check-" + randomUUID();
  const child = spawn(
    "docker",
    [
      "run",
      "--rm",
      "--name",
      name,
      "--network",
      "none",
      "--read-only",
      "--cap-drop",
      "ALL",
      "--security-opt",
      "no-new-privileges",
      "--memory",
      "768m",
      "--cpus",
      "1",
      "--pids-limit",
      "128",
      "--tmpfs",
      "/tmp:rw,nosuid,size=256m",
      "--shm-size",
      "128m",
      "-i",
      "djinnia-validator:1",
    ],
    { env: { PATH: process.env.PATH }, stdio: ["pipe", "pipe", "ignore"] },
  );
  return await new Promise((resolve) => {
    let output = "",
      settled = false;
    const finish = (failure) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const cleanup = spawn("docker", ["rm", "-f", name], {
        env: { PATH: process.env.PATH },
        stdio: "ignore",
      });
      cleanup.on("error", () => {});
      if (failure) onFailure(failure);
      resolve(!failure);
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish({ validatorReason: "timeout" });
    }, 20000);
    child.on("error", () => finish({ validatorReason: "spawn_error" }));
    child.stdout.on("data", (b) => {
      output += b;
      if (output.length > 100) child.kill("SIGKILL");
    });
    child.on("close", (code) => finish(code === 0 && output === "OK" ? null
      : { validatorReason: code === 0 && gameFailures.has(output) ? output : "runner_error", exitCode: code }));
    child.stdin.on("error", () => {});
    child.stdin.end(html);
  });
}
