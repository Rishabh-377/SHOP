import { Star, CheckCircle, MessageSquare } from "lucide-react";

interface ReviewItem {
  id: string;
  authorName: string;
  rating: number;
  title?: string | null;
  content: string;
  isVerified: boolean;
  createdAt: Date;
}

function RatingStars({ rating }: { rating: number }) {
  const safe = Math.max(0, Math.min(5, Number.isFinite(rating) ? rating : 0));
  return <span aria-hidden="true" className="inline-flex gap-0.5 text-amber-500">
    {Array.from({ length: 5 }, (_, index) => <span key={index} className="relative inline-flex">
      <Star className="h-4 w-4 text-slate-400" />
      <span className="absolute inset-0 overflow-hidden" style={{ width: `${Math.max(0, Math.min(1, safe - index)) * 100}%` }}>
        <Star className="h-4 w-4 fill-amber-500 text-amber-500" />
      </span>
    </span>)}
  </span>;
}

export function ProductReviewsSection({
  reviews,
  productId,
}: {
  reviews: ReviewItem[];
  productId: string;
}) {
  const averageRating = reviews.length > 0
    ? reviews.reduce((acc, r) => acc + r.rating, 0) / reviews.length
    : null;

  return (
    <section className="rounded-3xl bg-white border border-slate-200/80 p-6 sm:p-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-100">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Customer reviews
          </h2>
          {averageRating !== null && <div className="flex items-center gap-2 mt-1">
            <RatingStars rating={Number(averageRating.toFixed(1))} />
            <span className="text-sm font-extrabold text-slate-900">{averageRating.toFixed(1)} out of 5</span>
            <span className="text-xs text-slate-700">({reviews.length} {reviews.length === 1 ? "review" : "reviews"})</span>
          </div>}
        </div>
      </div>

      {reviews.length === 0 ? (
        <div className="py-12 text-center text-slate-700 space-y-2">
          <MessageSquare className="w-10 h-10 mx-auto text-slate-300" />
          <p className="text-sm font-semibold text-slate-700">No reviews yet for this product</p>
          <p className="text-xs text-slate-700">Be the first verified customer to leave feedback.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {reviews.map((rev) => (
            <div
              key={rev.id}
              className="rounded-2xl border border-slate-100 bg-slate-50/50 p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-slate-900">{rev.authorName}</span>
                  {rev.isVerified && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                      <CheckCircle className="w-3 h-3" />
                      Verified Owner
                    </span>
                  )}
                </div>
                <span><RatingStars rating={rev.rating} /><span className="sr-only">{rev.rating} out of 5</span></span>
              </div>

              {rev.title && (
                <h4 className="text-sm font-bold text-slate-900">{rev.title}</h4>
              )}

              <p className="text-xs text-slate-600 leading-relaxed">{rev.content}</p>

              <div className="text-[10px] text-slate-700 pt-2 border-t border-slate-200/40">
                Reviewed on{" "}
                {new Date(rev.createdAt).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
