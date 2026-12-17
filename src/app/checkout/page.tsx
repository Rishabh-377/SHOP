import { publicDemoRequested } from "../../../scripts/public-demo-config.cjs";
import CheckoutClient from "./CheckoutClient";
import { DemoCheckout } from "@/components/public-demo/DemoCheckout";
export const dynamic = "force-dynamic";
export default function CheckoutPage() {
  return publicDemoRequested() ? <DemoCheckout /> : <CheckoutClient />;
}
