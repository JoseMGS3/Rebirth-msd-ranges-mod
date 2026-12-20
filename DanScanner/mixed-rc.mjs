import { originalChart } from './sources.mjs';
import { OsuFileParser } from './mma/parser/osuFileParser.js';
import config from './config.json' with { type: 'json' };

export const version = config.companellaEtternaVersion;
if (!['0.72.3', '0.74.0', '0.75.0'].includes(version)) throw Error('Versión de Companella incompatible en config.json');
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
    return evaluate(asRC(bytes).text);
}

export async function evaluate(text, trace = {}, etternaVersion = version) {
    const parser = new OsuFileParser(text);
    parser.process();
    const { noteStarts, columnCount, lnRatio } = parser.getParsedData();
    const durationS = (noteStarts.at(-1) - noteStarts[0]) / 1000;
    if (columnCount !== 4 || !(durationS > 0)) throw Error('Chart inválido');
    trace.lnRatio = lnRatio;
    const options = { speedRate: 1, withGraph: false };
    // Match MMA's long-map correction and the separate MinaCalc version
    // used by its Companella route.
    if (durationS > 300) {
        const ett = await analyzeEtternaFromText(text, { musicRate: 1, etternaVersion: '0.72.3' });
        options.marathonCorrection = { durationS, ettValues: ett.values };
    }
    const sunny = runSunnyEstimatorFromText(text, options, parser);
    let result = runMixedEstimatorFromText(text, { ...options, precomputedSunnyResult: sunny }, parser);
    if (result.mixedCompanellaPlan) {
        const ett = await analyzeEtternaFromText(text, { musicRate: 1, etternaVersion });
        const comp = await classifyCompanellaDifficulty({
            msdValues: ett.values,
            interludeStar: await calculateInterludeStar(parser, 1),
            sunnyStar: Number(sunny.star),
        });
        trace.azusa = result.mixedCompanellaPlan.rcNumeric;
        trace.companella = comp.numericDifficulty;
        result = applyCompanellaToMixedResult(result, comp);
    }
    // Store hundredths so that 1.99 and 2.00 cannot share a bucket.
    trace.algorithm = result.companellaCapsule || result.actualEstimatorAlgorithm;
    const dp = result.numericDifficulty;
    if (!Number.isFinite(dp)) throw Error('Mixed no devolvió DP numérico');
    return Math.round(dp * 100);
}

export async function rate({ notes, source }) {
    const trace = {};
    if (source) {
        try {
            const text = originalChart(source, notes, trace);
            const dp = await evaluate(text, trace);
            return { dp, origin: source.format, trace };
        } catch (err) {
            trace.fallback = String(err.message).slice(0, 160);
        }
    } else trace.fallback = 'Original no disponible';
    const backup = { fallback: trace.fallback };
    if (trace.holdIssues) backup.holdIssues = trace.holdIssues;
    const dp = await evaluate(asRC(notes).text, backup);
    return { dp, origin: 'cache', trace: backup };
}

if (parentPort) {
    parentPort.on('message', async job => {
        try { parentPort.postMessage(await rate(job)); }
        catch (error) { parentPort.postMessage({ error: String(error.message).slice(0, 300) }); }
    });
}
