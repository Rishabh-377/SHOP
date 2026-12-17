import { afterEach, describe, expect, it, vi } from "vitest";
import { runCommerceMaintenance } from "../commerce-maintenance";
import { runRazorpayMaintenance } from "../razorpay-maintenance";
import { prepareRazorpay } from "../razorpay-checkout";
import { issueDispatchDocument } from "../indian-documents";
import { sendIdentityMail } from "../identity-mail";

afterEach(() => vi.unstubAllEnvs());
describe("public demo operational entry points", () => {
  it("blocks jobs, payments, invoice issuance and external mail before accessing services", async () => {
    vi.stubEnv("SHOP_ENV", "public-demo");
    await expect(runCommerceMaintenance()).rejects.toThrow("disabled");
    await expect(runRazorpayMaintenance(null as never, null as never, new Date(), null as never)).rejects.toThrow("disabled");
    await expect(prepareRazorpay(null as never, null, null as never, null as never)).rejects.toThrow("disabled");
    await expect(issueDispatchDocument(null as never, null as never, "fixture")).resolves.toBe(false);
    await expect(sendIdentityMail("fixture@example.test", "fixture", "fixture")).resolves.toBe(false);
  });
});
