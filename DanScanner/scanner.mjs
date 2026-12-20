import { planPacks, dashboard, clock } from './progress.mjs';
import { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { availableParallelism, homedir } from 'node:os';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';

import { sourceReader } from './sources.mjs';
import { version } from './mixed-rc.mjs';

const revision = 'mma-cd8b181-original-1x-v2-' + version;
const dataDir = join(import.meta.dirname, 'data');
const condition = "lower(replace(STEPSTYPE,'_','-')) IN ('dance-single','stepstype-dance-single')";
const keyPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const runtime = () => new Worker(new URL('./mixed-rc.mjs', import.meta.url));

async function locateCache() {
    if (process.argv[2]) return resolve(process.argv[2]);
    const candidates = [resolve(import.meta.dirname, '../../..'), process.env.ETTERNA_ROOT,
        process.env.APPDATA && join(process.env.APPDATA, 'Etterna'), join(homedir(), '.etterna')];
    for (const root of candidates.filter(Boolean)) {
        const file = join(root, 'Cache', 'cache.db');
        if (existsSync(file)) return file;
    }
    if (!process.stdin.isTTY) throw Error('Indica la ruta de Cache/cache.db.');
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
        console.log('Abre Etterna una vez para indexar las canciones y ciérralo antes de escanear.');
        return resolve((await rl.question('Arrastra el archivo Cache/cache.db aquí y pulsa Enter: ')).trim().replace(/^"|"$/g, ''));
    } finally { rl.close(); }
}

