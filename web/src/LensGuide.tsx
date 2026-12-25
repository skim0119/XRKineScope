import { useEffect, useState, type Dispatch } from "react";
import { detectBoard } from "./detect";
import { boardArea, duplicateView, meanDistance, outline, type Point, type Session, type SessionEvent } from "./session";

type Props = {
  session: Extract<Session, { kind: "capturing" }>;
  video: HTMLVideoElement;
  automatic: boolean;
  capture: (video: HTMLVideoElement, quality: number) => Promise<Blob | null>;
  dispatch: Dispatch<SessionEvent>;
};

export function LensGuide({ session, video, automatic, capture, dispatch }: Props) {
  const { board, views } = session;
  const [polygon, setPolygon] = useState<Point[]>([]);
  const [hint, setHint] = useState("Show the whole checkerboard");
  useEffect(() => {
    if (!automatic) return;
    let cancelled = false;
    let previous: Point[] | null = null;
    let frameTime = -1;
    setPolygon([]);
    if (!views.length) setHint("Show the whole checkerboard");
    let timer: number;
    async function scan() {
      try {
        if (video.paused || video.readyState < 2 || frameTime === video.currentTime) {
          previous = null;
          setPolygon([]);
          setHint("Waiting for live video");
          return;
        }
        frameTime = video.currentTime;
        const blob = await capture(video, 0.95);
        if (cancelled) return;
        const hit = blob && await detectBoard(await blob.arrayBuffer(), board);
        if (cancelled) return;
        const points = hit ? outline(hit, board) : [];
        setPolygon(points);
        const last = previous;
        previous = null;
        if (!hit) setHint("No grid found · Keep all four edges visible");
        else if (boardArea(points) < 8 ** 2 * (board.innerCols - 1) * (board.innerRows - 1))
          setHint("Squares too small · Move closer");
        else if (views.length && (views[0].width !== hit.width || views[0].height !== hit.height))
          setHint("Frame size changed · Restore it or reset views");
        else if (duplicateView(hit, views, board)) setHint("Move or tilt the board");
        else if (!last || meanDistance(last, points) > Math.min(12, Math.sqrt(boardArea(points)) * 0.06)) {
          previous = points;
          setHint("Board detected · Hold still");
        } else {
          dispatch({ type: "accept", hit });
          setHint("View kept · Move the board");
        }
      } catch {
        previous = null;
        if (!cancelled) {
          setPolygon([]);
          setHint("Detection failed · Retrying");
        }
      } finally {
        if (!cancelled) timer = window.setTimeout(scan, 300);
      }
    }
    timer = window.setTimeout(scan, 300);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [automatic, video, board, views, capture, dispatch]);

  const centers = views.map(view => {
    const corners = outline(view, board);
    return {
      x: corners.reduce((sum, p) => sum + p.x, 0) / (4 * view.width),
      y: corners.reduce((sum, p) => sum + p.y, 0) / (4 * view.height),
    };
  });
  const covered = new Set(centers.map(p => Math.floor(p.x * 3) + 3 * Math.floor(p.y * 3)));
  const w = video.videoWidth, h = video.videoHeight;
  return <>
    {w > 0 && h > 0 && <svg className="figures" viewBox={`0 0 ${w} ${h}`} aria-label="Lens coverage">
      {Array.from({ length: 9 }, (_, i) =>
        <rect key={i} x={i % 3 * w / 3} y={Math.floor(i / 3) * h / 3} width={w / 3} height={h / 3}
          stroke="#ffffff80" strokeWidth={w / 900} fill={covered.has(i) ? "#34d39924" : "none"} />)}
      {automatic && polygon.length > 0 && <polygon points={polygon.map(p => p.x + "," + p.y).join(" ")}
        fill="none" stroke="#fbbf24" strokeWidth={w / 350} />}
      {centers.map((p, i) => <circle key={i} cx={p.x * w} cy={p.y * h} r={w / 115}
        fill="#34d399" stroke="#09090d" strokeWidth={w / 650} />)}
    </svg>}
    <p className="lens-guide" role="status">{covered.size}/9 areas · {automatic ? hint : "Auto capture paused"}</p>
  </>;
}
