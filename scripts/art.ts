import { Resvg } from '@resvg/resvg-js'
import opentype from 'opentype.js'
import sharp from 'sharp'

const icon = await Bun.file('public/favicon.svg').text()
for (const [file, value] of [['favicon-32', 32], ['apple-touch-icon', 180]] as const) {
  const renderer = new Resvg(icon, { fitTo: { mode: 'width', value }, background: '#f6ede0' })
  await Bun.write(`public/${file}.png`, renderer.render().asPng())
}

// Use a fixed texture for reproducible builds and a low-contrast paper surface.
let seed = 41027
const grain = Buffer.alloc(240 * 240)
for (let i = 0; i < grain.length; i++) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  grain[i] = 164 + (seed >>> 26)
}
await sharp(grain, { raw: { width: 240, height: 240, channels: 1 } }).png({ palette: true }).toFile('public/grain.png')

async function font(name: string, weight: number, style = 'normal') {
  const path = `node_modules/@fontsource/${name}/files/${name}-latin-${weight}-${style}.woff`
  return opentype.parse(await Bun.file(path).arrayBuffer())
}
const title = await font('cormorant-garamond', 600)
const italic = await font('cormorant-garamond', 600, 'italic')
const mono = await font('ibm-plex-mono', 400)
const line = (f: opentype.Font, size: number, x: number, y: number, s: string, fill = '#36261d') =>
  `<path fill="${fill}" d="${f.getPath(s, x, y, size).toPathData(2)}"/>`

const painting = await sharp('public/art/rabasse-hero.webp').resize(665).png().toBuffer()
const card = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#f6ede0"/>
  <defs>
    <linearGradient id="fade"><stop stop-color="white" stop-opacity="0"/><stop offset=".08" stop-color="white"/><stop offset=".92" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient>
    <linearGradient id="end" xlink:href="#fade" x2="0" y2="1"/>
    <mask id="sides"><rect x="508" y="65" width="665" height="499" fill="url(#fade)"/></mask>
    <mask id="edges"><rect x="508" y="65" width="665" height="499" fill="url(#end)" mask="url(#sides)"/></mask>
  </defs>
  <image x="508" y="65" width="665" height="499" mask="url(#edges)" xlink:href="data:image/png;base64,${painting.toString('base64')}"/>
  <path d="M52 48H1148M52 54H1148M52 576H1148M52 582H1148" stroke="#8c6a32" stroke-width="1.4"/>
  ${line(mono, 23, 80, 146, 'TRUFFE  /  0.1.0', '#a64832')}
  ${line(title, 79, 75, 261, 'Find the signal')}
  ${line(italic, 79, 75, 344, 'in the noise.', '#a64832')}
  <path d="M80 439h80l9-4 5 7 11-2 7-14 8 22 13-65 9 74 9-27 6 10 5-6 10 5h175" stroke="#2e6a5b" fill="none" stroke-width="3"/>
  ${line(mono, 23, 80, 512, 'Offline 5G NR sync in Zig', '#233d54')}
</svg>`
await Bun.write('public/og.png', new Resvg(card).render().asPng())