export async function scan(cachePath, dest, threads = Math.min(4, Math.max(1, availableParallelism() - 1)), outputStream = process.stdout) {
    if (!existsSync(cachePath)) throw Error('No se encontró ' + cachePath);
    const src = new DatabaseSync(cachePath, { readOnly: true });
    const workers = [];
    let db, timer, stop = false;
    const cancel = () => { stop = true; };
    try {
        src.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; BEGIN');
        const cols = src.prepare('PRAGMA table_info(steps)').all().map(c => c.name.toUpperCase());
        if (!['CHARTKEY', 'STEPSTYPE', 'SERIALIZEDNOTEDATA'].every(c => cols.includes(c))) {
            throw Error('Caché incompatible. Faltan columnas en steps. Actualiza la caché desde Etterna.');
        }
        const t0 = performance.now();
        const packs = planPacks(src, cols, condition);
        const total = packs.reduce((sum, pack) => sum + pack.ids.length, 0);
        if (!total) throw Error('No hay charts dance-single en esta caché. Se conserva el índice anterior.');
        mkdirSync(dest, { recursive: true });
        const output = join(dest, 'mixed-rc.sqlite');
        if (resolve(cachePath) === resolve(output)) throw Error('Origen y destino coinciden.');
        db = new DatabaseSync(output);
        db.exec(`PRAGMA busy_timeout=3000;
            CREATE TABLE IF NOT EXISTS ratings(
              chartkey TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, revision TEXT NOT NULL,
              dp100 INTEGER, error TEXT, updated INTEGER NOT NULL);
            CREATE TEMP TABLE library(chartkey TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, conflict INTEGER DEFAULT 0);`);
        const fields = db.prepare('PRAGMA table_info(ratings)').all().map(c => c.name);
        if (!fields.includes('origin')) db.exec('ALTER TABLE ratings ADD COLUMN origin TEXT');
        if (!fields.includes('trace')) db.exec('ALTER TABLE ratings ADD COLUMN trace TEXT');
        const previous = db.prepare('SELECT dp100 FROM ratings WHERE chartkey=? AND fingerprint=? AND revision=? AND dp100 IS NOT NULL');
        const save = db.prepare('INSERT OR REPLACE INTO ratings(chartkey,fingerprint,revision,dp100,error,updated,origin,trace) VALUES(?, ?, ?, ?, ?, unixepoch(), ?, ?)');
        const mark = db.prepare('INSERT INTO library(chartkey,fingerprint) VALUES(?,?)');
        const collision = db.prepare('UPDATE library SET conflict=1 WHERE chartkey=?');
        const seen = new Map();
        const render = dashboard(outputStream);
        let packIndex = 0, packStart = 0, rowIndex = 0;
        let lastPrint = 0, done = 0, calculated = 0, reused = 0, duplicates = 0, failed = 0, badKeys = 0;
        const messages = [];
        function progress(force = false) {
            const now = performance.now();
            if (!force && now - lastPrint < (outputStream.isTTY ? 350 : 5000)) return;
            lastPrint = now;
            const pack = packs[packIndex];
            render({ pack: pack.name, position: packIndex + 1, count: packs.length,
                inPack: done - packStart, packTotal: pack.ids.length, done, total,
                elapsed: (now - t0) / 1000, calculated, reused, failed });
        }
        process.on('SIGINT', cancel);
        console.log(`Charts 4K: ${total}. Ctrl+C detiene el escaneo y conserva el progreso.`);
        progress(true);
        timer = setInterval(progress, 500);
        // A bounded batch keeps large collections out of memory. Each commit
        // is a checkpoint. The public index is replaced only after a full pass.
        const songCols = src.prepare('PRAGMA table_info(songs)').all().map(c => c.name.toUpperCase());
        const linked = cols.includes('SONGID') && songCols.includes('DIR') && songCols.includes('ID');
        const read = src.prepare(`SELECT s.CHARTKEY AS ck, s.SERIALIZEDNOTEDATA AS notes,
            ${linked ? 'g.DIR' : 'NULL'} AS dir,
            ${cols.includes('STEPFILENAME') ? 's.STEPFILENAME' : 'NULL'} AS file,
            ${cols.includes('DIFFICULTY') ? 's.DIFFICULTY' : 'NULL'} AS level
            FROM steps s ${linked ? 'LEFT JOIN songs g ON g.ID=s.SONGID' : ''} WHERE s.rowid=?`);
        const readSource = sourceReader(cachePath);
        for (;;) {
            db.exec('BEGIN IMMEDIATE');
            const jobs = [];
            const ids = packs[packIndex].ids;
            const end = Math.min(rowIndex + 48, ids.length);
            while (rowIndex < end) {
                const row = read.get(ids[rowIndex++]);
                const { ck, notes } = row;
                if (!ck || !keyPattern.test(ck)) { failed++; badKeys++; done++; continue; }
                const source = readSource(row);
                const hash = createHash('sha256').update(notes ?? '');
                if (source) hash.update(JSON.stringify([source.format, source.difficulty, source.text]));
                const fp = hash.digest('hex');
                if (seen.has(ck)) {
                    if (seen.get(ck) !== fp) { collision.run(ck); failed++; }
                    else duplicates++;
                    done++;
                    continue;
                }
                seen.set(ck, fp);
                mark.run(ck, fp);
                if (previous.get(ck, fp, revision)) { reused++; done++; continue; }
                jobs.push({ ck, fp, notes, source });
            }
            let cursor = 0;
            while (workers.length < Math.min(jobs.length, threads)) workers.push(runtime());
            async function consume(worker) {
                while (!stop && cursor < jobs.length) {
                    const { ck, fp, notes, source } = jobs[cursor++];
                    const response = once(worker, 'message');
                    worker.postMessage({ notes, source });
                    const [{ dp, error, origin, trace }] = await response;
                    if (error) {
                        if (messages.length < 3) messages.push(ck + ' · ' + error);
                        failed++;
                    } else calculated++;
                    save.run(ck, fp, revision, dp ?? null, error ?? null, origin ?? null, JSON.stringify(trace ?? {}));
                    done++;
                    progress();
                }
            }
            await Promise.all(workers.map(consume));
            db.exec('COMMIT');
            // Drain all workers before switching packs. Every counter includes
            // cached hits, duplicates and invalid charts exactly once.
            const finished = done - packStart === ids.length;
            progress(finished || stop);
            if (stop || (finished && packIndex + 1 === packs.length)) break;
            if (finished) {
                packIndex++;
                packStart = done;
                rowIndex = 0;
                progress(true);
            }
            await new Promise(resolve => setImmediate(resolve));
        }
        clearInterval(timer);
        console.log('\nDuplicados idénticos: ' + duplicates + '. Claves inválidas: ' + badKeys + '.');
        for (const msg of messages) console.log(msg);
        if (stop) {
            console.log('Pausa completada. Abre el escáner otra vez para continuar. Se mantiene el índice anterior.');
            return { stopped: true };
        }
        const records = db.prepare(`SELECT chartkey, dp100, origin, trace FROM ratings JOIN library USING(chartkey, fingerprint)
          WHERE revision=? AND conflict=0 AND dp100 IS NOT NULL ORDER BY chartkey`).all(revision);
        if (!records.length) throw Error('Sin resultados válidos. Se conserva el índice anterior.');
        const backups = records.filter(r => r.origin === 'cache').length;
        console.log(`Originales: ${records.length - backups}. Respaldo de Etterna: ${backups}.`);
        const warnings = records.filter(r => r.trace?.includes('"holdIssues"')).length;
        if (warnings) console.log(`Charts con avisos de notas largas: ${warnings}. Detalles en ratings.trace de mixed-rc.sqlite.`);
        const target = join(dest, 'mixed-rc.tsv');
        const lines = ['# Mixed RC 1x v1', ...records.map(r => r.chartkey + '\t' + r.dp100), ''];
        writeFileSync(target + '.tmp', lines.join('\n'));
        renameSync(target + '.tmp', target);
        console.log(`${records.length} charts únicos en ${clock((performance.now() - t0) / 1000)}.\nÍndice: ${target}`);
        if (failed) console.log('Los charts sin DP válido quedan en Unrated. Los errores de cálculo se guardan en mixed-rc.sqlite.');
        return { calculated, reused, failed, duplicates, exported: records.length };
    } finally {
        clearInterval(timer);
        process.off('SIGINT', cancel);
        await Promise.all(workers.map(w => w.terminate()));
        db?.close();
        src.close();
    }
}

if (import.meta.main ?? (process.argv[1] && resolve(process.argv[1]) === import.meta.filename)) {
    console.log('Rebirth  /  Dan Scanner     MMA Mixed · 4K · 1.0x · Companella ' + version);
    try {
        const file = await locateCache();
        console.log('Caché de Etterna (solo lectura): ' + file);
        const result = await scan(file, dataDir);
        if (!result.stopped) console.log('Abre Etterna y elige Sort by Dan Ranges.');
    } catch (error) {
        console.error('\nError: ' + error.message);
        process.exitCode = 1;
    }
}
