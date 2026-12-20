// The cache contains Etterna NoteInfo rows, not the original SM/SSC text.
// Reading these avoids matching by name/difficulty and preserves chart timing.
import { runMixedEstimatorFromText, applyCompanellaToMixedResult } from './mma/estimator/mixedEstimator.js';
import { runSunnyEstimatorFromText } from './mma/estimator/sunnyEstimator.js';
import { classifyCompanellaDifficulty } from './mma/estimator/companellaEstimator.js';
import { calculateInterludeStar } from './mma/interlude/index.js';
import { analyzeEtternaFromText } from './mma/ett/index.js';
import { parentPort } from 'node:worker_threads';

const header = `osu file format v14

[General]
Mode: 3

[Metadata]
Title:Etterna
Artist:Local
Creator:Etterna
Version:RC

[Difficulty]
HPDrainRate:8
CircleSize:4
OverallDifficulty:9
ApproachRate:5
SliderMultiplier:1.4
SliderTickRate:1

[TimingPoints]
0,500,4,2,0,100,1,0

[HitObjects]
`;

export function asRC(bytes) {
    if (!bytes?.length || bytes.length % 8) throw Error('NoteInfo ausente o incompatible');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const hits = [];
    let first, last = -1, used = 0;
    for (let offset = 0; offset < bytes.length; offset += 8) {
        const mask = view.getUint32(offset, true);
        const ms = Math.round(view.getFloat32(offset + 4, true) * 1000);
        if (!mask || mask > 15 || !Number.isFinite(ms) || ms < last || ms > 86400000)
            throw Error('Fila de notas 4K incompatible');
        first ??= ms;
        if (ms !== last) used = 0;
        last = ms;
        for (let col = 0; col < 4; col++) {
            const bit = 1 << col;
            if (mask & bit & ~used) hits.push(`${64 + 128 * col},192,${ms},1,0,0:0:0:0:`);
        }
        used |= mask;
    }
    if (last <= first) throw Error('Duración insuficiente');
    return { text: header + hits.join('\n') + '\n', durationS: (last - first) / 1000 };
}

export async function mixedRC(bytes) {
    const { text, durationS } = asRC(bytes);
    const options = { speedRate: 1, withGraph: false };
    // Match MMA's long-map correction and the separate MinaCalc version
    // used by its Companella route. Hold heads are already single taps.
    if (durationS > 300) {
        const ett = await analyzeEtternaFromText(text, { musicRate: 1, etternaVersion: '0.72.3' });
        options.marathonCorrection = { durationS, ettValues: ett.values };
    }
    const sunny = runSunnyEstimatorFromText(text, options);
    let result = runMixedEstimatorFromText(text, { ...options, precomputedSunnyResult: sunny });
    if (result.mixedCompanellaPlan) {
        const ett = await analyzeEtternaFromText(text, { musicRate: 1, etternaVersion: '0.74.0' });
        const comp = await classifyCompanellaDifficulty({
            msdValues: ett.values,
            interludeStar: await calculateInterludeStar(text, 1),
            sunnyStar: Number(sunny.star),
        });
        result = applyCompanellaToMixedResult(result, comp);
    }
    // Store hundredths so that 1.99 and 2.00 cannot share a bucket.
    const dp = result.numericDifficulty;
    if (!Number.isFinite(dp)) throw Error('Mixed no devolvió DP numérico');
    return Math.round(dp * 100);
}

if (parentPort) {
    parentPort.on('message', async bytes => {
        try { parentPort.postMessage({ dp: await mixedRC(bytes) }); }
        catch (error) { parentPort.postMessage({ error: String(error.message).slice(0, 300) }); }
    });
}
