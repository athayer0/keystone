import { useEffect, useRef } from "react";
import Graph from "graphology";
import Sigma from "sigma";
import type { Data } from "../data";

export type ColorBy = "risk" | "group";

const RISK_STOPS: [number, [number, number, number]][] = [
  [0, [254, 243, 199]],
  [0.15, [253, 186, 116]],
  [0.3, [249, 115, 22]],
  [0.45, [220, 38, 38]],
  [0.6, [136, 19, 55]],
];
export function riskColor(p: number | null): string {
  if (p == null) return "#cbd5e1";
  const v = Math.max(0, Math.min(0.6, p));
  for (let k = 1; k < RISK_STOPS.length; k++) {
    const [b, cb] = RISK_STOPS[k];
    const [a, ca] = RISK_STOPS[k - 1];
    if (v <= b) {
      const t = (v - a) / (b - a);
      const c = ca.map((x, i) => Math.round(x + (cb[i] - x) * t));
      return `rgb(${c[0]},${c[1]},${c[2]})`;
    }
  }
  return "rgb(136,19,55)";
}
export const GROUP_COLORS = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#14b8a6", "#f97316", "#84cc16"];

interface Props {
  data: Data;
  colorBy: ColorBy;
  selected?: number | null;
  onSelect?: (i: number | null) => void;
  removed?: Set<number>;
  height?: number | string;
  showGroupLabels?: boolean;
}

export default function NetworkMap({ data, colorBy, selected = null, onSelect, removed, height = 640, showGroupLabels = true }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const labelsBox = useRef<HTMLDivElement>(null);
  const sigmaRef = useRef<Sigma | null>(null);
  const state = useRef({ hovered: null as string | null, selected, removed, colorBy, onSelect });
  state.current.selected = selected;
  state.current.removed = removed;
  state.current.colorBy = colorBy;
  state.current.onSelect = onSelect;

  useEffect(() => {
    if (!container.current) return;
    const g = new Graph({ type: "undirected" });
    const shown = data.doctors.filter((d) => d.x != null && d.y != null);
    const maxS = Math.max(...shown.map((d) => d.strength));
    const groupIdx = new Map(data.careGroups.slice(0, GROUP_COLORS.length).map((gname, k) => [gname, k]));
    for (const d of shown) {
      const gi = groupIdx.get(d.careGroup);
      g.addNode(String(d.i), {
        x: d.x!,
        y: -d.y!,
        size: 2.5 + 13 * Math.sqrt(d.strength / maxS),
        label: d.specialty,
        riskColor: riskColor(d.pExit),
        groupColor: gi == null ? "#cbd5e1" : GROUP_COLORS[gi],
        color: riskColor(d.pExit),
      });
    }
    for (let k = 0; k < data.edges.u.length; k++) {
      const a = String(data.edges.u[k]);
      const b = String(data.edges.v[k]);
      if (!g.hasNode(a) || !g.hasNode(b)) continue;
      const w = data.edges.w[k];
      g.addEdge(a, b, { size: w >= 150 ? 0.9 : 0.5, color: "#cbd5e1", weak: w < 40 });
    }

    const sigma = new Sigma(g, container.current, {
      zIndex: true,
      labelFont: "Inter, sans-serif",
      labelSize: 12,
      labelWeight: "600",
      labelColor: { color: "#334155" },
      labelRenderedSizeThreshold: 14,
      minCameraRatio: 0.15,
      maxCameraRatio: 2,
      nodeReducer: (node, attr) => {
        const st = state.current;
        const out: Record<string, unknown> = { ...attr, color: st.colorBy === "risk" ? attr.riskColor : attr.groupColor };
        const focus = st.hovered ?? (st.selected != null ? String(st.selected) : null);
        if (st.removed?.has(Number(node))) {
          out.color = "#0f172a";
          out.zIndex = 3;
          out.size = (attr.size as number) + 2;
        }
        if (focus && g.hasNode(focus)) {
          if (node === focus) {
            out.highlighted = true;
            out.forceLabel = true;
            out.zIndex = 4;
          } else if (!g.areNeighbors(node, focus)) {
            out.color = "#e9edf3";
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
        const focus = st.hovered ?? (st.selected != null ? String(st.selected) : null);
        if (st.removed && (st.removed.has(Number(a)) || st.removed.has(Number(b)))) {
          out.color = "rgba(225,29,72,0.55)";
          out.size = 1;
          out.hidden = false;
          out.zIndex = 2;
          return out;
        }
        if (focus && g.hasNode(focus)) {
          if (a === focus || b === focus) {
            out.color = "#334155";
            out.size = 1.2;
            out.hidden = false;
            out.zIndex = 3;
          } else out.hidden = true;
        } else if (attr.weak) out.hidden = true;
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
    sigma.on("clickNode", ({ node }) => state.current.onSelect?.(Number(node)));
    sigma.on("clickStage", () => state.current.onSelect?.(null));

    // Care-group labels drawn as an HTML overlay that follows the camera
    const box = labelsBox.current!;
    box.innerHTML = "";
    const anchors: { el: HTMLDivElement; x: number; y: number }[] = [];
    if (showGroupLabels) {
      for (const gname of data.careGroups.slice(0, 8)) {
        const pts = shown.filter((d) => d.careGroup === gname);
        if (pts.length < 15) continue;
        const xs = pts.map((d) => d.x!).sort((p, q) => p - q);
        const ys = pts.map((d) => -d.y!).sort((p, q) => p - q);
        const el = document.createElement("div");
        el.textContent = gname;
        el.className =
          "pointer-events-none absolute left-0 top-0 whitespace-nowrap rounded-md bg-white/85 px-2 py-0.5 text-[11px] font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200 backdrop-blur";
        box.appendChild(el);
        anchors.push({ el, x: xs[Math.floor(xs.length / 2)], y: ys[Math.floor(ys.length * 0.92)] });
      }
    }
    const place = () => {
      for (const a of anchors) {
        const p = sigma.graphToViewport({ x: a.x, y: a.y });
        a.el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -140%)`;
      }
    };
    sigma.on("afterRender", place);
    place();

    return () => {
      sigma.kill();
      sigmaRef.current = null;
    };
  }, [data, showGroupLabels]);

  useEffect(() => {
    sigmaRef.current?.refresh();
  }, [selected, removed, colorBy]);

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white" style={{ height }}>
      <div ref={container} className="absolute inset-0" />
      <div ref={labelsBox} className="pointer-events-none absolute inset-0" />
      <div className="absolute bottom-3 right-3 flex flex-col gap-1">
        {[
          ["+", () => sigmaRef.current?.getCamera().animatedZoom({ duration: 300 })],
          ["−", () => sigmaRef.current?.getCamera().animatedUnzoom({ duration: 300 })],
          ["⟲", () => sigmaRef.current?.getCamera().animatedReset({ duration: 300 })],
        ].map(([t, fn]) => (
          <button
            key={t as string}
            onClick={fn as () => void}
            className="h-8 w-8 rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm hover:bg-slate-50"
            aria-label={t === "+" ? "Zoom in" : t === "−" ? "Zoom out" : "Reset view"}
          >
            {t as string}
          </button>
        ))}
      </div>
    </div>
  );
}
