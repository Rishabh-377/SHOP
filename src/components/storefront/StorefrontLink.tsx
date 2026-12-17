import Link from "next/link";
import type { ReactNode } from "react";

export function StorefrontLink({ preview, href, children, ...presentation }: {
  preview?: boolean; href: string; children: ReactNode; className?: string;
  "aria-current"?: "page"; "aria-label"?: string;
}) {
  if (preview) {
    const { className } = presentation;
    return <span className={className} data-preview-inactive>{children}</span>;
  }
  return <Link href={href} rel={href.startsWith("https://") ? "noopener noreferrer" : undefined} {...presentation}>{children}</Link>;
}
