import { runs, thresholds } from '../data/demo-runs.json'
import { checkSize, loadReceiver, type LiveRun, type Receiver } from './receiver'

const element = (id: string) => document.getElementById(id)!
const select = element('capture') as HTMLSelectElement
const reveal = element('reveal') as HTMLInputElement
const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('#bench .tabs button'))
const chart = element('chart')
const readout = element('readout')
const advance = element('advance')
const number = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 })
const hz = (n: number) => (n >= .0005 ? '+' : '') + number(Math.abs(n) < .0005 ? 0 : n) + ' Hz'
type SavedRun = typeof runs[number]
type Run = SavedRun | LiveRun
let run: Run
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
    const location = scores[i] ? 'Sample ' + number(indices[i])
      : end < start ? 'Empty interval' : `Samples ${number(start)}–${number(end)}`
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

function rejection(peak: Run['candidates'][number] | undefined) {
  if (!peak) return ['No peak', `The best PSS score was ${run.max_score.toFixed(4)}. No window reached the 0.15 threshold.`]
  switch (peak.status) {
    case 'ambiguous_pss':
      return ['Ambiguous PSS', `Two identities scored ${peak.score.toFixed(4)} and ${peak.competing_nid2_score.toFixed(4)}. Neither won by 2×.`]
    case 'incomplete_window':
      return ['Short capture', 'The recording ends before the full SSS window. Include at least 1,608 samples from the PSS start.']
    case 'pss_only':
      return ['PSS only', 'The secondary signal fell below the energy or score threshold.']
    case 'ambiguous_sss':
      return ['Ambiguous SSS', 'The best SSS score fell short of twice the runner-up.']
  }
}

function candidateLabel(peak: Run['candidates'][number]) {
  if (peak.status === 'candidate_pci' && peak.pci != null) return 'PCI ' + peak.pci
  switch (peak.status) {
    case 'ambiguous_pss': return 'Ambiguous PSS'
    case 'incomplete_window': return 'Short capture'
    case 'pss_only': return 'PSS only'
    case 'ambiguous_sss': return 'Ambiguous SSS'
    default: return peak.status
  }
}

function broadcast(live: LiveRun) {
  const { mib } = live
  if (!mib) return '<p class="mono">No complete PCI candidate for PBCH.</p>'
  const label = `MIB · PCI ${mib.pci} · Sample ${number(mib.sample_index)}`
  if (!mib.crc_ok) return `<p class="mono rejected">${label}<br>PBCH validation failed.</p>`
  return `<p class="mono mib">${label}<br>CRC-24C PASS<br>SFN ${mib.sfn} · SSB index ${mib.ssb_index}<br>k_SSB ${mib.k_ssb} · PDCCH ${mib.pdcch_config_sib1}</p>`
}

