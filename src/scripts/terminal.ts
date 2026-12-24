import { frames, styles } from '../data/tui-frames.json'

const screen = document.querySelector<SVGSVGElement>('#screen')!
const tabs = document.querySelectorAll<HTMLButtonElement>('#terminal .tabs button')
const play = document.querySelector<HTMLButtonElement>('#play')!
const step = document.querySelector<HTMLButtonElement>('#step')!
const progress = document.querySelector('#progress')!
const status = document.querySelector('#status')!
const zoom = document.querySelector<HTMLSelectElement>('#zoom')!
const narrow = matchMedia('(max-width: 1000px)')
function fit() {
  screen.setAttribute('viewBox', narrow.matches ? zoom.value : zoom.options[0].value)
}
zoom.onchange = fit
narrow.addEventListener('change', fit)
fit()

let index = 4
let timer: number | undefined

// Draw block glyphs in cell coordinates so font fallback cannot split Rabasse's face.
const quadrants: Record<string,number> = {
  '▘':1,'▝':2,'▖':4,'▗':8,'▀':3,'▄':12,'▌':5,'▐':10,'▛':7,'▜':11,'▙':13,'▟':14,'▚':9,'▞':6,'█':15,
}
function cell(char: string, x: number, y: number) {
  const block = (w: number, h: number, left = 0, top = 0) =>
    `M${x+left} ${y+top}h${w}v${h}h-${w}Z`
  if (quadrants[char]) {
    return [1,2,4,8].map((bit,i) => quadrants[char] & bit ? block(5,9,i%2*5,i>=2 ? 9 : 0) : '').join('')
  }
  const height = ('▁▂▃▄▅▆▇'.indexOf(char)+1) * 18/8
  if (height) return block(10,height,0,18-height)
  const width = ('▏▎▍▌▋▊▉'.indexOf(char)+1) * 10/8
  if (width) return block(width,18)
  if (char === '─') return block(10,1,0,9)
  if (char === '│') return block(1,18,5)
  if (char === '┄') return block(6,1,0,9)
  if (char === '┬') return block(10,1,0,9) + block(1,9,5,9)
  return ''
}

function draw() {
  const frame = frames[index]
  const replay = index < 5
  const parts: string[] = []
  frame.rows.forEach((row, line) => {
    let x = 0
    const y = line * 18
    for (const run of row) {
      const style = styles[Number(run[0])]
      const text = String(run[1])
      const width = text.length * 10
      if (style.bg !== frame.bg) parts.push(`<rect x="${x}" y="${y}" width="${width}" height="18" fill="${style.bg}"/>`)
      let blocks = ''
      const letters = Array.from(text, (char,i) => {
        const path = cell(char,x+i*10,y)
        blocks += path
        return path ? ' ' : char
      }).join('')
      if (blocks) parts.push(`<path shape-rendering="crispEdges" fill="${style.fg}" d="${blocks}"/>`)
      // SVG collapses blank runs. Anchor each word at its exported column.
      for (const word of letters.matchAll(/\S+/g)) {
        const escaped = word[0].replaceAll('&','&amp;').replaceAll('<','&lt;')
        const left = x + word.index * 10
        parts.push(`<text x="${left}" y="${y+14}" fill="${style.fg}" font-weight="${style.b ? 700 : 400}" textLength="${word[0].length*10}" lengthAdjust="spacingAndGlyphs">${escaped}</text>`)
      }
      x += width
    }
  })
  screen.style.background = frame.bg
  screen.innerHTML = parts.join('')
  screen.setAttribute('aria-label', frame.label + ' · ' + frame.stage)
  status.textContent = frame.stage
  step.hidden = play.hidden = !replay
  progress.toggleAttribute('hidden', !replay)
  Array.from(progress.children).forEach((item,i) => item.classList.toggle('on', i <= index))
  tabs.forEach((tab,i) => tab.setAttribute('aria-pressed', String(i === (replay ? 0 : index-4))))
}

function pause() {
  window.clearInterval(timer)
  timer = undefined
  play.textContent = 'Play'
}

play.onclick = () => {
  if (timer !== undefined) return pause()
  if (index === 4) { index = 0; draw() }
  play.textContent = 'Pause'
  timer = window.setInterval(() => {
    index++
    draw()
    if (index === 4) pause()
  }, 1450)
}
step.onclick = () => {
  pause()
  index = (index+1)%5
  draw()
}
tabs.forEach((tab,i) => tab.onclick = () => {
  pause()
  index = i === 0 ? 0 : i+4
  draw()
})
draw()
