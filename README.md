# Truffe site

Static Astro site for [Truffe 1.0.0](https://github.com/nuggocto/truffe/tree/v1.0.0). The production URL is https://truffe.nuggocto.com.

## Local development

Use Bun 1.4.5 and Node.js 22.23.4 or newer for the Astro CLI. Run these commands from the repository root.

```sh
bun install --frozen-lockfile
bun run dev
```

Open the address printed by Astro. Stop the development server with Ctrl+C.

```sh
bun run art
bun run check
bun test
bun run build
bun run preview
```

The build also runs the art script. It uses the SVG emblem, the hero painting and local Fontsource fonts to regenerate the PNG icons, paper grain and social card. Astro writes the two pages and their assets to `dist/`. The dependency overrides keep Astro's checker on a compatible language server and TSX converter.

## Cloudflare Pages

Connect the site repository to a Pages project and select the production branch `shrek`. Use the repository root as the build directory.

| Setting | Value |
| --- | --- |
| Build command | `bun install --frozen-lockfile && bun run build` |
| Output directory | `dist` |
| Environment | `BUN_VERSION=1.4.5`, `NODE_VERSION=26.15.1` |
| Custom domain | `truffe.nuggocto.com` |

Add the custom domain in Pages and follow its DNS instructions. The site needs no server adapter, environment secrets or functions. Pages reads `dist/_headers` and uses the top-level `dist/404.html` for missing routes. After deployment, check the home page and an unknown path.

## Receiver data

The bench reads six precomputed runs from `src/data/demo-runs.json`. Its sample plot shows the recording extent. The PSS plot keeps the strongest score in each of 128 intervals. The repetition and collision exports lack evaluator reports, so their injected bursts come from the receiver book.

Selecting Live WebAssembly downloads `public/wasm/truffe.wasm` once. The receiver generates a seeded burst or reads a local file of up to 16,384 complex samples. See the [site book](docs/book.md) for the file format, timing boundary and release update procedure.

The terminal replays eight exported 110 × 32 frames from `src/data/tui-frames.json`. On narrow screens the view selector can enlarge a single panel. The plots in `src/components/Measurements.astro` use the [held-out studies](https://github.com/nuggocto/truffe/blob/v1.0.0/docs/book.md#seeded-5-ms-study) and the [benchmark snapshot](https://github.com/nuggocto/truffe/blob/v1.0.0/docs/plots/benchmark_snapshot.zon). Update the exports, plot values and release copy together when changing versions.