function render() {
  const peak = run.candidates[0]
  const trace = run.cfo_trace
  const samples = number(run.sample_count)
  const rejected = rejection(peak)
  let headline = rejected ? rejected[0] : 'PCI ' + peak.pci
  let description = ''
  let detail = ''

  if (stage === 0) {
    headline = number(run.duration_ms) + ' ms'
    description = 'Truffe slides a 512-sample window along the recording, one sample at a time.'
    detail = number(run.windows) + ' complete windows'
    plot('I/Q recording · sample extent', `
      <path d="M0 100H1000" stroke="var(--blue)" stroke-width="3" pathLength="1" class="ink-stroke"/>
      ${Array.from({ length: 65 }, (_, i) => `<path d="M${i*1000/64} 100v-${i%8 ? 12 : 36}" stroke="var(--blue)"/>`).join('')}
      <rect y="110" width="${512000/run.sample_count}" height="28" fill="var(--red)"/>`, [0,'Samples',samples])
    const rate = 'sample_rate_hz' in run ? run.sample_rate_hz / 1e6 : 7.68
    readout.textContent = `First window in red · ${rate} MS/s · cf32_le`
  } else if (stage === 2 && trace) {
    frequency(run, trace)
    headline = hz(trace.final_hz)
    description = 'The red bar marks the coarse frequency estimate. Truffe compares the phase of the two PSS halves twice to refine it.'
    detail = 'Peak at sample ' + number(peak.sample_index)
  } else if (stage === 3 && run.sss_spectrum && peak) {
    const lines = run.sss_spectrum.map((score,i) =>
      `<path d="M${(i+.5)*1000/336} 200v-${score*200}" stroke="${i===peak.n_id_1?'var(--red)':'currentColor'}" stroke-width="${i===peak.n_id_1?3:1.6}"/>`)
    plot('SSS spectrum · 336 hypotheses', lines.join(''), [0,'SSS identity',335], thresholds.sss_score)
    const best = peak.sss_score ?? Math.max(...run.sss_spectrum)
    const second = peak.competing_nid1_score
    headline = 'SSS ' + best.toFixed(4)
    description = rejected ? rejected[1] : 'The red line marks the winner. Its score must reach 0.15 and beat every other identity by at least 2×.'
    detail = rejected ? 'No PCI assigned to this peak.' : `SSS identity ${peak.n_id_1} · PSS identity ${peak.n_id_2}`
    readout.textContent = `Best ${best.toFixed(4)}` + (second ? ` · Runner-up ${second.toFixed(4)} · ${(best/second).toFixed(2)}×` : '')
  } else {
    correlation(run)
    if (stage === 1) {
      headline = 'Peak ' + run.max_score.toFixed(4)
      description = 'Each of the 128 intervals keeps its highest score. Point at the trace or use the arrow keys to inspect a sample.'
      detail = peak ? 'PSS start · ' + run.candidates.map(c => number(c.sample_index)).join(' and ') : 'No retained peak'
    } else if (rejected) {
      description = rejected[1]
      detail = run.candidates.length > 1
        ? run.candidates.map(c => `${candidateLabel(c)} · Sample ${number(c.sample_index)} · ${hz(c.cfo_hz)}`).join('<br>')
        : peak ? 'No PCI assigned to this peak.' : 'No PCI assigned.'
    } else {
      description = `The receiver combines both identities. 3 × ${peak.n_id_1} + ${peak.n_id_2} gives a candidate physical cell ID.`
      detail = run.candidates.map(c => `${candidateLabel(c)} · Sample ${number(c.sample_index)} · ${hz(c.cfo_hz)}`).join('<br>')
    }
  }

  const style = stage === 4 && !rejected ? 'verdict' : rejected && stage > 0 ? 'rejected' : ''
  const mib = stage === 4 && 'mib' in run ? broadcast(run) : ''
  element('report').innerHTML = `<div><div class="large ${style}">${headline}</div><p>${description}</p><p class="mono">${detail}</p>${mib}</div>`
  advance.querySelector('span')!.textContent = stage === 4 ? 'Start again' : 'Next · ' + tabs[stage+1].textContent
  tabs.forEach((tab,i) => tab.setAttribute('aria-pressed', String(i===stage)))
  if ('truth' in run) groundTruth(run)
}

