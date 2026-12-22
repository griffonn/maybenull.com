# DiffusionGemma in the browser with LiteRT.js

An experiment, not part of the site. It runs Google's
[DiffusionGemma 26B A4B](https://huggingface.co/google/diffusiongemma-26B-A4B-it) in
Chromium through LiteRT.js: the prompt pass, the denoising steps, self-conditioning and the sampler.

## What works (22 December 2026, LiteRT.js 2.6.0)

| Route | Result |
| --- | --- |
| LiteRT-LM's npm package (0.21.0) | No. It knows the model type, but its executor is left out of the build ("Diffusion Gemma (Saturn) executor is not enabled in this build"). |
| LiteRT.js on the CPU (Wasm) | Yes, with the real weights. About 1 minute per denoising step on 4 cores, streaming 16 GB of layers from disk every step. |
| LiteRT.js on WebGPU | Not yet. Everything runs except the quantized `moe` op: int8 returns zeros and int4 fails to build its shader. The same op in float32 is right, but that needs about 3 GB per layer. |

WebGPU was only tried on SwiftShader, a software GPU. Real GPUs may behave
differently; `gpu-check/` is there to find out:

```sh
npm install
node scripts/diffusiongemma/serve.cjs   # then open http://localhost:8123/gpu-check/
```

If the two quantized `webgpu` rows say `ok`, the GPU route is open on that machine.
It would still need about 16 GB of GPU memory for the weights.

## The run

Prompt: "Why is the sky blue? Answer in two sentences." It stopped by its own rule after
8 steps (7.6 minutes, one seed):

> The sky is blue because of Rayleigh scattering, where sunlight hits the Earth's atmosphere
> and scatters in all directions. Blue light travels in shorter, smaller waves, causing it to be
> scattered more than other colors.

On the first step, the most likely token matched the float32 reference at 93% of the 256
positions (80% of the first 30). Activations drift from the reference with depth, by up to 65% in
the later layers on that random canvas. That is not explained yet: int4 weights and the CPU
kernels' int8 activations both add error. No quality benchmark was run.

## How it works

- One LiteRT graph per layer (530 MB: experts in int4 blocks of 32, other
  weights int8). The encoder and the denoiser share weights, so the same graph does
  both: the mask, positions, cached keys/values and layer scale are inputs.
- `templates.py` exports the two layer shapes (sliding and full attention) with placeholder
  weights, `surgery.py` rewrites them for quantized weights stored after the graph.
- `convert_all.py` reads the original weights from Hugging Face one layer at a time, and
  runs the same layer in float32 to record reference activations.
- `web/gen.js` streams the layers through three workers and does the sampling. `web/w.js` is the worker.

Limits: text only, one 256-token canvas, prompts up to 256 tokens.

## Running it

Needs Python 3.13, about 20 GB of disk and 16 GB of memory. Work in an empty directory outside the repo:

```sh
pip install torch litert-torch==0.12.0 transformers ai-edge-litert
R=/path/to/maybenull.com/scripts/diffusiongemma
python $R/templates.py sliding && python $R/templates.py full
mkdir -p real && python $R/prep.py     # prompt, embeddings
python $R/convert_all.py               # 30 layers; stops and resumes safely
python $R/head.py && python $R/finalize.py
(cd $R/web && npx esbuild w.js gen.js --bundle --format=esm --outdir=. --out-extension:.js=.bundle.js)
node $R/serve.cjs &
node $R/run_gen.cjs '{"steps":48,"workers":3,"threads":4,"check":true}' | tee gen.log
python $R/show.py gen.log              # needs Playwright for run_gen.cjs
```
