import { it, expect } from "vitest";
import { rectifier } from "./rectify";
import { cropFilter } from "./region";

it("samples full-frame pinhole pixels and crops even output dimensions", () => {
  const lens = { fx:2, fy:2, cx:2, cy:2, k1:0, k2:0, k3:0, p1:0, p2:0 };
  const rgb = Uint8Array.from({length:75}, (_, i) => 1+i);
  const frame = rgb.slice();
  rectifier(lens,5,5)(frame);
  expect(frame).toEqual(rgb);
  rectifier({...lens,k1:1},5,5)(frame);
  expect(frame[0]).toBe(0);
  expect(frame[36]).toBe(rgb[36]);
  expect(cropFilter({x:.25,y:0,width:.5,height:1},640,480)).toBe("crop=320:480:160:0");
});
