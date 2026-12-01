import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const temporary = mkdtempSync(join(tmpdir(), "frontend-onboarding-"));

function run(args, extraEnvironment = {}) {
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, ...extraEnvironment },
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

try {
  const compiler = require.resolve("typescript/bin/tsc");
  const compiled = run([
    compiler,
    "--strict",
    "--skipLibCheck",
    "--target",
    "ES2022",
    "--module",
    "commonjs",
    "--moduleResolution",
    "node",
    "--lib",
    "ES2022,DOM",
    "--outDir",
    temporary,
    "--rootDir",
    "src/app",
    "src/app/models/user-preferences.model.ts",
    "src/app/utils/preferences-storage.ts",
    "src/app/utils/planner-request.ts",
    "src/app/utils/district-lookup.ts",
    "src/app/services/mock-plan.ts",
    "src/app/i18n/translations.ts",
  ]);
  process.exitCode =
    compiled === 0
      ? run(["--test", "tests/onboarding.logic.test.cjs"], {
          ONBOARDING_TEST_BUILD: temporary,
        })
      : compiled;
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  console.error("Run npm install in the frontend directory first.");
  process.exitCode = 1;
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
