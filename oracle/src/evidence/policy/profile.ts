export const profile = Object.freeze({
  policyId: "latido-evidence-policy",
  policyVersion: "0.1.0",
  reportVersion: 1,
  analysisVersion: 1,
  mode: "experimental",
  windowSeconds: 30,
  lagSeconds: 0,
  jointPercent: 80,
  positivePercent: 50,
  minPairs: 12,
  minRun: 6,
} as const);
