// Copyright (c) 2026 Adam Ousmer. MIT licensed. See LICENSE.

type Stop = [number, string];

function mix(hex: string, target: number, amount: number) {
  return hex.replace(/\w\w/g, pair =>
    Math.round(parseInt(pair, 16) * (1 - amount) + target * amount).toString(16).padStart(2, "0"),
  );
}

function gradient(id: string, axis: number[], stops: Stop[]) {
  const [x1, y1, x2, y2] = axis;
  const colors = stops.map(([offset, color]) => `<stop offset="${offset}" stop-color="${color}"/>`).join("");
  return `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${colors}</linearGradient></defs>`;
}

export function lighting(head: string, plain?: boolean) {
  if (plain || !/^#[\da-f]{6}$/i.test(head)) return { fill: head, defs: "" };
  const color = head.toLowerCase();
  const id = "bolota-" + color.slice(1);
  const fill = `url(#${id}) ${head}`;
  const honey = "#eadbbd";
  const pearl = "#f6efe1";
  const tan = "#d8bf91";
  let defs: string;
  if (color === "#62a593") {
    defs = gradient(id, [34, 20, 55, 86], [[0, "#cde5dc"], [.15, "#86bbac"], [.49, color], [.92, "#2f735f"], [1, color]]);
  } else if (color === pearl) {
    defs = gradient(id, [33, 24, 60, 78], [[0, "#f4f4f5"], [.57, pearl], [1, tan]]);
  } else {
    const light = color === honey ? pearl : mix(color, 255, .52);
    const shade = color === honey ? tan : mix(color, 0, .16);
    defs = gradient(id, [29, 29, 53, 85], [[0, light], [.48, color], [.93, shade], [1, color]]);
  }
  return { fill, defs };
}
