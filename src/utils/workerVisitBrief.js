export const workerVisitPlanBucket = "worker-visit-plans";

export function visitBriefUnavailable(error) {
  return ["42P01", "42883", "PGRST202", "PGRST205"].includes(error?.code);
}
