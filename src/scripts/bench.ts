import { runs, thresholds } from '../data/demo-runs.json'

const element = (id: string) => document.getElementById(id)!
const select = element('capture') as HTMLSelectElement
const reveal = element('reveal') as HTMLInputElement
const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('#bench .tabs button'))
const chart = element('chart')
const readout = element('readout')
const advance = element('advance')
const number = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 })
const hz = (n: number) => (n >= .0005 ? '+' : '') + number(Math.abs(n) < .0005 ? 0 : n) + ' Hz'
type Run = typeof runs[number]
let stage = 1

function plot(name: string, marks: string, labels: (string | number)[], threshold?: number) {
  element('plot-name').textContent = name
  element('gate').textContent = threshold ? 'Dashed line · ' + threshold + ' threshold' : ''
  const rule = threshold ? `<path d="M0 ${200*(1-threshold)}h1000" stroke="var(--red)" stroke-dasharray="6 5"/>` : ''
  chart.innerHTML = `
    <svg viewBox="0 -6 1000 210" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <pattern id="grid" width="50" height="20" patternUnits="userSpaceOnUse">
          <path d="M50 0H0V20" fill="none" stroke="var(--pale)" stroke-width="1"/>
        </pattern>
      </defs>
      <rect width="1000" height="200" fill="url(#grid)" stroke="var(--rule)"/>
      ${rule}${marks}
    </svg>
    <div class="axis ${labels.length === 7 ? 'grid-labels' : ''}">${labels.map(l => `<span>${l}</span>`).join('')}</div>`
}

function correlation(run: Run) {
  const { scores, indices } = run.trace
  const max = scores.length - 1
  const x = (i: number) => i * 1000 / max
  const points = scores.map((v, i) => `${x(i)},${200*(1-v)}`).join(' ')
  plot('PSS correlation', `
    <polyline class="ink-stroke" pathLength="1" points="${points}" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round" fill="none"/>
    <path id="cursor" stroke="var(--brass)" stroke-dasharray="3 3"/>
    <path id="point" stroke="var(--red)" stroke-width="9" stroke-linecap="round"/>
  `, [0, 'Sample index', number(run.windows-1)], thresholds.pss_score)

  const slider = document.createElement('input')
  slider.type = 'range'
  slider.min = '0'
  slider.max = String(max)
  slider.setAttribute('aria-label', 'Inspect a PSS peak in each sample interval')
  chart.append(slider)

  function inspect(i: number) {
    slider.value = String(i)
    const y = 200 * (1-scores[i])
    element('cursor').setAttribute('d', `M${x(i)} 0v200`)
    element('point').setAttribute('d', `M${x(i)} ${y}v0.01`)
    // Empty intervals have a sentinel index of zero, not a measured peak at sample zero.
    const start = Math.ceil(i * run.windows / scores.length)
    const end = Math.ceil((i+1) * run.windows / scores.length)-1
    const location = scores[i] ? 'Sample ' + number(indices[i]) : `Samples ${number(start)}–${number(end)}`
    readout.textContent = `${location} · Score ${scores[i].toFixed(4)}`
    slider.setAttribute('aria-valuetext', readout.textContent)
  }

  inspect(scores.indexOf(Math.max(...scores)))
  slider.oninput = () => inspect(slider.valueAsNumber)
  slider.onpointermove = event => {
    if (event.pointerType === 'mouse') inspect(Math.max(0, Math.min(max, Math.round(event.offsetX / slider.clientWidth * max))))
  }
}

function frequency(run: Run, trace: NonNullable<Run['cfo_trace']>) {
  const bars = run.coarse_grid.map(({ hz, score }, i) => {
    const color = hz === trace.coarse_hz ? 'var(--red)' : 'var(--jade)'
    return `<rect x="${(i+.2)*1000/7}" width="85" y="${(1-score)*200}" height="${score*200}" fill="${color}">
      <title>${hz} Hz · ${score}</title></rect>`
  })
  plot('Coarse offset · kHz', bars.join(''), run.coarse_grid.map(g => g.hz/1000))
  readout.textContent = `Coarse ${hz(trace.coarse_hz)} → Pass 1 ${hz(trace.first_pass_hz)} → Pass 2 ${hz(trace.second_pass_hz)}`
}

function verdict(run: Run) {
  const peak = run.candidates[0]
  if (!peak) return 'No signal'
  return peak.pci === null ? 'Ambiguous PSS' : 'PCI ' + peak.pci
}

