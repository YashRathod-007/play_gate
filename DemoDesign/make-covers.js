// Generates original flat-colour SVG cover art for the demo catalogue.
const fs = require('fs');
const path = require('path');

const W = 600, H = 800;
const covers = {
  'starfall-drifters': { bg: '#2B2A4C', shapes: [
    '<circle cx="430" cy="230" r="120" fill="#F2C14E"/>',
    '<circle cx="470" cy="200" r="120" fill="#2B2A4C"/>',
    '<polygon points="90,560 300,430 510,560 300,520" fill="#9270C5"/>',
    '<circle cx="120" cy="150" r="6" fill="#fff"/><circle cx="200" cy="90" r="4" fill="#fff"/><circle cx="520" cy="420" r="5" fill="#fff"/>'] },
  'ironvale-tactics': { bg: '#3A4A3F', shapes: [
    '<polygon points="0,560 160,300 300,480 440,260 600,560" fill="#52665A"/>',
    '<polygon points="0,640 200,420 360,560 600,380 600,800 0,800" fill="#2A352D"/>',
    '<polygon points="300,170 340,190 340,230 300,250 260,230 260,190" fill="#E8D8A0"/>'] },
  'hollow-pines': { bg: '#DDE6EE', shapes: [
    '<polygon points="150,640 230,380 310,640" fill="#2F4A44"/>',
    '<polygon points="270,660 370,300 470,660" fill="#264038"/>',
    '<polygon points="400,640 470,420 540,640" fill="#2F4A44"/>',
    '<rect x="0" y="640" width="600" height="160" fill="#fff"/>',
    '<circle cx="480" cy="150" r="48" fill="#fff"/>'] },
  'tidebreaker': { bg: '#1F5F7A', shapes: [
    '<rect x="0" y="470" width="600" height="330" fill="#174A5F"/>',
    '<path d="M0 470 Q75 430 150 470 T300 470 T450 470 T600 470" fill="none" stroke="#7FC8DC" stroke-width="10"/>',
    '<rect x="250" y="250" width="30" height="230" fill="#F4F1EA"/>',
    '<polygon points="250,250 280,250 265,200" fill="#E4572E"/>',
    '<rect x="220" y="470" width="90" height="16" fill="#F4F1EA"/>'] },
  'ember-court': { bg: '#6E2A2A', shapes: [
    '<rect x="150" y="250" width="170" height="250" rx="12" fill="#F4E9D8" transform="rotate(-12 235 375)"/>',
    '<rect x="270" y="240" width="170" height="250" rx="12" fill="#E7B65B" transform="rotate(10 355 365)"/>',
    '<circle cx="355" cy="365" r="34" fill="#6E2A2A"/>'] },
  'paper-kingdoms': { bg: '#F1EAF8', shapes: [
    '<polygon points="100,600 300,360 500,600" fill="#9270C5"/>',
    '<polygon points="300,360 500,600 330,640" fill="#7541B8"/>',
    '<polygon points="220,300 300,200 380,300" fill="#fff"/>',
    '<rect x="0" y="640" width="600" height="160" fill="#E6E2EA"/>'] },
  'quiet-orbit': { bg: '#14172B', shapes: [
    '<circle cx="300" cy="360" r="170" fill="none" stroke="#3C4170" stroke-width="3"/>',
    '<circle cx="300" cy="360" r="95" fill="#E8E6F2"/>',
    '<circle cx="300" cy="190" r="16" fill="#F2C14E"/>',
    '<circle cx="120" cy="120" r="4" fill="#fff"/><circle cx="500" cy="540" r="4" fill="#fff"/><circle cx="460" cy="110" r="3" fill="#fff"/>'] },
  'rustline-racers': { bg: '#C9733A', shapes: [
    '<circle cx="430" cy="210" r="90" fill="#F6D58E"/>',
    '<polygon points="0,520 600,440 600,800 0,800" fill="#9C4F22"/>',
    '<rect x="170" y="400" width="260" height="52" rx="10" fill="#25232A"/>',
    '<circle cx="225" cy="458" r="30" fill="#25232A"/><circle cx="375" cy="458" r="30" fill="#25232A"/>',
    '<circle cx="225" cy="458" r="12" fill="#C9733A"/><circle cx="375" cy="458" r="12" fill="#C9733A"/>'] },
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const games = JSON.parse(fs.readFileSync(path.join(__dirname, 'games.json'), 'utf8'));
const outDir = path.join(__dirname, 'covers');
fs.mkdirSync(outDir, { recursive: true });

const light = new Set(['hollow-pines', 'paper-kingdoms']);
for (const g of games) {
  const c = covers[g.id];
  if (!c) continue;
  const fg = light.has(g.id) ? '#25232A' : '#FFFFFF';
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800" width="${W}" height="${H}">`,
    `  <rect width="600" height="800" fill="${c.bg}"/>`,
    ...c.shapes.map((s) => `  ${s}`),
    `  <text x="40" y="720" fill="${fg}" font-family="Segoe UI,Arial,sans-serif" font-size="42" font-weight="700">${esc(g.title)}</text>`,
    `</svg>\n`,
  ].join('\n');
  const outPath = path.join(outDir, `${g.id}.svg`);
  fs.writeFileSync(outPath, svg, 'utf8');
  console.log('Wrote', outPath);
}