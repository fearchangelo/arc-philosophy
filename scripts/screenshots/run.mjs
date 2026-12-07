// One command: start the mock backend, capture, stop it.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const mock = spawn(process.execPath, [path.join(HERE, "mock-backend.mjs")], {
  stdio: ["ignore", "inherit", "inherit"],
  env: process.env,
});
await new Promise((r) => setTimeout(r, 1500));
// `node run.mjs devices` runs the device-matrix pass instead.
const script = process.argv[2] === "devices" ? "devices.mjs" : "capture.mjs";
const capture = spawn(process.execPath, [path.join(HERE, script)], {
  stdio: "inherit",
  env: process.env,
});
const code = await new Promise((resolve) => capture.on("exit", resolve));
mock.kill();
process.exit(code ?? 1);
