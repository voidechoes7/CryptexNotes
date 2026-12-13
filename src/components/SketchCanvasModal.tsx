import React, { useEffect, useRef, useState } from "react";
import { Eraser, PenTool, Save, Trash2, Undo2, X } from "lucide-react";
import type { SketchBlock } from "../types/vault";

interface Stroke {
  color: string;
  width: number;
  points: [number, number][];
}

interface SketchCanvasModalProps {
  initialSketch?: SketchBlock | null;
  onSave: (sketch: SketchBlock) => void;
  onClose: () => void;
}

const PEN_COLORS = ["#10F5A0", "#EEF4F8", "#38BDF8", "#F59E0B", "#FF2A85", "#A855F7"];

export const SketchCanvasModal: React.FC<SketchCanvasModalProps> = ({
  initialSketch,
  onSave,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [title, setTitle] = useState(initialSketch?.title ?? "Boceto a Mano Alzada");
  const [color, setColor] = useState(PEN_COLORS[0]);
  const [lineWidth, setLineWidth] = useState(3);
  const [strokes, setStrokes] = useState<Stroke[]>(() => {
    if (!initialSketch?.strokes_json) return [];
    try {
      return JSON.parse(initialSketch.strokes_json);
    } catch {
      return [];
    }
  });
  const drawingRef = useRef(false);
  const currentStrokeRef = useRef<Stroke | null>(null);

  const redraw = (list: Stroke[], active?: Stroke | null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#080D14";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle drafting grid
    ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
    ctx.lineWidth = 1;
    for (let x = 0; x < canvas.width; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y < canvas.height; y += 28) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }

    const all = active ? [...list, active] : list;
    for (const s of all) {
      if (s.points.length < 2) continue;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(s.points[0][0], s.points[0][1]);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i][0], s.points[i][1]);
      }
      ctx.stroke();
    }
  };

  useEffect(() => {
    redraw(strokes);
  }, [strokes]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleX = e.currentTarget.width / rect.width;
    const scaleY = e.currentTarget.height / rect.height;
    return [(e.clientX - rect.left) * scaleX, (e.clientY - rect.top) * scaleY];
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getPoint(e);
    currentStrokeRef.current = { color, width: lineWidth, points: [pt] };
    redraw(strokes, currentStrokeRef.current);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !currentStrokeRef.current) return;
    currentStrokeRef.current.points.push(getPoint(e));
    redraw(strokes, currentStrokeRef.current);
  };

  const handlePointerUp = () => {
    if (!drawingRef.current || !currentStrokeRef.current) return;
    drawingRef.current = false;
    const finished = currentStrokeRef.current;
    currentStrokeRef.current = null;
    setStrokes((prev) => [...prev, finished]);
  };

  const handleSave = () => {
    const id =
      initialSketch?.id ??
      (typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `sketch-${Date.now()}`);
    onSave({
      id,
      title: title.trim() || "Boceto Cifrado",
      width: 900,
      height: 520,
      strokes_json: JSON.stringify(strokes),
      updated_at_ms: Date.now(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-4xl cx-glass border rounded-2xl p-4 shadow-2xl flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-1">
            <PenTool className="w-4 h-4" style={{ color: "var(--accent)" }} />
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="bg-transparent font-semibold text-sm outline-none flex-1"
              style={{ color: "var(--text-primary)" }}
            />
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg cursor-pointer"
            style={{ color: "var(--text-muted)" }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Drawing Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b" style={{ borderColor: "var(--border-subtle)" }}>
          <div className="flex items-center gap-2">
            {PEN_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                className="w-6 h-6 rounded-full cursor-pointer transition-transform hover:scale-110"
                style={{
                  backgroundColor: c,
                  outline: color === c ? "2px solid var(--accent)" : "1px solid rgba(255,255,255,0.2)",
                  outlineOffset: "2px",
                }}
              />
            ))}
            <div className="h-5 w-px mx-1" style={{ background: "var(--border-subtle)" }} />
            {[2, 4, 7].map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setLineWidth(w)}
                className="px-2.5 py-1 rounded-lg text-xs border cursor-pointer"
                style={{
                  borderColor: lineWidth === w ? "var(--border-accent)" : "var(--border-subtle)",
                  color: lineWidth === w ? "var(--accent)" : "var(--text-secondary)",
                }}
              >
                {w}px
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setStrokes((s) => s.slice(0, -1))}
              className="px-2.5 py-1.5 rounded-lg text-xs border inline-flex items-center gap-1 cursor-pointer"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
            >
              <Undo2 className="w-3.5 h-3.5" /> Deshacer
            </button>
            <button
              type="button"
              onClick={() => setStrokes([])}
              className="px-2.5 py-1.5 rounded-lg text-xs border inline-flex items-center gap-1 cursor-pointer"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
            >
              <Eraser className="w-3.5 h-3.5" /> Limpiar
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="cx-accent-btn px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" /> Guardar cifrado
            </button>
          </div>
        </div>

        <canvas
          ref={canvasRef}
          width={900}
          height={520}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full rounded-xl border touch-none cursor-crosshair"
          style={{ borderColor: "var(--border-subtle)", maxHeight: "62vh" }}
        />
      </div>
    </div>
  );
};

/** Compact inline preview card for an encrypted SketchBlock inside a note. */
export const SketchPreviewCard: React.FC<{
  sketch: SketchBlock;
  onEdit: () => void;
  onDelete: () => void;
}> = ({ sketch, onEdit, onDelete }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#080D14";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    try {
      const strokes: Stroke[] = JSON.parse(sketch.strokes_json);
      const sx = canvas.width / (sketch.width || 900);
      const sy = canvas.height / (sketch.height || 520);
      for (const s of strokes) {
        if (s.points.length < 2) continue;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = Math.max(1.2, s.width * sx);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(s.points[0][0] * sx, s.points[0][1] * sy);
        for (let i = 1; i < s.points.length; i++) {
          ctx.lineTo(s.points[i][0] * sx, s.points[i][1] * sy);
        }
        ctx.stroke();
      }
    } catch {
      // Ignore malformed sketch JSON
    }
  }, [sketch]);

  return (
    <div className="cx-card rounded-xl p-2.5 flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium truncate">{sketch.title}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onEdit}
            className="px-2 py-0.5 rounded border text-[11px] cursor-pointer"
            style={{ borderColor: "var(--border-subtle)", color: "var(--accent)" }}
          >
            Editar
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="p-1 rounded cursor-pointer"
            style={{ color: "var(--danger)" }}
            title="Eliminar boceto"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      <canvas
        ref={canvasRef}
        width={320}
        height={180}
        onClick={onEdit}
        className="w-full rounded-lg border cursor-pointer"
        style={{ borderColor: "var(--border-subtle)" }}
      />
    </div>
  );
};
