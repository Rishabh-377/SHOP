import Link from "next/link";
import type { PointerEventHandler, ReactNode } from "react";

export function StorefrontLink({ preview, href, children, ...presentation }: {
  preview?: boolean; href: string; children: ReactNode; className?: string; onPointerEnter?: PointerEventHandler<HTMLElement>; "data-pointer-surface"?: string;
  "aria-current"?: "page"; "aria-label"?: string;
}) {
  if (preview) {
    const { className, onPointerEnter } = presentation;
    return <span className={className} onPointerEnter={onPointerEnter} data-pointer-surface={presentation["data-pointer-surface"]} data-preview-inactive>{children}</span>;
  }
  return <Link href={href} rel={href.startsWith("https://") ? "noopener noreferrer" : undefined} {...presentation}>{children}</Link>;
}
