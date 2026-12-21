// Simple original drawings of each whale at the surface: its blow and its back.
const SEA = "M0 118c22-7 40-7 60 0s40 7 60 0 40-7 60 0 40 7 60 0 40-7 60 0 40 7 60 0 40-7 60 0v42H0z";

const BACKS = {
  gray: '<path d="M96 122c18-22 52-31 92-29 20 1 34 6 44 4 7-1 9-6 15-6 5 0 7 5 13 6 4 .5 5-3 9-2.500s4 4 8 4.500 5-2.500 8.500-1.500 3.500 4 7 5 4.500-1.500 7.500 0 14 9 24 19z"/>',
  humpback: '<path d="M104 122c16-23 48-33 84-33 22 0 34 2 45-1 5-1.500 7-9 14-12 1 5 .5 10 4 14 26 7 48 17 66 32z"/>',
  blue: '<path d="M60 122c26-17 70-26 128-26 56 0 92 6 122 13 5 1 7-3 12-6 0 4 0 7 3 9 12 3 22 6 30 10z"/>',
  fin: '<path d="M70 122c26-20 70-30 122-29 38 .5 62 5 80 8 6-2 10-11 21-17-2 9-1 16 5 22 16 4 30 9 42 16z"/>',
  minke: '<path d="M132 122c13-17 33-26 57-26 13 0 22 1 30 3 6-3 9-13 20-18-3 10-2 17 4 22 15 4 28 11 39 19z"/>',
  orca: '<path d="M92 122c14-14 34-20 57-21 4-24 8-48 20-64 4 25 7 46 13 65 18 3 33 10 45 20z"/><path d="M236 122c9-10 21-14 35-15 5-10 11-19 24-24-5 11-4 19 0 26 12 3 21 7 29 13z"/>',
};

const puff = (d) => `<path class="mist" d="${d}"/>`;
const BLOWS = {
  gray: puff("M128 92c-3-14-27-22-29-40-1.500-13 9-20 18-16 6 2.500 9 7 11 13 2-6 5-10.500 11-13 9-4 19.500 3 18 16-2 18-26 26-29 40z"),
  humpback: puff("M138 88c-6-7-28-10-31-27-2-14 13-24 31-24s33 10 31 24c-3 17-25 20-31 27z"),
  blue: puff("M124 97c-3-30-14-52-12-76 1-10 6-15 13-15s12 5 13 15c2 24-10 46-14 76z"),
  fin: puff("M126 95c-3-22-19-36-18-54 1-10 8-15 18-15s17 5 18 15c1 18-15 32-18 54z"),
  minke: `<g opacity=".5">${puff("M160 96c-2-6-9-8-9-14s4-8 9-8 9 2 9 8-7 8-9 14z")}</g>`,
  orca: "",
};

export function sketch(id) {
  const tidy = (s) => s.replace(/(\d*\.\d)00/g, "$1");
  return `<svg class="sketch" viewBox="0 0 400 156" aria-hidden="true">
    <defs><linearGradient id="mist" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".6" stop-color="#e2f8fb" stop-opacity=".85"/><stop offset="1" stop-color="#fff"/></linearGradient>
    <linearGradient id="haze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1f7fa3"/><stop offset="1" stop-color="#8fd9e2"/></linearGradient>
    <linearGradient id="seatop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a9fb6"/><stop offset="1" stop-color="#0b4a70"/></linearGradient></defs>
    <rect width="400" height="156" fill="url(#haze)"/><g fill="url(#mist)">${tidy(BLOWS[id])}</g>
    <g fill="#12324c" stroke="#0a2238" stroke-width="1.5" stroke-linejoin="round">${tidy(BACKS[id])}</g>
    <path d="${SEA}" fill="url(#seatop)"/></svg>`;
}
