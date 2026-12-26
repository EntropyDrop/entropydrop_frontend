// The two workshops share one 16px grid. Every edge is horizontal or
// vertical, so even the one-pixel steps stay legible in the compact toolbar.
const face = 'M3 1h10v2h2v10h-2v2H3v-2H1V3h2z M3 3v10h10V3z ';
const smile = 'M5 9h1v1h4V9h1v2h-1v1H6v-1H5z';
const marks = {
  auto:      'M2 3h7V1h2v1h1v1h1v1h1v1h-1v1h-1v1h-1v1H9V5H4v2H2z M14 13H7v2H5v-1H4v-1H3v-1H2v-1h1v-1h1V9h1V8h2v3h5V9h2z',
  normal:    face + 'M5 5h2v3H5z M9 5h2v3H9z M6 10h4v1H6z',
  happy:     face + 'M4 6h1V5h1v1h1v2H6V7H5v1H4z M9 6h1V5h1v1h1v2h-1V7h-1v1H9z ' + smile,
  grin:      face + 'M4 4h1v1h1v1h1v1H6v1H5v1H4V7h1V6H4z M12 4h-1v1h-1v1H9v1h1v1h1v1h1V7h-1V6h1z M6 10h4v2H6z',
  sparkle:   'M7 1h2v3h1v2h2v1h3v2h-3v1h-2v2H9v3H7v-3H6v-2H4V9H1V7h3V6h2V4h1z M7 7v2h2V7z M12 1h2v2h-2z M2 12h2v2H2z',
  love:      'M3 2h4v2h2V2h4v2h2v5h-2v2h-2v2H9v2H7v-2H5v-2H3V9H1V4h2z M3 4v3h2V4z',
  wink:      face + 'M5 5h2v3H5z M9 6h1V5h1v1h1v2h-1V7h-1v1H9z ' + smile,
  teary:     face + 'M5 5h2v3H5z M9 5h2v3H9z M4 9h1v2H4z M11 9h1v2h-1z M6 10h4v1H6z',
  angry:     face + 'M4 4h1v1h2v3H5V6H4z M12 4h-1v1H9v3h2V6h1z M5 10h1V9h4v1h1v1H9v-1H7v1H5z',
  dizzy:     face + 'M4 5h1v1H4z M6 5h1v1H6z M5 6h1v1H5z M4 7h1v1H4z M6 7h1v1H6z M9 5h1v1H9z M11 5h1v1h-1z M10 6h1v1h-1z M9 7h1v1H9z M11 7h1v1h-1z M6 10h4v1H6z',
  shy:       face + 'M5 6h2v2H5z M9 6h2v2H9z M4 9h2v2H4z M10 9h2v2h-2z M7 11h2v1H7z',
  surprised: face + 'M5 5h2v2H5z M9 5h2v2H9z M6 8h4v4H6z M7 9v2h2V9z',
  sleepy:    'M2 2h12v3h-2v2h-2v2H8v2H6v1h8v2H2v-3h2V9h2V7h2V5h2V4H2z',
  smug:      face + 'M4 5h3v3H5V6H4z M9 5h3v1h-1v2H9z M6 10h3V9h2v2H6z',
};

export function expressionIcon(id) {
  return `<svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" shape-rendering="crispEdges"><path fill-rule="evenodd" d="${marks[id]}"/></svg>`;
}
