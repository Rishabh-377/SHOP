"use client";

import { useState, useTransition } from "react";
import { updateOrderFulfillmentStatus } from "@/app/admin/actions";
import { FulfillmentStatus } from "@/types/enums";
import { Truck, CheckCircle2, Loader2, PackageCheck, XCircle } from "lucide-react";

interface OrderFulfillmentButtonProps {
  orderId: string;
  currentStatus: FulfillmentStatus;
}

export function OrderFulfillmentButton({
  orderId,
  currentStatus,
}: OrderFulfillmentButtonProps) {
  const [isPending, startTransition] = useTransition();
  const [status, setStatus] = useState<FulfillmentStatus>(currentStatus);

  const handleStatusChange = (newStatus: FulfillmentStatus) => {
    startTransition(async () => {
      const result = await updateOrderFulfillmentStatus(orderId, newStatus);
      if (result.success && result.status) {
        setStatus(result.status as FulfillmentStatus);
      } else if (result.error) {
        alert(result.error);
      }
    });
  };

  return (
    <div className="inline-flex items-center gap-1.5">
      <select
        value={status}
        disabled={isPending}
        onChange={(e) => handleStatusChange(e.target.value as FulfillmentStatus)}
        className={`text-xs font-semibold rounded-lg px-2.5 py-1.5 border shadow-sm cursor-pointer transition-colors focus:outline-none focus:ring-1 ${
          status === "DELIVERED"
            ? "bg-emerald-50 text-emerald-800 border-emerald-300 focus:ring-emerald-500"
            : status === "SHIPPED"
            ? "bg-blue-50 text-blue-800 border-blue-300 focus:ring-blue-500"
            : status === "PROCESSING"
            ? "bg-indigo-50 text-indigo-800 border-indigo-300 focus:ring-indigo-500"
            : status === "CANCELLED"
            ? "bg-red-50 text-red-800 border-red-300 focus:ring-red-500"
            : "bg-amber-50 text-amber-800 border-amber-300 focus:ring-amber-500"
        } disabled:opacity-50`}
        aria-label="Change order fulfillment status"
      >
        <option value={FulfillmentStatus.UNFULFILLED}>Unfulfilled</option>
        <option value="PROCESSING">Processing</option>
        <option value={FulfillmentStatus.SHIPPED}>Shipped</option>
        <option value={FulfillmentStatus.DELIVERED}>Delivered</option>
        <option value={FulfillmentStatus.CANCELLED}>Cancelled</option>
      </select>

      {isPending && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-500" />}
    </div>
  );
}
