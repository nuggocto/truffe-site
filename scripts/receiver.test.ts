import { expect, test } from 'bun:test'
import { loadReceiver } from '../src/scripts/receiver'

const bytes = await Bun.file('public/wasm/truffe.wasm').arrayBuffer()
const receiver = await loadReceiver(new Response(bytes, { headers: { 'Content-Type': 'application/wasm' } }))
const clean = { pci: 127, cfo: 3750, channel: 0, snr: null, sfn: 642 }

test('the receiver runs without host imports and decodes Case A and Case C', async () => {
  expect(WebAssembly.Module.imports(await WebAssembly.compile(bytes))).toEqual([])
  for (const [profile, pci, cfo, sfn, k_ssb, pdcch_config_sib1] of [
    [0, 127, 3750, 642, 10, 16],
    [1, 793, -12500, 750, 22, 164],
  ]) {
    const report = receiver.run(profile, { ...clean, pci, cfo, sfn }, false)
    expect(report.version).toBe('1.0.0')
    expect(report.candidates[0]).toMatchObject({ pci, sample_index: 4096 })
    expect(report.cfo_trace?.final_hz).toBeCloseTo(cfo, 1)
    expect(report.coarse_grid.map(g => g.hz)).toContain(report.cfo_trace!.coarse_hz)
    expect(report.mib).toMatchObject({ crc_ok: true, sfn, ssb_index: 0, k_ssb, pdcch_config_sib1 })
  }
})

test('equalization improves dense channels without changing the PSS trace', () => {
  for (const channel of [2, 3]) {
    for (const snr of [null, 10]) {
      const burst = { ...clean, channel, snr }
      const plain = receiver.run(0, burst, false)
      const equalized = receiver.run(0, burst, true)
      expect(equalized.trace).toEqual(plain.trace)
      expect(equalized.candidates[0].sss_score!).toBeGreaterThan(plain.candidates[0].sss_score!)
      expect(equalized.candidates[0].pci).toBe(clean.pci)
    }
  }
})

test('zero dB is distinct from clean input and noise has no stale MIB', () => {
  const cleanRun = receiver.run(0, clean, false)
  const noisy = receiver.run(0, { ...clean, snr: 0 }, false)
  expect(noisy.max_score).toBeLessThan(cleanRun.max_score)
  const noise = receiver.run(0, 'noise', false)
  expect(noise.candidates).toHaveLength(0)
  expect(noise.mib).toBeNull()
  expect(noise.sss_spectrum).toBeNull()
})

test('the ArrayBuffer fallback accepts bounded cf32 and rejects malformed samples', async () => {
  const rx = await loadReceiver(new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } }))
  for (const samples of [512, 16384]) {
    const silence = rx.run(1, new Uint8Array(samples * 8), false)
    expect(silence.sample_count).toBe(samples)
    expect(silence.max_score).toBe(0)
  }
  for (const size of [511 * 8, 4097, 16385 * 8]) {
    expect(() => rx.run(0, new Uint8Array(size), false)).toThrow()
  }
  expect(() => rx.run(0, new Uint8Array(4096).fill(255), false)).toThrow()
})