function groundTruth(run: SavedRun) {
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

const lab = element('lab') as HTMLFormElement
const field = (id: string) => element(id) as HTMLInputElement
const profile = element('profile') as HTMLSelectElement
const source = element('source') as HTMLSelectElement
const burst = element('burst') as HTMLFieldSetElement
const runtime = element('runtime')
const cfo = field('cfo')
const snr = element('snr') as HTMLSelectElement
const channel = element('channel') as HTMLSelectElement
let receiver: Promise<Receiver> | undefined
let runToken = 0
let invalidated = false

function showEvidence(visible: boolean) {
  element('evidence').hidden = element('stages').hidden = !visible
}

function configure() {
  const limit = profile.value === '0' ? 7500 : 15000
  if (Number(cfo.max) !== limit) {
    cfo.min = String(-limit)
    cfo.max = String(limit)
    if (Math.abs(cfo.valueAsNumber) > limit) cfo.valueAsNumber = Math.sign(cfo.valueAsNumber) * limit
  }

  burst.hidden = burst.disabled = source.value !== 'burst'
  element('local').hidden = source.value !== 'file'
  element('hint').textContent = source.value === 'file'
    ? 'Match the profile to your recording. Use 512 to 16,384 little-endian float32 I/Q pairs (128 KiB maximum).'
    : source.value === 'noise' ? 'The same seed replays the same noise on every run.'
    : `CFO range ±${number(limit)} Hz. Try Dense 6-tap with clean input, then switch the equalizer on and compare the SSS score.`
}

async function runLive() {
  const token = ++runToken
  invalidated = false
  configure()
  runtime.classList.remove('error')
  showEvidence(false)
  if (!lab.reportValidity()) {
    runtime.textContent = 'Check the highlighted field.'
    return
  }

  try {
    if (!receiver) {
      runtime.textContent = 'Loading WebAssembly (111 KiB)...'
      receiver = fetch('/wasm/truffe.wasm').then(loadReceiver).catch(error => {
        receiver = undefined
        throw error
      })
    }
    const rx = await receiver
    if (token !== runToken || lab.hidden) return
    if (!lab.checkValidity()) {
      runtime.textContent = 'Check the highlighted field.'
      return
    }

    const code = Number(profile.value)
    const eq = field('equalize').checked
    if (source.value === 'file') {
      const file = field('samples').files?.[0]
      if (!file) {
        runtime.textContent = 'Choose a local capture to run.'
        return
      }
      checkSize(file.size, rx.maxSamples)
      const bytes = new Uint8Array(await file.arrayBuffer())
      if (token !== runToken || lab.hidden) return
      run = rx.run(code, bytes, eq)
    } else {
      run = rx.run(code, source.value === 'noise' ? 'noise' : {
        pci: field('pci').valueAsNumber, cfo: cfo.valueAsNumber,
        channel: Number(channel.value), snr: snr.value === '' ? null : Number(snr.value),
        sfn: field('sfn').valueAsNumber,
      }, eq)
    }

    const score = run.candidates[0]?.sss_score
    runtime.textContent = `Truffe ran in ${run.elapsed.toFixed(2)} ms in WebAssembly (small)` +
      (score == null ? '' : ` · SSS ${score.toFixed(4)}`)
    showEvidence(true)
    render()
  } catch (error) {
    if (token !== runToken || lab.hidden) return
    runtime.classList.add('error')
    runtime.textContent = error instanceof Error ? error.message : 'Could not run the receiver.'
  }
}

function showSaved() {
  run = runs.find(r => r.id === select.value)!
  render()
}

function mode(live: boolean) {
  lab.hidden = !live
  element('saved').hidden = live
  element('saved-mode').setAttribute('aria-pressed', String(!live))
  element('live-mode').setAttribute('aria-pressed', String(live))
  element('truth').hidden = live || !reveal.checked
  if (live) {
    stage = 4
    void runLive()
  } else {
    runToken += 1
    invalidated = false
    stage = 1
    showEvidence(true)
    showSaved()
  }
}

element('live-mode').onclick = () => mode(true)
element('saved-mode').onclick = () => mode(false)
lab.oninput = () => {
  if (!lab.checkValidity()) {
    runToken += 1
    invalidated = true
    showEvidence(false)
    runtime.classList.remove('error')
    runtime.textContent = 'Check the highlighted field.'
  }
}
lab.addEventListener('focusout', () => {
  if (invalidated && lab.checkValidity()) void runLive()
})
lab.onchange = runLive
lab.onsubmit = event => { event.preventDefault(); void runLive() }
tabs.forEach((tab,i) => tab.onclick = () => { stage = i; render() })
select.onchange = showSaved
advance.onclick = () => { stage = (stage+1) % tabs.length; render() }
reveal.onchange = () => element('truth').hidden = !reveal.checked
mode(false)
