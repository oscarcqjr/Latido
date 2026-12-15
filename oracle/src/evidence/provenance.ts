type State = "verified" | "unverified" | "unknown" | "failed";
export type Guarantees = Readonly<{
  deliveryOrigin: State;
  providerAuthorization: State;
  measurementIntegrity: State;
  captureFreshness: State;
  sessionBinding: State;
}>;
export type ProvenanceAssessment = Guarantees & {
  readonly level: "P0" | "P1" | "P2" | "P3" | "P4";
};

// Clasifica supuestos de verificación para pruebas internas. No verifica
// certificados, proveedores ni identidad y no recibe objetos de importación.
export function classifyGuarantees(g: Guarantees): ProvenanceAssessment {
  let level: ProvenanceAssessment["level"] = "P0";
  if (g.deliveryOrigin === "verified" && !Object.values(g).includes("failed")) {
    level = "P1";
    if (g.providerAuthorization === "verified") level = "P2";
    if (g.measurementIntegrity === "verified") {
      level = "P3";
      if (g.captureFreshness === "verified" && g.sessionBinding === "verified")
        level = "P4";
    }
  }
  return { ...g, level };
}
export function importedSource(): ProvenanceAssessment {
  return classifyGuarantees({
    deliveryOrigin: "unverified",
    providerAuthorization: "unknown",
    measurementIntegrity: "unverified",
    captureFreshness: "unknown",
    sessionBinding: "unknown",
  });
}
