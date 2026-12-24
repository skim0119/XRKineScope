import { it, expect } from "vitest";
import { project, type Rigid } from "./anchors";
import { fitWand, wandPoints, type Triple } from "./wand";

export const lens = {fx:800,fy:800,cx:480,cy:270,k1:0,k2:0,k3:0,p1:0,p2:0};
export const identity: Rigid = {rotation:{x:0,y:0,z:0,w:1},translation:[0,0,0]};

export function trajectory(t: number): Triple {
  const x = .12*Math.sin(t*4), y=.12*Math.cos(t*3), z=1+.13*Math.sin(2*t);
  const a = .7*Math.sin(t*3);
  const p = (s:number) => [x+s*Math.cos(a),y+s*Math.sin(a),z] as const;
  return [p(-.175),p(0),p(.325)];
}

it("orders the asymmetric markers, rejects ambiguity and fits pooled views", () => {
  const views = [0,.5,1,1.5].map(t => {
    const xyz = trajectory(t);
    const markers = xyz.map((position,i)=>({position,id:String(i)})).reverse();
    expect(wandPoints(markers,identity)).toEqual(xyz);
    expect(wandPoints(markers.slice(0,2),identity)).toBeNull();
    expect(wandPoints([...markers,...trajectory(t+1).map(position=>({id:"x",position}))],identity)).toBeNull();
    return {points:xyz,pixels:xyz.map(p=>project(lens,identity,p)!)};
  });
  expect(fitWand(lens, views.slice(0,2))).toBeNull();
  expect(fitWand(lens, views)?.rms).toBeLessThan(.001);
});
