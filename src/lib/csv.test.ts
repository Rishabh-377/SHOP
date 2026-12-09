import { expect, it } from "vitest";
import { encodeCsv } from "./csv";
import { reportingPeriod } from "./reporting-period";

it("escapes CSV cells and neutralizes spreadsheet formulas", () => {
  const formulas = ["=SUM(A1)", "+CMD", "-CMD", "@CMD", "  =CMD", "\tordinary"];
  expect(encodeCsv([formulas])).toBe(formulas.map(item => `"'${item}"`).join(",") + "\r\n");
  expect(encodeCsv([['a,b "quoted"', -1, 400n]])).toBe('"a,b ""quoted""","-1","400"\r\n');
});

it("rejects invalid, future, or overlong custom report dates and includes the current UTC day", () => {
  const now = new Date("2025-01-15T21:30:00Z");
  expect(reportingPeriod({ period: "7" }, now)).toMatchObject({ start: "2025-01-09", end: "2025-01-15" });
  expect(reportingPeriod({ period: "custom", start: "2024-02-31", end: "2025-01-13" }, now)).toBeNull();
  expect(reportingPeriod({ period: "custom", start: "2024-09-01", end: "2025-01-13" }, now)).toBeNull();
  expect(reportingPeriod({ period: "custom", start: "2025-01-15", end: "2025-01-16" }, now)).toBeNull();
});

it("rejects malformed catalog input and duplicate SKUs case-insensitively", async () => {
  const { catalogColumns, parseCatalog } = await import("./catalog-import");
  expect(parseCatalog('"unclosed').errors).toContain("Invalid CSV quoting.");
  const fields = ["SKU-10", "test-product", "Product", "Example", 1000, 10, "", "/demo/kettle.webp", true];
  expect(parseCatalog(encodeCsv([catalogColumns, fields, ["sku-10", "different", ...fields.slice(2)]])).errors[0]).toMatch(/duplicate SKU/);
  expect(parseCatalog(encodeCsv([catalogColumns, [...fields.slice(0, 7), "https://outside.example/image.jpg", true]])).errors[0]).toMatch(/image_path/);
});
