const mix = (a,b,t) => a && b && a.map((v,i)=>v*(1-t)+b[i]*t);
const lum = ([r,g,b]) => .299*r + .587*g + .114*b;
const chroma = rgb => Math.max(...rgb) - Math.min(...rgb);
const warm = ([r,g,b]) => r - b >= 24 && r - g >= 8 && g >= b - 4 && r > 66;
const white = rgb => lum(rgb) > 165 && chroma(rgb) < 36;
const hex = rgb => '#' + rgb.map(c => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')).join('');
const delta = (a,b) => Math.hypot(...a.map((c,i) => c-b[i]));
const middle = arr => arr.sort((a,b) => a-b)[Math.floor(arr.length / 2)];
const median = rgbs => rgbs.length ? [0,1,2].map(i => middle(rgbs.map(rgb => rgb[i]))) : null;

// The photograph contains shadows and specular reflections. Choose an observed
// midtone, then keep the extremes readable under the editor's directional lights.
function display(rgb) {
  if (lum(rgb) < 48) {
    const k = Math.max(0, 36 - lum(rgb));
    return hex(rgb.map(c => c + k));
  }
  if (white(rgb)) return hex(rgb.map(c => c + Math.min(32, Math.max(0, (223 - lum(rgb)) * .65))));
  return hex(rgb);
}

// Take a small median patch instead of a single noisy pixel. Out-of-image samples
// are missing data, never clamped into an unrelated strip of background.
function sample(photo, location, radius) {
  if (!location) return null;
  const { width, height, data } = photo;
  if (!radius) {
    const [x,y] = location.map(Math.round);
    const k = 4*(y*width+x);
    if (x<0 || y<0 || x>=width || y>=height || data[k+3]<180) return null;
    return [data[k],data[k+1],data[k+2]];
  }
  const pixels = [];
  for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) {
    const x = Math.round(location[0]+radius*i/3), y = Math.round(location[1]+radius*j/3);
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    const k = (y*width+x)*4;
    if (data[k+3] >= 180) pixels.push([data[k], data[k+1], data[k+2]]);
  }
  return pixels.length >= 24 ? median(pixels) : null;
}

export { mix, lum, chroma, warm, white, hex, delta, median, display, sample };
