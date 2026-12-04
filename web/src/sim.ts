/**
 * Removal simulator (TypeScript port of keystone/netlib.py::simulate_removal).
 * A "connection" is a primary-care clinician (PCP) having at least one shared-patient tie into a
 * destination specialty. It is "cut" when every such tie runs through a removed clinician.
 */
import type { Data } from "./data";

export interface SpecImpact {
  specialty: string;
  pcpsBefore: number;
  pcpsAfter: number;
  orphaned: number;
  patientsBefore: number;
  patientsLost: number;
  pctLost: number;
}

export interface SimResult {
  removed: number;
  cut: number; // (PCP, specialty) connections that disappear
  pcpsCutOff: number; // distinct PCPs who lose at least one specialty entirely
  edgesLost: number;
  totalEdges: number;
  patientsLost: number;
  bySpecialty: SpecImpact[];
}

export interface Simulator {
  run: (removed: Set<number>) => SimResult;
  randomBaseline: (k: number) => number;
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeSimulator(data: Data): Simulator {
  const { doctors, adj, edges } = data;
  const primary = new Set(data.summary.primaryCare);
  const nonDest = new Set(data.summary.nonDestination);
  const spec = doctors.map((d) => d.specialty);
  const isDest = spec.map((s) => !nonDest.has(s) && s !== "Unknown");
  const pcps = doctors.filter((d) => primary.has(d.specialty)).map((d) => d.i);

  function tally(removed: Set<number>) {
    const per = new Map<string, { pcps: number; pts: number; orph: number }>();
    let cutOff = 0;
    for (const p of pcps) {
      if (removed.has(p)) continue;
      const had = new Set<string>();
      const has = new Set<string>();
      for (const { j, w } of adj[p]) {
        if (!isDest[j]) continue;
        const s = spec[j];
        had.add(s);
        if (removed.has(j)) continue;
        let r = per.get(s);
        if (!r) per.set(s, (r = { pcps: 0, pts: 0, orph: 0 }));
        r.pts += w;
        if (!has.has(s)) {
          has.add(s);
          r.pcps += 1;
        }
      }
      let lostAny = false;
      for (const s of had) {
        if (!has.has(s)) {
          let r = per.get(s);
          if (!r) per.set(s, (r = { pcps: 0, pts: 0, orph: 0 }));
          r.orph += 1;
          lostAny = true;
        }
      }
      if (lostAny) cutOff += 1;
    }
    return { per, cutOff };
  }

  const before = tally(new Set()).per;

  function run(removed: Set<number>): SimResult {
    const { per, cutOff } = tally(removed);
    let edgesLost = 0;
    let patientsLost = 0;
    for (const r of removed) {
      for (const { j, w } of adj[r]) {
        if (!removed.has(j) || j > r) {
          edgesLost += 1;
          patientsLost += w;
        }
      }
    }
    const bySpecialty: SpecImpact[] = [];
    let cut = 0;
    for (const [s, b] of before) {
      const a = per.get(s) ?? { pcps: 0, pts: 0, orph: 0 };
      cut += a.orph;
      const lost = b.pts - a.pts;
      if (a.orph > 0 || lost > 0) {
        bySpecialty.push({
          specialty: s,
          pcpsBefore: b.pcps,
          pcpsAfter: a.pcps,
          orphaned: a.orph,
          patientsBefore: b.pts,
          patientsLost: lost,
          pctLost: b.pts ? lost / b.pts : 0,
        });
      }
    }
    bySpecialty.sort((x, y) => y.orphaned - x.orphaned || y.pctLost - x.pctLost);
    return {
      removed: removed.size,
      cut,
      pcpsCutOff: cutOff,
      edgesLost,
      totalEdges: edges.u.length,
      patientsLost,
      bySpecialty,
    };
  }

  const cache = new Map<number, number>();
  function randomBaseline(k: number, draws = 20): number {
    if (cache.has(k)) return cache.get(k)!;
    const pool = data.cohort.map((d) => d.i);
    const rand = mulberry32(1000 + k);
    let total = 0;
    for (let t = 0; t < draws; t++) {
      const arr = pool.slice();
      const pick = new Set<number>();
      for (let q = 0; q < Math.min(k, arr.length); q++) {
        const z = q + Math.floor(rand() * (arr.length - q));
        [arr[q], arr[z]] = [arr[z], arr[q]];
        pick.add(arr[q]);
      }
      total += run(pick).cut;
    }
    const mean = total / draws;
    cache.set(k, mean);
    return mean;
  }

  return { run, randomBaseline };
}
