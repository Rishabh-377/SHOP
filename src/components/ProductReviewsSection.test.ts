import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProductReviewsSection } from "./ProductReviewsSection";

const review = { id: "review", authorName: "Synthetic reader", rating: 3, content: "Useful", isVerified: false, createdAt: new Date("2026-01-01T12:00:00Z") };
const render = (reviews: typeof review[]) => renderToStaticMarkup(createElement(ProductReviewsSection, { reviews, productId: "fixture" }));

describe("product review summaries", () => {
  it("shows no rating or verified claim for an empty collection", () => {
    const html = render([]);
    expect(html).toContain("No reviews yet");
    expect(html).not.toContain("out of 5");
    expect(html).not.toContain("Verified Owner");
    expect(html).not.toContain("fill-amber-500");
  });
  it("shows the real average and only marks verified owners", () => {
    const html = render([review, { ...review, id: "second", rating: 4, isVerified: true }]);
    expect(html).toContain("3.5 out of 5");
    expect(html.match(/Verified Owner/g)).toHaveLength(1);
    expect(html).toContain("2 reviews");
    expect(html).toContain("width:50%");
  });
});