function render() {
  const run = runs.find(r => r.id === select.value)!
  const peak = run.candidates[0]
  const trace = run.cfo_trace
  const samples = number(run.sample_count)
  const rejected = !peak || peak.pci === null
  const reason = !peak
    ? `The best score was ${run.max_score}, below the PSS threshold. No peak survived.`
    : `Two identities scored ${peak.score.toFixed(4)} and ${peak.competing_nid2_score.toFixed(4)}. Neither won by 2×.`
  let headline = verdict(run)
  let description = ''
  let detail = ''

  if (stage === 0) {
    headline = run.duration_ms + ' ms'
    description = 'Truffe slides a 512-sample window along the recording, one sample at a time.'
    detail = number(run.windows) + ' complete windows'
    plot('I/Q recording · sample extent', `
      <path d="M0 100H1000" stroke="var(--blue)" stroke-width="3" pathLength="1" class="ink-stroke"/>
      ${Array.from({ length: 65 }, (_, i) => `<path d="M${i*1000/64} 100v-${i%8 ? 12 : 36}" stroke="var(--blue)"/>`).join('')}
      <rect y="110" width="${512000/run.sample_count}" height="28" fill="var(--red)"/>`, [0,'Samples',samples])
    readout.textContent = 'First window in red · 7.68 MS/s · cf32_le'
  } else if (stage === 2 && trace) {
    frequency(run, trace)
    headline = hz(trace.final_hz)
    description = 'The red bar marks the coarse frequency estimate. Truffe compares the phase of the two PSS halves twice to refine it.'
    detail = 'Peak at sample ' + number(peak.sample_index)
  } else if (stage === 3 && run.sss_spectrum && peak?.sss_score && peak.competing_nid1_score) {
    const lines = run.sss_spectrum.map((score,i) =>
      `<path d="M${(i+.5)*1000/336} 200v-${score*200}" stroke="${i===peak.n_id_1?'var(--red)':'currentColor'}" stroke-width="${i===peak.n_id_1?3:1.6}"/>`)
    plot('SSS spectrum · 336 hypotheses', lines.join(''), [0,'SSS identity',335], thresholds.sss_score)
    headline = (peak.sss_score / peak.competing_nid1_score).toFixed(2) + '×'
    description = 'The winning sequence must score at least twice as high as the runner-up. The red line marks the winner.'
    detail = `SSS identity ${peak.n_id_1} · PSS identity ${peak.n_id_2}`
    readout.textContent = `Winner ${peak.sss_score.toFixed(4)} · Runner-up ${peak.competing_nid1_score.toFixed(4)}`
  } else {
    correlation(run)
    if (stage === 1) {
      headline = 'Peak ' + run.max_score.toFixed(4)
      description = 'Each of the 128 intervals keeps its highest score. Point at the trace or use the arrow keys to inspect a sample.'
      detail = peak ? 'PSS start · ' + run.candidates.map(c => number(c.sample_index)).join(' and ') : 'No retained peak'
    } else if (rejected) {
      description = reason
      detail = 'Search stopped before SSS. No PCI assigned.'
    } else {
      description = `The receiver combines both identities. 3 × ${peak.n_id_1} + ${peak.n_id_2} gives a candidate physical cell ID.`
      detail = run.candidates.map(c => `Sample ${number(c.sample_index)} · ${hz(c.cfo_hz)}`).join('<br>')
    }
  }

  const style = stage === 4 && !rejected ? 'verdict' : rejected && stage > 0 ? 'rejected' : ''
  element('report').innerHTML = `<div><div class="large ${style}">${headline}</div><p>${description}</p><p class="mono">${detail}</p></div>`
  advance.querySelector('span')!.textContent = stage === 4 ? 'Start again' : 'Next · ' + tabs[stage+1].textContent
  tabs.forEach((tab,i) => tab.setAttribute('aria-pressed', String(i===stage)))
  groundTruth(run)
}

function groundTruth(run: Run) {
  const expected = run.truth?.expected
  const injected = expected ? `PCI ${expected.pci} at sample ${number(expected.sample_index)}, ${hz(expected.cfo_hz)}.`
    : run.id === 'collision' ? 'Equal-power PCIs 127 and 128 at sample 4,096.'
    : run.id === 'repeat' ? 'PCI 127 at samples 36 and 153,636, +3,750 Hz.'
    : 'Noise alone. No burst injected.'
  const ids = expected ? ' PSS identity ' + expected.n_id_2 + ', SSS identity ' + expected.n_id_1 + '.' : ''
  element('manifest').textContent = injected + ids + ' ' + number(run.sample_count) + ' samples.'
  element('metrics').textContent = run.comparison
    ? Object.entries(run.comparison).filter(([key]) => key !== 'schema_version').map(([key, value]) => key + ' = ' + (value ?? 'n/a')).join('\n')
    : 'This multi-burst capture has no single-burst truth manifest, so the evaluator skipped it.'
}

tabs.forEach((tab,i) => tab.onclick = () => { stage = i; render() })
select.onchange = render
advance.onclick = () => { stage = (stage+1) % tabs.length; render() }
reveal.onchange = () => element('truth').hidden = !reveal.checked
element('truth').hidden = !reveal.checked
render()
