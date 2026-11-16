import type { SweepInfo } from "../api/client";

/** Data viewer views: measured curves, the processing of the selected spectrum, metadata. */
export type ViewKind = "spectrum" | "raw" | "mu" | "chi" | "chir" | "metadata";

export const PROCESSED_VIEWS: ViewKind[] = ["mu", "chi", "chir"];

/** Derived spectra (requirements §11.3). */
export const SPECTRUM_LABELS: Record<string, string> = {
  sample_trans: "Sample transmission · ln(i0/i1)",
  ref_trans: "Reference transmission · ln(i1/i2)",
  fy_norm: "Fluorescence · fy/i0",
  sdd_roi1: "SDD ROI 1 · Σ roi1/i0",
  sdd_roi1_dtc: "SDD ROI 1, dead-time corrected · Σ roi1·DTF/i0",
  sdd_roi2: "SDD ROI 2 · Σ roi2/i0",
  sdd_roi2_dtc: "SDD ROI 2, dead-time corrected · Σ roi2·DTF/i0",
};

/** Name suffix of a spectrum's dead-time corrected variant (e.g. sdd_roi1_dtc). */
export const DEAD_TIME_SUFFIX = "_dtc";

/** The spectra to choose from; corrected variants are chosen with the dead-time switch. */
export function baseSpectra(sweep: SweepInfo): string[] {
  return sweep.spectra.filter((s) => !s.endsWith(DEAD_TIME_SUFFIX));
}

export const VIEW_LABELS: Record<ViewKind, string> = {
  spectrum: "Spectra",
  raw: "Raw signals",
  mu: "μ(E)",
  chi: "χ(k)",
  chir: "χ(R)",
  metadata: "Meta Data",
};

/** The spectrum that matches the detection mode, if the data has it (§11.1). */
export function defaultSpectrum(sweep: SweepInfo): string | undefined {
  const preferred = {
    transmission: "sample_trans",
    transmission_tfy: "fy_norm",
    transmission_sdd: "sdd_roi1",
  }[sweep.measured.detection];
  const spectra = baseSpectra(sweep);
  return spectra.includes(preferred) ? preferred : spectra[0];
}

export function axisLabels(view: ViewKind, name: string | undefined): [string, string] {
  switch (view) {
    case "mu":
      return ["Energy (eV)", "μ(E)"];
    case "chi":
      return ["k (Å⁻¹)", "k²χ(k) (Å⁻²)"];
    case "chir":
      return ["R (Å)", "χ(R) (Å⁻³)"];
    case "spectrum":
      return ["Energy (eV)", (name && SPECTRUM_LABELS[name]?.split(" · ")[1]) ?? name ?? ""];
    default:
      return ["Energy (eV)", name ?? ""];
  }
}
