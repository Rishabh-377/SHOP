import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("sets the PostgreSQL child locale and surfaces a fatal startup error", () => {
  const directory = mkdtempSync(join(tmpdir(), "shop-launcher-test-"));
  const launcher = fileURLToPath(new URL("../../scripts/staging.cjs", import.meta.url));
  const bin = (name: string, contents: string) =>
    writeFileSync(join(directory, name), `#!/bin/sh\nset -eu\n${contents}\n`, { mode: 0o700 });

  try {
    // No app files are needed to exercise startup before the build.
    bin("git", "exit 0");
    const checkEnvironment = [
      'test "$LC_ALL" = C',
      'test "$LANG" = C',
      'test -z "${STRIPE_SECRET_KEY-}"',
      'test -z "${DATABASE_URL-}"',
    ].join("\n");
    bin("initdb", checkEnvironment);
    bin("postgres", checkEnvironment);
    bin("pg_ctl", [
      checkEnvironment,
      'test "$3" = -l',
      'printf "%s\\n" "FATAL: could not create any TCP/IP sockets" "HINT: Check the staging port." > "$4"',
      'exit 1',
    ].join("\n"));

    const result = spawnSync(process.execPath, [launcher, "start", "--fixture"], {
      encoding: "utf8",
      timeout: 10_000,
      env: {
        ...process.env,
        PATH: [directory, process.env.PATH].join(delimiter),
        TMPDIR: directory,
        SHOP_POSTGRES_BIN: directory,
        LC_ALL: "en_US.UTF-8",
        LANG: "en_US.UTF-8",
        STRIPE_SECRET_KEY: "fixture-parent-only",
        DATABASE_URL: "fixture-parent-database",
      },
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("PostgreSQL startup failed (LC_ALL=C)");
    expect(result.stderr).toMatch(/Log: .*postgres\.log/);
    expect(result.stderr).toContain("FATAL: could not create any TCP/IP sockets");
    expect(result.stderr).toContain("HINT: Check the staging port.");
    expect(result.stderr).not.toContain("fixture-parent");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
