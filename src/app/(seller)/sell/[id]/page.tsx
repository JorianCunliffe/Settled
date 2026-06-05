import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getPropertyWorkflowState } from "@/lib/workflow-engine";
import { prisma } from "@/lib/prisma";
import { formatCurrency, formatCurrencyRange } from "@/lib/utils";

const stateConfig = {
  locked: { label: "Locked", className: "bg-slate-100 text-slate-500" },
  available: { label: "Ready", className: "bg-blue-100 text-blue-700" },
  in_progress: { label: "In Progress", className: "bg-amber-100 text-amber-700" },
  awaiting: { label: "Awaiting", className: "bg-purple-100 text-purple-700" },
  complete: { label: "Complete", className: "bg-green-100 text-green-700" },
} as const;

export default async function PropertyWorkflowPage({
  params,
}: {
  params: { id: string };
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/sign-in");

  const property = await prisma.property.findUnique({
    where: { id: params.id, sellerId: user.id },
    select: {
      id: true,
      addressLine: true,
      suburb: true,
      state: true,
      postcode: true,
      status: true,
    },
  });

  if (!property) notFound();

  const workflowState = await getPropertyWorkflowState(params.id, "seller");
  const { stages, financialPosition, workflowName, currentStageKey } = workflowState;

  return (
    <div className="min-h-screen bg-slate-50">
      <nav className="border-b border-slate-200 bg-white px-6 py-4">
        <div className="mx-auto flex max-w-6xl items-center gap-4">
          <Link
            href="/sell"
            className="text-sm text-slate-500 hover:text-slate-700"
          >
            ← Back to dashboard
          </Link>
          <span className="text-slate-300">|</span>
          <span className="font-semibold text-slate-900">
            {property.addressLine}, {property.suburb}
          </span>
        </div>
      </nav>

      <main className="mx-auto max-w-4xl space-y-8 px-6 py-10">
        {/* Header */}
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">
              {property.addressLine}
            </h1>
            <p className="text-slate-500">
              {property.suburb} {property.state} {property.postcode}
            </p>
            <p className="mt-1 text-sm text-slate-400">{workflowName}</p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium capitalize text-slate-600">
            {property.status.replace(/_/g, " ")}
          </span>
        </div>

        {/* Stages */}
        <div className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">
            Workflow stages
          </h2>
          {stages.map((stage, index) => {
            const config = stateConfig[stage.state];
            const isActive = stage.key === currentStageKey;
            return (
              <div
                key={stage.key}
                className={[
                  "rounded-xl border bg-white p-5",
                  isActive ? "border-brand-300 shadow-sm" : "border-slate-200",
                  stage.state === "locked" ? "opacity-60" : "",
                ].join(" ")}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-medium text-slate-600">
                      {index + 1}
                    </span>
                    <div>
                      <p className="font-medium text-slate-900">{stage.name}</p>
                      <p className="text-sm text-slate-500">{stage.description}</p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${config.className}`}
                  >
                    {config.label}
                  </span>
                </div>

                {stage.state !== "locked" && stage.gateConditions.length > 0 && (
                  <div className="mt-4 space-y-1.5 border-t border-slate-100 pt-4">
                    {stage.gateConditions.map((gc) => (
                      <div key={gc.key} className="flex items-center gap-2 text-sm">
                        <span
                          className={gc.satisfied ? "text-green-500" : "text-slate-300"}
                        >
                          {gc.satisfied ? "✓" : "○"}
                        </span>
                        <span
                          className={gc.satisfied ? "text-slate-600" : "text-slate-400"}
                        >
                          {gc.description}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Financial position */}
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-400">
            Financial position
          </h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div>
              <p className="text-xs text-slate-500">Finance facility</p>
              <p className="mt-0.5 font-semibold text-slate-900">
                {formatCurrency(financialPosition.facilityApproved)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Drawn to date</p>
              <p className="mt-0.5 font-semibold text-slate-900">
                {formatCurrency(financialPosition.drawnToDate)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Remaining facility</p>
              <p className="mt-0.5 font-semibold text-slate-900">
                {formatCurrency(financialPosition.remainingFacility)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Est. sale price</p>
              <p className="mt-0.5 font-semibold text-slate-900">
                {formatCurrencyRange(
                  financialPosition.estimatedSalePrice.low,
                  financialPosition.estimatedSalePrice.high
                )}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Est. remaining costs</p>
              <p className="mt-0.5 font-semibold text-slate-900">
                {formatCurrencyRange(
                  financialPosition.estimatedRemainingCosts.low,
                  financialPosition.estimatedRemainingCosts.high
                )}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Est. net proceeds</p>
              <p className="mt-0.5 font-semibold text-brand-700">
                {formatCurrencyRange(
                  financialPosition.estimatedNetProceeds.low,
                  financialPosition.estimatedNetProceeds.high
                )}
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
