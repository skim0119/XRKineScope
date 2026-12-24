import type { Lens } from "./anchors";

// Inverse resampling. Build a destination-to-source map once per take.
export function rectifier(lens: Lens, width: number, height: number) {
  const { fx, fy, cx, cy, k1, k2, k3, p1, p2 } = lens;
  const map = new Float32Array(width * height * 2);
  const src = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    const x = (i % width - cx) / fx;
    const y = (Math.floor(i / width) - cy) / fy;
    const r = x*x + y*y;
    const scale = r * (k1 + r * (k2 + r*k3));
    map[i*2] = i % width + fx*(x*scale + 2*p1*x*y + p2*(r+2*x*x));
    map[i*2+1] = Math.floor(i/width) + fy*(y*scale + p1*(r+2*y*y) + 2*p2*x*y);
  }
  return (rgb: Uint8Array) => {
    src.set(rgb);
    for (let i = 0; i < width * height; i++) {
      const u = map[i*2], v = map[i*2+1];
      if (u < 0 || v < 0 || u > width-1 || v > height-1) {
        rgb[3*i] = rgb[3*i+1] = rgb[3*i+2] = 0;
        continue;
      }
      const x = Math.min(width-2, Math.floor(u)), y = Math.min(height-2, Math.floor(v));
      const a = u-x, b = v-y;
      for (let c=0; c<3; c++) {
        const j = (y*width+x)*3+c, k = j+3*width;
        rgb[3*i+c] = Math.round((1-b)*((1-a)*src[j]+a*src[j+3])+b*((1-a)*src[k]+a*src[k+3]));
      }
    }
  };
}
