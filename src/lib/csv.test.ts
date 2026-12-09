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
