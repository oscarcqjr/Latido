// Entrada normalizada v1. El motor nunca necesita identidad ni metadatos.
export type Sample = Readonly<{ t: string; bpm: number }>;
export type Point = Readonly<{ second: number; bpm: number }>;
export type Distribution = {
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  mean: number;
  iqr: number;
  mad: number;
};
export type WindowSummary = {
  offsetSeconds: number;
  durationSeconds: number;
  coveredSeconds: number;
  samples: number;
  bpm: Distribution | null;
  medianChangeBpm: number | null;
};
export type TemporalReport = {
  durationSeconds: number;
  coveredSeconds: number;
  unknownSeconds: number;
  gaps: number;
  maxIntervalSeconds: number;
  windowSeconds: number;
  emptyWindows: number;
  bpm: Distribution;
  windows: WindowSummary[];
};
export type Finding = {
  kind: "uncertainty" | "anomaly" | "contradiction";
  code:
    | "insufficient_samples"
    | "invalid_bpm"
    | "invalid_time"
    | "sample_limit"
    | "gap"
    | "sparse_window"
    | "outlying_change"
    | "plateau"
    | "periodic"
    | "short_series"
    | "outside_policy";
  explanation: string;
  count: number;
};
