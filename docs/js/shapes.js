// One small mark per species, so color is never the only clue.
// Points are for a mark of radius 1.
const ring = (n, turn = 0, r = 1) => Array.from({ length: n }, (_, i) => {
  const a = turn + (i / n) * Math.PI * 2;
  return [Math.cos(a) * r, Math.sin(a) * r];
});

const POINTS = {
  circle: ring(28, 0, 0.92),
  diamond: ring(4, 0, 1.12),
  triangle: ring(3, -Math.PI / 2, 1.18).map(([x, y]) => [x, y + 0.18]),
  square: ring(4, Math.PI / 4, 1.12),
  hexagon: ring(6, 0, 1.02),
  star: ring(10, -Math.PI / 2).map(([x, y], i) => (i % 2 ? [x * 0.55, y * 0.55] : [x * 1.22, y * 1.22])),
  pentagon: ring(5, -Math.PI / 2, 1.1),
  trapezoid: [[-0.55, -0.8], [0.55, -0.8], [1.12, 0.8], [-1.12, 0.8]],
  shield: [[-0.9, -0.9], [0.9, -0.9], [0.9, 0.2], [0, 1.15], [-0.9, 0.2]],
  arch: [...ring(24).filter(([, y]) => y <= 0.01).sort((a, b) => a[0] - b[0]).map(([x, y]) => [x * 1.05, y * 1.3 + 0.4]), [1.05, 0.85], [-1.05, 0.85]],
  cross: [[-0.38, -1.05], [0.38, -1.05], [0.38, -0.38], [1.05, -0.38], [1.05, 0.38], [0.38, 0.38], [0.38, 1.05], [-0.38, 1.05], [-0.38, 0.38], [-1.05, 0.38], [-1.05, -0.38], [-0.38, -0.38]],
  drop: [[0, -1.25], ...ring(20, -Math.PI / 4).filter((_, i) => i <= 15).map(([x, y]) => [x * 0.88, y * 0.88 + 0.28])],
  oval: ring(28).map(([x, y]) => [x * 1.2, y * 0.68]),
  lance: [[0, -1.3], [0.52, 0], [0, 1.3], [-0.52, 0]],
};

export function traceShape(ctx, shape, x, y, r) {
  ctx.beginPath();
  POINTS[shape].forEach(([px, py], i) => ctx[i ? "lineTo" : "moveTo"](x + px * r, y + py * r));
  ctx.closePath();
}

export function shapeSVG(whale, size = 20) {
  const pts = POINTS[whale.shape].map(([x, y]) => `${(x * 9).toFixed(1)},${(y * 9).toFixed(1)}`).join(" ");
  return `<svg class="mark" width="${size}" height="${size}" viewBox="-12 -12 24 24" aria-hidden="true">`
    + `<polygon points="${pts}" fill="${whale.color}" stroke="#04203a" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
}
