import { expressionIcon } from '../../src/expression-icons.js';

function catHead(halfWidth) {
  const left = 12 - halfWidth;
  const right = 12 + halfWidth;
  return `<path d="M${left} 20V4l4 4H${right - 4}l4-4v16z"/>
    <path stroke="none" fill="currentColor" d="M${left + 2} 11h2v3h-2zM${right - 4} 11h2v3h-2zM11 15h2v2h-2z"/>`;
}

const paths = {
  'head-narrow': catHead(6),
  'head-standard': catHead(8),
  'head-wide': catHead(10),
  cat: '<path fill="currentColor" stroke="none" d="M4 4h3v2h2v3h6V6h2V4h3v14h-2v2H6v-2H4z"/><path fill="#0a585b" stroke="none" d="M7 12h2v2H7zm8 0h2v2h-2zm-4 3h2v1h-2z"/>',
  undo: '<path d="M9 15 4 10l5-5M4 10h10a5 5 0 0 1 0 10h-2"/>',
  redo: '<path d="m15 15 5-5-5-5m5 5H10a5 5 0 0 0 0 10h2"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  shuffle: '<path d="M3 6h3c4 0 6 12 10 12h5m-4-4 4 4-4 4M3 18h3c1.5 0 2.7-1.7 3.9-4.1M14 8c.7-1.2 1.4-2 2.5-2H21m-4-4 4 4-4 4"/>',
  cube: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3ZM4 7.5l8 4.5 8-4.5M12 12v9"/>',
  grid: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M9 4v16m6-16v16M4 9h16M4 15h16"/>',
  backdrop: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M4 11.5 20 8.5M4 16.5 20 13.5"/>',
  mouse: '<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 7v3"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  focus: '<path d="M9 4H4v5m11-5h5v5m0 6v5h-5M4 15v5h5"/><circle cx="12" cy="12" r="2"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  sliders: '<path d="M4 6h5m4 0h7M4 12h10m4 0h2M4 18h3m4 0h9M9 4v4m5 2v4m-7 2v4"/>',
  reset: '<path d="M3.5 11a8.5 8.5 0 1 1 2 6.5M3.5 5.5V11H9"/>',
  palette: '<path d="M20.4 15a3 3 0 0 0 1.1-2.6 9.5 9.5 0 1 0-9.7 9c1.3 0 2.2-.7 2.2-1.8 0-.9-.7-1.1-.7-2 0-1.1.8-1.8 2-1.8H18c1 0 1.7-.2 2.4-.8Z"/><path stroke-width="2.4" d="M7.5 10h.1m4-3.5h.1m4.7 2h.1m-9.9 6.3h.1"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  'ear-pointed': '<path d="M4 16 6 7l5 7m9 2-2-9-5 7M4 16h16v4H4z"/>',
  'ear-big': '<path d="M4 16 5 4l6 10m9 2-1-12-6 10M4 16h16v4H4z"/>',
  'ear-tufted': '<path d="M4 16 6 6l5 8M6 6 4 3m16 13-2-10-5 8m5-8 2-3M4 16h16v4H4z"/>',
  'ear-fold': '<path d="M4 16v-5l4-2 3 3m9 4v-5l-4-2-3 3M4 16h16v4H4z"/>',
  'ear-round': '<path d="M5 16c0-4 1-6 3-6s3 2 3 6m8 0c0-4-1-6-3-6s-3 2-3 6M4 16h16v4H4z"/>',
  'body-sleek': '<path d="M3 8h18v6H3zM5 14v6m4-6v6m6-6v6m4-6v6"/>',
  'body-oriental': '<path d="M3 7h18v5H3zM5 12v8m4-8v8m6-8v8m4-8v8"/>',
  'body-fluffy': '<path d="M3 6h18v9H3zM5 15v5m4-5v5m6-5v5m4-5v5"/>',
  'body-chubby': '<path d="M4 7h16v9H4zM6 16v4m4-4v4m4-4v4m4-4v4"/>',
  'body-munchkin': '<path d="M3 10h18v6H3zM5 16v3m4-3v3m6-3v3m4-3v3"/>',
  'tail-high': '<path d="M4 18h8v-5H4m8 0c3-2 4-7 2-9-1-1-3 0-3 1"/>',
  'tail-fluffy': '<path d="M4 18h7v-5H4m7 1 5-6 3 2-4 7h-4"/>',
  'tail-curved': '<path d="M4 17h7v-5H4m7 2c3 2 5 2 8-2 1-1 1-3 0-4"/>',
  'tail-bob': '<path d="M4 18h9v-5H4m9 1a2.5 2.5 0 1 1 3-3"/>',
  'tail-curl': '<path d="M4 18h8v-5H4m8 1 3-3V6h-4v3"/>',
  'anim-idle': '<circle cx="12" cy="12" r="4"/><path d="M12 3v2m0 14v2M3 12h2m14 0h2"/>',
  'anim-walk': '<path d="M5 17h3l2-5h5l2 5h2M9 12l-1-4h7l2 4"/>',
  'anim-run': '<path d="M3 14h4l3-6h6l2 4h3M7 18l3-4m4 4 2-4"/>',
  'anim-sit': '<path d="M6 19h12M9 19V9l4-3 3 4v9M9 14l5 5"/>',
  'anim-loaf': '<path d="M3.5 18h17M5 18v-3c0-3 2.5-5 6-5h2.5l1-3.5L16.2 9l1.6-2.5L19 10c1 1.2 1 3.2 0 5v3m-5.5-2.5c1 0 1.8.8 1.8 2.5"/>',
  'anim-knead': '<circle cx="8" cy="11" r="2.2"/><circle cx="16" cy="14.2" r="2.2"/><path d="M5.8 7h.1M8 5.8h.1M10.2 7h.1M13.8 10.2h.1M16 9h.1M18.2 10.2h.1" stroke-width="2.1"/><path d="M3.5 19.5c3.5-1.8 13.5-1.8 17 0"/>',
  'anim-groom': '<path d="M5 11.5V6l3 2.5h5L16 6v5.5c0 3.3-2.4 5.5-5.5 5.5S5 14.8 5 11.5ZM15 19c2.5-1 4-3.5 4-6.5a2 2 0 0 0-4 0c0 1.1.5 2 1.4 2.5m2.1-6.5c1 .8 1.5 2 1.5 3.3"/>',
  'anim-stretch': '<path d="M2 5c1 4 3 2 6 4l5 5 3-2v3l4 1-1 2H4m1-9-1 9m6-5-1 5m5 0h8"/>',
  'anim-listen': '<path d="m5 12-2-6 5 2 4-2 2-4 3 6a6 6 0 1 1-12 4ZM9 13l.5-.2M14 11l.5-.2M19 4q2 1 2 4M11 16l2-.7"/>',
  'anim-shake': '<path d="M4 15l5-3 4 2 6-5m-6 5-3 4-4-2m11-5 3 2-5 5-3-1"/>',
  'anim-bat': '<path d="M4 20v-5c0-3 4-3 4 0v2l4-8c1-2 4-1 4 1l-2 5q-2 6-6 6M8 5l1 2m6-5v2m5 1-1.5 1.5"/>',
  'anim-yawn': '<path d="M4 11V4l5 3h6l5-3v7a8 8 0 1 1-16 0Zm3-1 2 1m6 0 2-1"/><circle cx="12" cy="15" r="2.5"/>',
  'anim-roll': '<path d="M3 12a9 9 0 0 1 16-6l2 3m0-5v5h-5M21 13a9 9 0 0 1-16 5l-2-3m0 5v-5h5"/><circle cx="12" cy="12" r="2"/>',
  'anim-stalk': '<path d="M4 6.5 6.5 10.5M6.5 19v-8.5l8.8 4.5v4m0-4 3.7 1.8M17.2 11.5l3.3 1.5-3.3 1.5M9.2 6.8c1.5-.8 3-.5 4 .5M10.8 4.4c1.4-.6 2.7-.3 3.6.5"/>',
  'anim-sleep': '<path d="M4 18h16M5.5 18c0-3.8 2.8-6 6.5-6s6.5 2.2 6.5 6M9.2 15.6c1.2.9 3.8.9 5 0M14.5 5.2h4.8l-4.8 4.3h4.8"/>',
  'anim-happy': '<path d="M12 4v10m-4-6 4-4 4 4M5 19c2-2 12-2 14 0"/>',
  'anim-pause': '<path d="M9 6v12m6-12v12"/>',
};

export function icon(name) {
  if (name.startsWith('expr-')) return expressionIcon(name.slice(5));
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
}
