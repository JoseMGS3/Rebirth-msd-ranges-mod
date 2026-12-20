import { stripVTControlCharacters } from 'node:util';

function packName(dir, file) {
    const parts = (value) => String(value ?? '').split(/[\\/]+/).filter(Boolean);
    const name = parts(dir).at(-2) ?? parts(file).at(-3) ?? '';
    return stripVTControlCharacters(name).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').trim() || 'Sin pack identificado';
}

// Group only row IDs. Do not sort the large NoteInfo blobs in SQLite.
export function planPacks(src, cols, condition) {
    const songCols = src.prepare('PRAGMA table_info(songs)').all().map(c => c.name.toUpperCase());
    const join = cols.includes('SONGID') && songCols.includes('DIR') && songCols.includes('ID');
    const filename = cols.includes('STEPFILENAME') ? 'steps.STEPFILENAME' : 'NULL';
    const query = src.prepare(`SELECT steps.rowid AS id, ${join ? 'songs.DIR' : 'NULL'} AS dir,
        ${filename} AS file FROM steps ${join ? 'LEFT JOIN songs ON songs.ID=steps.SONGID' : ''}
        WHERE ${condition} ORDER BY steps.rowid`);
    const groups = new Map();
    for (const { id, dir, file } of query.iterate()) {
        const name = packName(dir, file);
        if (!groups.has(name)) groups.set(name, { name, ids: [] });
        groups.get(name).ids.push(id);
    }
    return [...groups.values()];
}

export function clock(seconds) {
    if (!Number.isFinite(seconds)) return '--:--:--';
    const n = Math.max(0, Math.floor(seconds));
    return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
        .map(part => String(part).padStart(2, '0')).join(':');
}

export function progressLines(state, columns = 80) {
    const { pack, position, count, packTotal, done, total, inPack, elapsed, calculated, reused, failed } = state;
    const width = Math.max(4, Math.min(42, columns - 34));
    const bar = (label, value, limit) => {
        const filled = Math.floor(width * value / limit);
        const percent = (Math.floor(1000 * value / limit) / 10).toFixed(1).padStart(5);
        return `${label} [${'█'.repeat(filled)}${'░'.repeat(width - filled)}] ${percent}%  ${value}/${limit}`;
    };
    const eta = done ? Math.ceil(elapsed * (total - done) / done) : Infinity;
    return [
        `Pack ${position}/${count}  ${pack}`,
        bar('Pack ', inPack, packTotal),
        bar('Total', done, total),
        `Transcurrido ${clock(elapsed)}   Restante ~${clock(eta)}`,
        `Nuevos ${calculated}   Reutilizados ${reused}   Errores ${failed}`,
    ];
}

// Avoid wrapping and leaving old status lines behind in the Windows console.
function fit(line, width) {
    let used = 0, text = '';
    for (const char of line) {
        used += char.codePointAt(0) >= 0x2e80 ? 2 : 1;
        if (used > width - 1) return text + '…';
        text += char;
    }
    return text;
}

export function dashboard(out) {
    let height = 0;
    return state => {
        const width = out.columns || 80;
        const lines = progressLines(state, width);
        if (!out.isTTY) {
            out.write(lines.join('\n') + '\n');
            return;
        }
        if (height) {
            out.cursorTo(0);
            out.moveCursor(0, 1 - height);
            out.clearScreenDown();
        }
        out.write(lines.map(line => fit(line, width - 1)).join('\n'));
        height = lines.length;
    };
}
