import type { runs } from '../data/demo-runs.json'

type Precomputed = typeof runs[number]
type Mib = {
  pci: number
  sample_index: number
  crc_ok: boolean
  sfn: number | null
  ssb_index: number | null
  k_ssb: number | null
  pdcch_config_sib1: number | null
}

type Report = Pick<Precomputed, 'sample_count' | 'duration_ms' | 'windows' | 'trace' |
  'max_score' | 'candidates' | 'cfo_trace' | 'sss_spectrum'> & {
  version: string
  sample_rate_hz: number
  coarse_grid: number[]
  mib: Mib | null
}

type Exports = {
  memory: WebAssembly.Memory
  truffe_init(): void
  truffe_max_samples(): number
  truffe_cf32_ptr(): number
  truffe_json_ptr(): number
  truffe_run_cf32(profile: number, length: number, equalize: number): number
  truffe_run_synthetic(profile: number, count: number, start: number, pci: number,
    cfo: number, snr: number, hasSnr: number, channel: number, equalize: number,
    sfn: number, seed: bigint): number
}

type Burst = { pci: number, cfo: number, snr: number | null, channel: number, sfn: number }
type Input = Burst | 'noise' | Uint8Array

export function checkSize(bytes: number, maxSamples: number) {
  if (bytes < 512 * 8 || bytes > maxSamples * 8 || bytes % 8 !== 0) {
    throw new Error('Choose 512 to 16,384 complete I/Q pairs (4 to 128 KiB).')
  }
}

export async function loadReceiver(response: Response) {
  if (!response.ok) throw new Error('Could not download the receiver. Try again.')

  // Some static servers send application/octet-stream, which streaming rejects.
  const source = WebAssembly.instantiateStreaming
    ? await WebAssembly.instantiateStreaming(response.clone(), {}).catch(() => null)
    : null
  const { instance } = source ?? await WebAssembly.instantiate(await response.arrayBuffer(), {})
  const rx = instance.exports as unknown as Exports
  rx.truffe_init()

  const maxSamples = rx.truffe_max_samples()
  const decoder = new TextDecoder()

  function run(profile: number, input: Input, equalize: boolean) {
    const eq = Number(equalize)
    let start: number
    let size: number

    if (input instanceof Uint8Array) {
      checkSize(input.byteLength, maxSamples)
      new Uint8Array(rx.memory.buffer, rx.truffe_cf32_ptr(), input.byteLength).set(input)
      start = performance.now()
      size = rx.truffe_run_cf32(profile, input.byteLength, eq)
    } else {
      const burst = input === 'noise' ? null : input
      const snr = burst?.snr ?? null
      start = performance.now()
      size = rx.truffe_run_synthetic(profile, 8192, 4096, burst?.pci ?? 0xffffffff,
        burst?.cfo ?? 0, snr ?? 0, Number(snr !== null), burst?.channel ?? 0,
        eq, burst?.sfn ?? -1, 42n)
    }

    const elapsed = performance.now() - start
    if (!size) throw new Error('The receiver rejected the input. Check the settings or use finite little-endian float32 I/Q pairs.')

    const bytes = new Uint8Array(rx.memory.buffer, rx.truffe_json_ptr(), size)
    const report: Report = JSON.parse(decoder.decode(bytes))
    const step = report.sample_rate_hz / 512 / 6
    const coarse_grid = report.coarse_grid.map((score, i) => ({ hz: (i - 3) * step, score }))
    return { ...report, coarse_grid, elapsed }
  }

  return { maxSamples, run }
}

export type Receiver = Awaited<ReturnType<typeof loadReceiver>>
export type LiveRun = ReturnType<Receiver['run']>
