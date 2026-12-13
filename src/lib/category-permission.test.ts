import { expect, it, vi } from "vitest";
import { saveCategory } from "@/app/admin/catalog-actions";

const mocks = vi.hoisted(() => ({ entry: vi.fn(), mutation: vi.fn(), write: vi.fn() }));
vi.mock("./auth", () => ({ getCurrentAdmin: mocks.entry }));
vi.mock("./staff-security", () => ({ authorizeStaffMutation: mocks.mutation }));
vi.mock("./stock-transaction", () => ({ stockTransaction: (callback: (tx: unknown) => unknown) => callback({
  category: { create: mocks.write },
}) }));
vi.mock("./audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(path); } }));

it("authorizes categories independently from coupons at both boundaries", async () => {
  const staff = { userId: "catalog-fixture" };
  mocks.entry.mockImplementation(async permission => permission === "categories.write" ? staff : null);
  const form = new FormData();
  form.set("name", "Fixture category");
  form.set("description", "");
  form.set("id", "");
  mocks.mutation.mockResolvedValue(false);
  await expect(saveCategory(form)).rejects.toThrow("result=conflict");
  expect(mocks.entry).toHaveBeenCalledWith("categories.write");
  expect(mocks.mutation).toHaveBeenCalledWith(expect.anything(), staff, "categories.write");
  expect(mocks.write).not.toHaveBeenCalled();
  mocks.mutation.mockResolvedValue(true);
  mocks.write.mockResolvedValue({ id: "fixture" });
  await expect(saveCategory(form)).rejects.toThrow("result=saved");
  expect(mocks.write).toHaveBeenCalledTimes(1);
});
