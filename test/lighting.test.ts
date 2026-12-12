// Copyright (c) 2026 Adam Ousmer. MIT licensed. See LICENSE.

import { expect, test } from "bun:test";
import { bolota, parts } from "../src/bolota";
import { mounted } from "./engine-dom";

const name = "oven_fresh";
const palette = { head: "#eadbbd", eye: "#101006" };

test("the honey body uses the original four stops across the whole silhouette", () => {
  const { inner } = parts(name, { palette });
  expect(inner).toContain('gradientUnits="userSpaceOnUse" x1="29" y1="29" x2="53" y2="85"');
  expect([...inner.matchAll(/offset="([^"]+)" stop-color="([^"]+)"/g)].map(m => m.slice(1))).toEqual([
    ["0", "#f6efe1"], ["0.48", "#eadbbd"], ["0.93", "#d8bf91"], ["1", "#eadbbd"],
  ]);
  expect(bolota(name, { palette })).toContain(inner);
});

test("different palettes cannot resolve to each other's paint", () => {
  const ids = new Set<string>();
  for (const head of ["#62A593", "#eadbbd", "#f6efe1", "#123456"]) {
    const { inner, vars } = parts(name, { palette: { head }, animate: "always" });
    const id = inner.match(/id="([^"]+)"/)![1]!;
    ids.add(id);
    expect(vars!["--mo-head"]).toBe(`url(#${id}) ${head}`);
    expect(inner).toContain(`fill="${vars!["--mo-head"]}"`);
  }
  expect(ids.size).toBe(4);
});

for (const plain of [false, true]) {
  test(`live expressions restore the resting paint (plain=${plain})`, () => {
    const { svg, handle } = mounted(name, { palette, plain });
    const fill = () => svg.style.getPropertyValue("--mo-head");
    const rest = fill();
    expect(rest.startsWith("url(")).toBe(!plain);
    handle.setExpression("mad");
    expect(fill()).not.toBe(rest);
    handle.setExpression(null);
    expect(fill()).toBe(rest);
    handle.destroy();
  });
}
