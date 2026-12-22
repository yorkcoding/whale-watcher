// A twelve-month ring. How far each petal reaches shows the rating, so it reads without color.
import { MONTHS, SHORT, RANK, esc } from "./data.js";

const REACH = { Rare: 66, Uncommon: 74, Possible: 82, Good: 100, Peak: 118 };
const INNER = 58;
const SHADE = { Rare: 0.3, Uncommon: 0.42, Possible: 0.55, Good: 0.8, Peak: 1 };
const WORD = { Peak: "Peak season", Good: "Good month", Possible: "Possible", Uncommon: "Uncommon", Rare: "Rare" };

const at = (deg, r) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [(Math.cos(a) * r).toFixed(1), (Math.sin(a) * r).toFixed(1)];
};

function petal(from, to, inner, outer) {
  return `M${at(from, inner)}L${at(from, outer)}A${outer} ${outer} 0 0 1 ${at(to, outer)}L${at(to, inner)}A${inner} ${inner} 0 0 0 ${at(from, inner)}Z`;
}

export function ring(whale, levels, now) {
  const say = levels.map((l, i) => `${MONTHS[i]}: ${l}`).join(", ");
  const petals = levels.map((l, i) => {
    const a = i * 30 - 15 + 1.6;
    const [tx, ty] = at(i * 30, 140);
    const here = i === now;
    return `<path d="${petal(a, a + 26.8, INNER, 118)}" fill="rgba(255,255,255,.05)"/>
      <path d="${petal(a, a + 26.8, INNER, REACH[l])}" fill="${whale.color}" fill-opacity="${SHADE[l]}"/>
      ${here ? `<path d="${petal(a - 0.6, a + 27.4, INNER - 3, 122)}" fill="none" stroke="#ffe3a6" stroke-width="3"/><rect x="${tx - 21}" y="${ty - 13}" width="42" height="26" rx="13" fill="#ffe3a6"/>` : ""}
      <text x="${tx}" y="${ty}" dy=".35em" text-anchor="middle" font-size="16" ${here ? 'font-weight="800" style="fill:#04263d"' : 'font-weight="500"'}>${SHORT[i]}</text>`;
  }).join("");
  const words = WORD[levels[now]].split(" ");
  const center = words.map((x, i) => `<tspan x="0" dy="${i ? 23 : 0}">${esc(x)}</tspan>`).join("");
  return `<svg class="ring" viewBox="-164 -158 328 316" role="img" aria-label="${esc(whale.name)} through the year. ${say}.">
    ${petals}
    <text class="now-word" text-anchor="middle" font-size="22" y="${words.length > 1 ? 12 : 22}">${center}</text>
    <text text-anchor="middle" font-size="16" y="-18" style="fill:#c6e6ee">${SHORT[now]}</text></svg>`;
}

export function ringKey(levels, color) {
  const used = ["Peak", "Good", "Possible", "Uncommon", "Rare"].filter((l) => levels.includes(l));
  if (used.length < 2) return "";
  return `<ul class="ring-key">${used.map((l) => `<li><i style="--whale:${color};height:${8 + RANK[l] * 7}px;opacity:${SHADE[l]}"></i>${l}</li>`).join("")}</ul>`;
}
