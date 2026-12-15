export type MovementInterval = Readonly<{
  start: string;
  end: string;
  steps: number | null;
  cadenceMilliSpm: number | null;
}>;
export type MovementEvidenceV1 = Readonly<{
  version: 1;
  modality: "walking" | "running";
  intervals: readonly MovementInterval[];
}>;
export type Observation = "reported_zero" | "reported_movement" | "conflicting";
export type Segment = Readonly<{
  start: number;
  end: number;
  steps: number | null;
  cadenceMilliSpm: number | null;
  observation: Observation;
}>;
export type MovementSeries = Readonly<{
  modality: MovementEvidenceV1["modality"];
  segments: readonly Segment[];
}>;
export type WindowSeconds = 15 | 30 | 60;
export type LagSeconds = 0 | 15 | 30 | 60 | 90;
