# Truffe site

The [receiver book](https://github.com/nuggocto/truffe/blob/v1.0.0/docs/book.md) describes the signal processing, measurements and capture sources. The site has two ways to inspect a run.

## Receiver bench

Precomputed mode draws the six terminal scenarios from `src/data/demo-runs.json` without fetching WebAssembly. Only the single-burst and noise scenarios have evaluator reports.

Live WebAssembly loads the freestanding receiver on first use. A synthetic block has 8,192 samples, a useful PSS start at 4,096 and seed 42. The same settings reproduce the same I/Q. To compare SSS scores, select Dense 6-tap with clean input and switch the equalizer on. At 0 dB the PSS can fall below threshold before SSS runs. The published 0 dB equalization gains use known synchronization.

For a local capture, choose the matching profile and select Local .cf32. Supply 512 to 16,384 little-endian float32 I/Q pairs, centered on the synchronization block. The site reads the file into memory on the device. It sends no samples to the server.

The timer covers the synchronous WebAssembly call. Synthetic runs include signal generation. Download, initialization, file reads, input copying, JSON parsing and drawing fall outside the timer. The Samples stage reports the duration of the recording.

## Refreshing the release

Build the matching receiver tag with Zig 0.17.1 and `zig build wasm` (default optimization mode `small`). Copy `zig-out/bin/truffe.wasm` to `public/wasm/truffe.wasm`. Check the reported version against the saved runs. Update plots, capture results, release links and social artwork together.

Run `bun test`, `bun run check` and `bun run build` from the site root. The build regenerates the PNG files. The [bench decision](decisions/0001-browser-receiver.md) explains how the site uses one renderer for both modes.
