// Regenerates the logo, favicon, avatar and stickers from the mascot component:  npx tsx scripts/brand.tsx
import { mkdirSync, writeFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { Mascot, type Mood } from '../src/components/Mascot';

const svg = (mood: Mood, size = 512, head = false) => renderToStaticMarkup(<Mascot mood={mood} size={size} head={head} />).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ').replace(' class="shrink-0"', '');
const inner = (s: string) => s.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
const word = (x: number, y: number, size: number, a: string, b: string, anchor = 'start') => `<text x="${x}" y="${y}" font-family="Inter, system-ui, sans-serif" font-weight="900" font-size="${size}" letter-spacing="-2" text-anchor="${anchor}" fill="${a}">Neuille<tspan fill="${b}">Chess</tspan></text>`;
const wrap = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const icon = svg('logo', 200);
// one colour, for print or stamps: a pawn wearing the taped round glasses
const mono = wrap(200, 200, `<path fill="currentColor" d="M52 184h96q4-22-20-33l-9-42q30-14 27-46-4-37-46-37T54 63q-3 32 27 46l-9 42q-24 11-20 33z"/><g stroke="#fff" stroke-width="8" fill="#fff" fill-opacity=".3"><rect x="59" y="45" width="35" height="32" rx="12"/><rect x="106" y="45" width="35" height="32" rx="12"/></g><path fill="none" stroke="#fff" stroke-width="7" d="M94 58q6-8 12 0M59 57l-12-4M141 57l12-4"/><path fill="#fff" d="M66 68l13-16h6L66 74zM113 68l13-16h6l-19 22z"/>`);

mkdirSync('public/brand/stickers', { recursive: true });
writeFileSync('public/brand/icon.svg', icon);
writeFileSync('public/brand/avatar.svg', svg('avatar'));
writeFileSync('public/brand/logo-horizontal.svg', wrap(760, 200, `${inner(icon)}${word(232, 130, 82, '#e8e9f2', '#8b5cf6')}`));
writeFileSync('public/brand/logo-square.svg', wrap(400, 400, `<rect width="400" height="400" rx="64" fill="#12131d"/><g transform="translate(80 40) scale(1.2)">${inner(icon)}</g>${word(200, 350, 56, '#fff', '#a78bfa', 'middle')}`));
writeFileSync('public/brand/logo-mono.svg', mono);
writeFileSync('public/favicon.svg', icon);
for (const mood of ['neutral', 'thinking', 'surprised', 'proud', 'teacher', 'celebrate', 'frustrated', 'analysis'] as Mood[]) {
  // white die-cut border around the drawing
  writeFileSync(`public/brand/stickers/${mood}.svg`, wrap(232, 232, `<filter id="o" x="-10%" y="-10%" width="120%" height="120%"><feMorphology in="SourceAlpha" operator="dilate" radius="7" result="d"/><feFlood flood-color="#fff"/><feComposite in2="d" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter><g filter="url(#o)" transform="translate(14 14)">${inner(svg(mood, 204))}</g>`));
}
console.log('brand assets written');
