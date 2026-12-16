"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

export function RouteFrame({ children }: { children: ReactNode }) {
  const path = usePathname();
  const utility = /^\/(?:wishlist|checkout|account|orders|login|register|forgot-password|reset-password|verify-email|contact|faq|policies)(?:\/|$)/.test(path);
  return <div id="storefront-content" tabIndex={-1} className={"flex-1 flex flex-col" + (utility ? " shop-utility" : "")}>{children}</div>;
}
