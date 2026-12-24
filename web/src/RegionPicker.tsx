import { useEffect, useRef, useState } from "react";
import type { RgbaImage } from "./anchors";
import type { Region } from "./region";

export function RegionPicker({ camera, image, recording }: {
  camera: string; image: RgbaImage | null; recording: boolean;
}) {
  const [roi, set] = useState<Region | null>(null);
  const [note, tell] = useState("Loading…");
  const [opened, open] = useState(false);
  const ref = useRef<HTMLCanvasElement>(null);
  const start = useRef<number[] | null>(null);
  const url = "/api/region?camera=" + encodeURIComponent(camera);
  useEffect(() => {
    let alive = true;
    fetch(url).then(async res => {
      if (!res.ok) throw Error();
      const data = await res.json();
      if (alive) { set(data.roi); tell(data.roi ? "Saved" : "Full frame"); }
    }).catch(() => { if (alive) tell("Could not load region"); });
    return () => { alive = false; };
  }, [url]);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx || !image || !opened) return;
    const { width, height, rgba } = image;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
    if (roi) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#ff5030";
      ctx.strokeRect(roi.x*width, roi.y*height, roi.width*width, roi.height*height);
    }
  }, [image, roi, opened]);
  async function save(value: Region | null) {
    try {
      const res = await fetch(url, { method: "PUT", body: JSON.stringify(value) });
      if (!res.ok) throw Error();
      set(value);
      tell(value ? "Saved for future recordings" : "Full frame");
    } catch { tell("Could not save region"); }
  }
  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    return [(e.clientX-r.left)/r.width, (e.clientY-r.top)/r.height].map(v => Math.max(0, Math.min(1,v)));
  }
  return <details onToggle={e => open(e.currentTarget.open)}>
    <summary>Recording region</summary>
    <p className="status">Drag to crop at export. Recording keeps the full frame.</p>
    {image && <canvas ref={ref} width={image.width} height={image.height}
      aria-label="Draw recording region" style={{width:"100%", touchAction:"none", cursor:"crosshair"}}
      onPointerDown={e => { start.current=point(e); e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={e => {
        if (!start.current) return;
        const [a,b]=start.current, [x,y]=point(e);
        set({x:Math.min(x,a), y:Math.min(y,b), width:Math.abs(x-a), height:Math.abs(y-b)});
        tell("Unsaved");
      }}
      onLostPointerCapture={() => { start.current=null; }}/>}
    <button type="button" disabled={recording || !roi?.width || !roi.height} onClick={() => save(roi)}>Save region</button>
    <button type="button" disabled={recording} onClick={() => save(null)}>Full frame</button>
    <p className="status">{note}</p>
  </details>;
}
