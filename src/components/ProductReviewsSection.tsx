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

export function ProductReviewsSection({
  reviews,
  productId,
}: {
  reviews: ReviewItem[];
  productId: string;
}) {
  const averageRating =
    reviews.length > 0
      ? (reviews.reduce((acc, r) => acc + r.rating, 0) / reviews.length).toFixed(1)
      : "5.0";

  return (
    <section className="rounded-3xl bg-white border border-slate-200/80 p-6 sm:p-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-100">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Verified Customer Reviews
          </h2>
          <div className="flex items-center gap-2 mt-1">
            <div className="flex items-center text-amber-400">
              {[...Array(5)].map((_, i) => (
                <Star key={i} className="w-4 h-4 fill-amber-400 text-amber-400" />
              ))}
            </div>
            <span className="text-sm font-extrabold text-slate-900">{averageRating} out of 5</span>
            <span className="text-xs text-slate-400">({reviews.length} reviews)</span>
          </div>
        </div>
      </div>

      {reviews.length === 0 ? (
        <div className="py-12 text-center text-slate-400 space-y-2">
          <MessageSquare className="w-10 h-10 mx-auto text-slate-300" />
          <p className="text-sm font-semibold text-slate-700">No reviews yet for this product</p>
          <p className="text-xs text-slate-400">Be the first verified customer to leave feedback.</p>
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
                <div className="flex text-amber-400">
                  {[...Array(rev.rating)].map((_, i) => (
                    <Star key={i} className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                  ))}
                </div>
              </div>

              {rev.title && (
                <h4 className="text-sm font-bold text-slate-900">{rev.title}</h4>
              )}

              <p className="text-xs text-slate-600 leading-relaxed">{rev.content}</p>

              <div className="text-[10px] text-slate-400 pt-2 border-t border-slate-200/40">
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
