import { createContext, useContext } from "react";

export interface Doctor {
  i: number;
  npi: string;
  specialty: string;
  role: string;
  careGroup: string;
  service: boolean;
  inCohort: boolean;
  pExit: number | null;
  fragility: number | null;
  strength: number;
  degree: number;
  pcpsLinked: number;
  groupsBridged: number;
  yearsInPractice: number | null;
  patients2015: number;
  why: string;
  exited2018: boolean;
  billing2024: boolean;
  x: number | null;
  y: number | null;
}

export interface Metrics {
  auc: number;
  pr_auc: number;
  "p@25": number;
  "p@50": number;
  "p@100": number;
}

export interface Summary {
  region: string;
  model: {
    cohort_size: number;
    test_size: number;
    exit_rate: number;
    test_exit_rate: number;
    exit_rate_2024: number;
    holdout: Record<string, Metrics>;
    auc_diff_ci95: [number, number];
    cv_auc: { base: [number, number]; full: [number, number] };
  };
  transfer: null | {
    train_region: string;
    test_region: string;
    test_size: number;
    test_exit_rate: number;
    results: Record<string, Metrics>;
    auc_diff_ci95: [number, number];
    fragility_top50_exited: number;
    fragility_top50_rate: number;
    view_exit_rate: number;
    test_region_trained_on_itself?: Record<string, number>;
  };
  scoring?: {
    mode: "own" | "transfer";
    trainedOn?: string;
    own?: { holdout: Record<string, Metrics>; test_size: number; top50_exited: number; view_exit_rate: number };
  };
  shap: { feature: string; value: number }[];
  primaryCare: string[];
  nonDestination: string[];
}

export interface Data {
  doctors: Doctor[];
  edges: { u: number[]; v: number[]; w: number[] };
  adj: { j: number; w: number }[][];
  summary: Summary;
  /** In-cohort, non-service clinicians ranked by fragility (the "at risk" list) */
  cohort: Doctor[];
  careGroups: string[];
}

export const KEYSTONE = "LightGBM full (Keystone)";
export const BASELINE = "Age-only logistic (baseline)";
export const NO_NET = "LightGBM without network features";

type Columns = { [K in keyof Omit<Doctor, "i">]: unknown[] };

export async function loadData(): Promise<Data> {
  const base = import.meta.env.BASE_URL;
  const [cols, edges, summary] = await Promise.all([
    fetch(`${base}data/doctors.json`).then((r) => r.json() as Promise<Columns>),
    fetch(`${base}data/edges.json`).then((r) => r.json()),
    fetch(`${base}data/summary.json`).then((r) => r.json() as Promise<Summary>),
  ]);
  const n = cols.npi.length;
  const doctors: Doctor[] = new Array(n);
  for (let i = 0; i < n; i++) {
    doctors[i] = {
      i,
      npi: cols.npi[i] as string,
      specialty: cols.specialty[i] as string,
      role: cols.role[i] as string,
      careGroup: cols.careGroup[i] as string,
      service: !!cols.service[i],
      inCohort: !!cols.inCohort[i],
      pExit: cols.pExit[i] as number | null,
      fragility: cols.fragility[i] as number | null,
      strength: cols.strength[i] as number,
      degree: cols.degree[i] as number,
      pcpsLinked: cols.pcpsLinked[i] as number,
      groupsBridged: cols.groupsBridged[i] as number,
      yearsInPractice: cols.yearsInPractice[i] as number | null,
      patients2015: cols.patients2015[i] as number,
      why: cols.why[i] as string,
      exited2018: !!cols.exited2018[i],
      billing2024: !!cols.billing2024[i],
      x: cols.x[i] as number | null,
      y: cols.y[i] as number | null,
    };
  }
  const adj: { j: number; w: number }[][] = Array.from({ length: n }, () => []);
  for (let k = 0; k < edges.u.length; k++) {
    adj[edges.u[k]].push({ j: edges.v[k], w: edges.w[k] });
    adj[edges.v[k]].push({ j: edges.u[k], w: edges.w[k] });
  }
  const cohort = doctors
    .filter((d) => d.inCohort && !d.service)
    .sort((a, b) => (b.fragility ?? 0) - (a.fragility ?? 0));
  const counts = new Map<string, number>();
  doctors.forEach((d) => counts.set(d.careGroup, (counts.get(d.careGroup) ?? 0) + 1));
  const careGroups = [...counts.entries()]
    .filter(([g]) => g !== "Small / independent group")
    .sort((a, b) => b[1] - a[1])
    .map(([g]) => g);
  return { doctors, edges, adj, summary, cohort, careGroups };
}

// ---------------------------------------------------------------- app-wide state
export type Route = "network" | "evidence";

export interface AppState {
  data: Data;
  go: (r: Route) => void;
  /** Doctor whose details are open */
  inspected: number | null;
  inspect: (i: number | null) => void;
  /** Doctors marked as leaving (drives the live simulation) */
  marked: number[];
  toggleMark: (i: number) => void;
  setMarked: (ids: number[]) => void;
  /** Replay the real 2015-2018 departures instead of the marked set */
  replay: boolean;
  setReplay: (v: boolean) => void;
}

export const AppCtx = createContext<AppState | null>(null);
export const useApp = () => useContext(AppCtx)!;

// ---------------------------------------------------------------- formatting
export const pct = (x: number | null | undefined, digits = 0) =>
  x == null ? "–" : `${(x * 100).toFixed(digits)}%`;
export const num = (x: number) => x.toLocaleString("en-US");
export const label = (d: Doctor) => `NPI ${d.npi}`;
