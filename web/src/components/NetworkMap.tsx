import { useEffect, useRef } from "react";
import Graph from "graphology";
import Sigma from "sigma";
import type { Data } from "../data";

// Sequential single-hue ramp (blue, light -> dark) for "chance of leaving".
// Red is reserved for loss (relationships severed), so risk never borrows it.
const RAMP = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];
export const RISK_MAX = 0.5;
export const RAMP_CSS = `linear-gradient(90deg, ${RAMP.join(",")})`;
const NO_SCORE = "#c4ccc9";
const LOSS = "#c8102e";
const INK = "#17302a";

export function riskColor(p: number | null): string {
  if (p == null) return NO_SCORE;
  const t = Math.max(0, Math.min(1, p / RISK_MAX)) * (RAMP.length - 1);
  const k = Math.min(RAMP.length - 2, Math.floor(t));
  const f = t - k;
  const a = RAMP[k].match(/\w\w/g)!.map((h) => parseInt(h, 16));
  const b = RAMP[k + 1].match(/\w\w/g)!.map((h) => parseInt(h, 16));
  const c = a.map((x, i) => Math.round(x + (b[i] - x) * f));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

interface Props {
  data: Data;
  inspected: number | null;
  onInspect: (i: number | null) => void;
  removed: Set<number>;
}

export default function NetworkMap({ data, inspected, onInspect, removed }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const labelsBox = useRef<HTMLDivElement>(null);
  const sigmaRef = useRef<Sigma | null>(null);
  const state = useRef({ hovered: null as string | null, inspected, removed, onInspect });
  state.current.inspected = inspected;
  state.current.removed = removed;
  state.current.onInspect = onInspect;

  useEffect(() => {
    if (!container.current) return;
    const g = new Graph({ type: "undirected" });
    const shown = data.doctors.filter((d) => d.x != null && d.y != null);
    const maxS = Math.max(...shown.map((d) => d.strength));
    for (const d of shown) {
      g.addNode(String(d.i), {
        x: d.x!,
        y: -d.y!,
        size: 2.5 + 12 * Math.sqrt(d.strength / maxS),
        label: d.specialty,
        color: riskColor(d.pExit),
      });
    }
    for (let k = 0; k < data.edges.u.length; k++) {
      const a = String(data.edges.u[k]);
      const b = String(data.edges.v[k]);
      if (!g.hasNode(a) || !g.hasNode(b)) continue;
      const w = data.edges.w[k];
      g.addEdge(a, b, { size: w >= 150 ? 0.8 : 0.45, color: "#cfd8d5", weak: w < 40 });
    }

    const sigma = new Sigma(g, container.current, {
      zIndex: true,
      labelFont: "Public Sans, sans-serif",
      labelSize: 12,
      labelWeight: "600",
      labelColor: { color: INK },
      labelRenderedSizeThreshold: 15,
      minCameraRatio: 0.15,
      maxCameraRatio: 2,
      nodeReducer: (node, attr) => {
        const st = state.current;
        const out: Record<string, unknown> = { ...attr };
        const focus = st.hovered ?? (st.inspected != null ? String(st.inspected) : null);
        const gone = st.removed.has(Number(node));
        if (gone) {
          out.color = LOSS;
          out.zIndex = 3;
        }
        if (focus && g.hasNode(focus)) {
          if (node === focus) {
            out.highlighted = true;
            out.forceLabel = true;
            out.zIndex = 4;
          } else if (!g.areNeighbors(node, focus) && !gone) {
            out.color = "#e6ebe9";
            out.label = "";
            out.zIndex = 0;
          } else out.zIndex = 2;
        }
        return out;
      },
      edgeReducer: (edge, attr) => {
        const st = state.current;
        const out: Record<string, unknown> = { ...attr };
        const [a, b] = g.extremities(edge);
        const focus = st.hovered ?? (st.inspected != null ? String(st.inspected) : null);
        const severed = st.removed.has(Number(a)) || st.removed.has(Number(b));
        if (severed) {
          out.color = "rgba(200,16,46,0.6)";
          out.size = 0.9;
          out.hidden = false;
          out.zIndex = 2;
          return out;
        }
        if (focus && g.hasNode(focus)) {
          if (a === focus || b === focus) {
            out.color = INK;
            out.size = 1.1;
            out.hidden = false;
            out.zIndex = 3;
          } else out.hidden = true;
        } else if (attr.weak) out.hidden = true;
        else if (st.removed.size) out.color = "#e3e8e6";
        return out;
      },
    });
    sigmaRef.current = sigma;

    sigma.on("enterNode", ({ node }) => {
      state.current.hovered = node;
      container.current!.style.cursor = "pointer";
      sigma.refresh();
    });
    sigma.on("leaveNode", () => {
      state.current.hovered = null;
      container.current!.style.cursor = "default";
      sigma.refresh();
    });
    sigma.on("clickNode", ({ node }) => state.current.onInspect(Number(node)));
    sigma.on("clickStage", () => state.current.onInspect(null));

    // Care-group names as plain map labels (text with a halo), following the camera
    const box = labelsBox.current!;
    box.innerHTML = "";
    const anchors: { el: HTMLDivElement; x: number; y: number }[] = [];
    for (const gname of data.careGroups.slice(0, 8)) {
      const pts = shown.filter((d) => d.careGroup === gname);
      if (pts.length < 15) continue;
      const xs = pts.map((d) => d.x!).sort((p, q) => p - q);
      const ys = pts.map((d) => -d.y!).sort((p, q) => p - q);
      const el = document.createElement("div");
      el.textContent = gname;
      el.className = "map-label";
      box.appendChild(el);
      anchors.push({ el, x: xs[Math.floor(xs.length / 2)], y: ys[Math.floor(ys.length * 0.8)] });
    }
    const place = () => {
      for (const a of anchors) {
        const p = sigma.graphToViewport({ x: a.x, y: a.y });
        a.el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -150%)`;
      }
    };
    sigma.on("afterRender", place);
    place();

    return () => {
      sigma.kill();
      sigmaRef.current = null;
    };
  }, [data]);

  useEffect(() => {
    sigmaRef.current?.refresh();
  }, [inspected, removed]);

  const cam = (fn: "animatedZoom" | "animatedUnzoom" | "animatedReset") => () =>
    sigmaRef.current?.getCamera()[fn]({ duration: 250 });

  return (
    <div className="relative h-full w-full bg-white">
      <div ref={container} className="absolute inset-0" />
      <div ref={labelsBox} className="pointer-events-none absolute inset-0" />
      <div className="absolute right-3 top-3 flex flex-col overflow-hidden rounded-md border border-line bg-white">
        <button onClick={cam("animatedZoom")} className="h-8 w-8 text-ink-soft hover:bg-canvas" aria-label="Zoom in">+</button>
        <button onClick={cam("animatedUnzoom")} className="h-8 w-8 border-t border-line text-ink-soft hover:bg-canvas" aria-label="Zoom out">−</button>
        <button onClick={cam("animatedReset")} className="h-8 w-8 border-t border-line text-xs text-ink-soft hover:bg-canvas" aria-label="Reset view">Fit</button>
      </div>
    </div>
  );
}
