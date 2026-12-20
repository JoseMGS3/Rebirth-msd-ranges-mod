import { readFileSync, statSync, readdirSync } from 'node:fs';
import { basename, dirname, resolve, extname, isAbsolute } from 'node:path';
import { convertSmSscToOsuText } from './mma/parser/smSscToOsuConverter.js';

const supported = /\.(sm|ssc|osu)$/i;
const clean = s => String(s ?? '').replaceAll('\\', '/');
const levels = ['Beginner', 'Easy', 'Medium', 'Hard', 'Challenge', 'Edit'];

// Strip comments only inside note blocks, before hashing and counting rows.
// Digits in comments otherwise become hold starts/ends and alter timing.
export function cleanNoteBlocks(text) {
    if (!text.includes('//') || /^\[HitObjects\]/mi.test(text)) return text;
    let inside = false;
    return text.replace(/[^\r\n]+/g, line => {
        if (/^\s*#NOTES2?\s*:/i.test(line)) inside = true;
        if (!inside) return line;
        const row = line.split('//', 1)[0];
        if (row.includes(';')) inside = false;
        return row;
    });
}

// Etterna's virtual /Songs/ paths are relative to the installation.
export function sourceReader(cachePath) {
    const roots = [...new Set([process.env.ETTERNA_ROOT, resolve(dirname(cachePath), '..'),
        resolve(import.meta.dirname, '../../..')].filter(Boolean))];
    function paths(value) {
        if (!value || value.split('/').includes('..') || value.startsWith('//')) return [];
        const candidates = roots.map(root => resolve(root, value.replace(/^\/+/, '')));
        if (isAbsolute(value)) candidates.push(value);
        return [...new Set(candidates)];
    }
    return row => {
        const file = clean(row.file), dir = clean(row.dir).replace(/\/+$/, '');
        const candidates = new Set();
        if (supported.test(file)) {
            if (file.includes('/')) for (const p of paths(file)) candidates.add(p);
            if (dir) for (const p of paths(dir + '/' + basename(file))) candidates.add(p);
        } else if (!file && dir) {
            for (const p of paths(dir)) {
                try {
                    const names = readdirSync(p).filter(name => supported.test(name));
                    if (names.length === 1) candidates.add(resolve(p, names[0]));
                } catch { /* unavailable song directory */ }
            }
        }
        for (const p of candidates) {
            try {
                const stat = statSync(p);
                if (!stat.isFile() || stat.size > 16 * 1024 * 1024) continue;
                const text = readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
                const format = extname(p).slice(1).toLowerCase();
                const difficulty = levels[row.level] ?? String(row.level ?? '');
                return { text: format === 'osu' ? text : cleanNoteBlocks(text), format, difficulty };
            } catch { /* try another mount */ }
        }
        return null;
    };
}

// Validate the actual 4K pattern, including chord placement. Ignore timing
// differences between Etterna and MMA. Never trust a first-block fallback.
function masks(text) {
    const rows = new Map();
    for (const line of text.split(/^\[HitObjects\]\s*$/mi)[1].trim().split(/\r?\n/)) {
        if (!line.trim() || line.startsWith('//')) continue;
        const [x,,ms,type] = line.split(',').map(Number);
        if (!(type & 129) || !Number.isFinite(ms) || !(x >= 0 && x <= 512)) throw Error('Nota incompatible');
        rows.set(ms, (rows.get(ms) || 0) | (1 << Math.min(3, Math.floor(x / 128))));
    }
    return [...rows.values()];
}

export function originalChart(source, notes, trace = {}) {
    const { text, format, difficulty } = source;
    const osu = format === 'osu' || /^\[HitObjects\]/mi.test(text);
    const result = osu ? { osuText: text } : convertSmSscToOsuText({ text, format, difficulty });
    const issues = result.meta?.holdIssues;
    if (issues && Object.values(issues).some(Boolean)) trace.holdIssues = issues;
    if (osu ? !/^Mode\s*:\s*3\s*$/mi.test(text) || !/^CircleSize\s*:\s*4(?:\.0+)?\s*$/mi.test(text)
        : result.meta.keys !== 4) throw Error('El original no es 4K');
    const rows = masks(result.osuText);
    if (!notes?.length || notes.length !== rows.length * 8) throw Error('Cantidad de filas distinta');
    const view = new DataView(notes.buffer, notes.byteOffset, notes.byteLength);
    if (rows.some((m, i) => m !== view.getUint32(i * 8, true))) throw Error('El patrón no coincide');
    return result.osuText;
}
