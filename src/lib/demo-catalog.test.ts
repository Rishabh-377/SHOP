import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const catalog = require("../../scripts/demo-catalog.cjs") as [string, string, string, [string, number, string, string][]][];
const studies = require("../../scripts/demo-illustrations.cjs") as Record<string, string>;

describe("synthetic catalog images", () => {
  it("references a distinct local WebP for every demo product", () => {
    const images = catalog.flatMap(category => category[3].map(product => product[3]));
    expect(images).toHaveLength(56);
    expect(new Set(images).size).toBe(images.length);
    for (const name of images) {
      expect(name).toMatch(/^[a-z0-9-]+$/);
      expect(studies[name] || ["travel-tumbler", "lavender-eye-pillow", "pocket-repair-kit"].includes(name)).toBeTruthy();
      const bytes = readFileSync(join(process.cwd(), "public", "demo", name + ".webp"));
      expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
      expect(bytes.toString("ascii", 8, 12)).toBe("WEBP");
    }
  });
});
