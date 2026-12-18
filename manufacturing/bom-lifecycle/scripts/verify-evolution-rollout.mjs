import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const scripts = dirname(fileURLToPath(import.meta.url));
const platform = resolve(
  process.env.BOM_PLATFORM_DIR ?? resolve(scripts, "../../../../xpert"),
);
const requireHost = createRequire(resolve(platform, "package.json"));
const docker = (...args) =>
  execFileSync("docker", args, { encoding: "utf8" }).trim();
const container = docker(
  "run",
  "-d",
  "--rm",
  "--pull",
  "never",
  "-p",
  "127.0.0.1::5432",
  "--tmpfs",
  "/var/lib/postgresql/data",
  "-e",
  "POSTGRES_HOST_AUTH_METHOD=trust",
  "postgres:16-alpine",
);
try {
  const port = docker("port", container, "5432/tcp").split(":").at(-1);
  for (let i = 0; i < 30; i++) {
    try {
      docker("exec", container, "pg_isready", "-h", "127.0.0.1");
      break;
    } catch {
      await delay(1000);
    }
  }
  execFileSync(
    process.execPath,
    [
      requireHost.resolve("jest/bin/jest"),
      "--config",
      "packages/server-ai/jest.config.ts",
      "--roots",
      scripts,
      "--modulePaths",
      resolve(platform, "node_modules"),
      "--runInBand",
      "--runTestsByPath",
      resolve(scripts, "evolution-rollout.spec.js"),
    ],
    {
      cwd: platform,
      stdio: "inherit",
      env: {
        ...process.env,
        BOM_PLATFORM_DIR: platform,
        BOM_ROLLOUT_PORT: port,
      },
    },
  );
} finally {
  docker("stop", container);
}
