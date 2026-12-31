import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { asRC, mixedRC, evaluate, version } from '../mixed-rc.mjs';
import { scan } from '../scanner.mjs';

// Fixtures for each of the supported Companella versions.
const expected = {
    '0.72.3': [194, 384],
    '0.74.0': [194, 385],
    '0.75.0': [213, 404],
}[version];

function fixture(r, measures = 64) {
    const bytes = Buffer.alloc(r * measures * 8);
    const stream = [1, 2, 4, 8, 2, 1, 8, 4, 3, 4, 2, 8, 1, 4, 2, 8];
    for (let i = 0; i < measures * r; i++) {
        bytes.writeUInt32LE(stream[i % 16], i * 8);
        bytes.writeFloatLE(1.2 * i / r, i * 8 + 4);
    }
    return bytes;
}

test('NoteInfo masks preserve jump columns and emit only taps', () => {
    const { text } = asRC(fixture(16));
    assert.match(text, /64,192,600,1,0,0:0:0:0:\n192,192,600,1,0/);
    assert.equal(text.split('[HitObjects]\n')[1].trim().split('\n').length, 1088);
    assert.throws(() => asRC(Buffer.alloc(7)));
    const invalid = fixture(12);
    invalid.writeUInt32LE(16);
    assert.throws(() => asRC(invalid));
});

test('Mixed RC uses the low-band ONNX route and high-band routing at 1x', async () => {
    assert.equal(await mixedRC(fixture(12)), expected[0]);
    assert.equal(await mixedRC(fixture(16)), expected[1]);
    assert.equal(await mixedRC(fixture(24)), 1061);
    assert.equal(await mixedRC(fixture(32)), 1470);
    assert.ok(Number.isInteger(await mixedRC(fixture(12, 252))));
});

test('read-only cache, duplicates, conflicts, incremental updates and atomic export', async t => {
    const folder = mkdtempSync(join(tmpdir(), 'dan test ñ '));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    const file = join(folder, 'cache.db');
    const target = join(folder, 'mixed-rc.tsv');
    const db = new DatabaseSync(file);
    db.exec('CREATE TABLE steps(CHARTKEY TEXT, STEPSTYPE TEXT, SERIALIZEDNOTEDATA BLOB)');
    const insert = db.prepare('INSERT INTO steps VALUES(?,?,?)');
    const add = (key, count) => insert.run(key, 'dance-single', fixture(count));
    add('XA', 12); add('XB', 24); add('XA', 12);
    insert.run('XC', 'dance-double', fixture(12));
    insert.run('XD', 'dance-single', null);
    const snapshot = readFileSync(file);
    const run = () => scan(file, folder, 2);
    try {
        assert.deepEqual(await run(), { calculated: 2, reused: 0, duplicates: 1, failed: 1, exported: 2 });
        assert.deepEqual(readFileSync(file), snapshot);
        assert.equal(readFileSync(target, 'utf8'), `# Mixed RC 1x v1\nXA\t${expected[0]}\nXB\t1061\n`);
        db.exec("DELETE FROM steps WHERE CHARTKEY='XD'");
        assert.equal((await run()).reused, 2);
        db.prepare("UPDATE steps SET SERIALIZEDNOTEDATA=? WHERE CHARTKEY='XB'").run(fixture(16));
        assert.equal((await run()).calculated, 1);
        add('XA', 24);
        assert.equal((await run()).exported, 1);
        db.exec('DELETE FROM steps');
        await assert.rejects(run(), /No hay charts/);
        assert.equal(readFileSync(target, 'utf8'), `# Mixed RC 1x v1\nXB\t${expected[1]}\n`);
    } finally { db.close(); }
});

test('pack transitions reset only the pack bar, even with interleaved rows and duplicates', async t => {
    const folder = mkdtempSync(join(tmpdir(), 'packs-'));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    const file = join(folder, 'cache.db');
    const db = new DatabaseSync(file);
    db.exec('CREATE TABLE songs(ID INTEGER PRIMARY KEY, DIR TEXT); CREATE TABLE steps(CHARTKEY TEXT, STEPSTYPE TEXT, SERIALIZEDNOTEDATA BLOB, SONGID INTEGER, STEPFILENAME TEXT)');
    db.prepare('INSERT INTO songs VALUES(1,?)').run('/Songs/Pack Ñ/Song A/');
    db.prepare('INSERT INTO songs VALUES(2,?)').run('D:\\Songs\\Pack B\\Song B\\');
    const insert = db.prepare('INSERT INTO steps VALUES(?,?,?,?,?)');
    insert.run('XA', 'dance-single', fixture(12), 1, null);
    insert.run('XB', 'dance-single', fixture(24), 2, null);
    insert.run('XA', 'dance-single', fixture(12), 1, null);
    insert.run('XC', 'dance-double', fixture(12), 1, null);
    insert.run('', 'dance-single', null, 3, '/AdditionalSongs/Pack C/Song C/chart.sm');
    db.close();
    const frames = [];
    const run = () => scan(file, folder, 2, { write: text => frames.push(text) });
    assert.equal((await run()).exported, 2);
    assert.match(frames[0], /Pack 1\/3  Pack Ñ\nPack .*0\/2\nTotal .*0\/4/);
    assert.ok(frames.some(f => /Pack 2\/3  Pack B\nPack .*0\/1\nTotal .*50\.0%  2\/4/.test(f)));
    assert.match(frames.at(-1), /Pack 3\/3  Pack C\nPack .*100\.0%  1\/1\nTotal .*100\.0%  4\/4\nTranscurrido \d+:\d\d:\d\d/);
    assert.equal((await run()).reused, 2);
    assert.match(frames.at(-1), /Reutilizados 2   Errores 1/);
});

import { cleanNoteBlocks, originalChart } from '../sources.mjs';

function originalFixture(format, long = true) {
    const rows = Array.from({length:64}, () => {
        const m = ['1000','0100','0010','0001','0100','1000','0001','0010','1100','0010','0100','0001','1000','0010','0100','0001'];
        if (long) { m[0] = '2000'; m[2] = '3010'; }
        return m.join('\n');
    }).join('\n,\n');
    const block = format === 'sm' ? '#NOTES:\ndance-single:\nTest:\nHard:\n10:\n0,0,0,0,0:'
        : '#NOTEDATA:;\n#STEPSTYPE:dance-single;\n#DIFFICULTY:Hard;\n#METER:10;\n#NOTES:';
    return '#TITLE:Test;\n#ARTIST:Test;\n#OFFSET:0;\n#BPMS:0=200;\n' + block + '\n' + rows + '\n;\n';
}

test('MMA converter preserves hold ends in SM and SSC and rejects a different chart', async () => {
    for (const format of ['sm','ssc']) {
        const source = { format, text:originalFixture(format), difficulty:'Hard' };
        const text = originalChart(source,fixture(16));
        // MMA clips this hold one ms before the next tap in the same lane.
        assert.equal(text.split("[HitObjects]\n")[1].split(":")[0], "64,192,0,128,0,374");
        assert.equal(text.match(/,128,0,/g).length,64);
        assert.throws(() => originalChart(source,fixture(12)),/filas/);
        const wrong = fixture(16);
        wrong.writeUInt32LE(8,0);
        assert.throws(() => originalChart(source,wrong),/patrón/);
    }
    assert.equal(await evaluate(asRC(fixture(12)).text, {}, '0.74.0'),194);
});

test('v1 migration, original file invalidation, fallback, recovery and provenance', async t => {
    const base = mkdtempSync(join(tmpdir(),'original-'));
    t.after(() => rmSync(base,{recursive:true,force:true}));
    const folder = join(base,'Songs','Prueba','Ñ');
    mkdirSync(folder,{recursive:true});
    mkdirSync(join(base,'Cache'));
    const file = join(base,'Cache','cache.db'), chart = join(folder,'Song.sm');
    const src = new DatabaseSync(file);
    src.exec("CREATE TABLE songs(id INTEGER PRIMARY KEY,dir TEXT); INSERT INTO songs VALUES(1,'/Songs/Prueba/Ñ/'); CREATE TABLE steps(songid INTEGER,stepfilename TEXT,difficulty INTEGER,chartkey TEXT,stepstype TEXT,serializednotedata BLOB)");
    src.prepare("INSERT INTO steps VALUES(1,'Song.sm',3,'XTest','dance-single',?)").run(fixture(16));
    src.close();
    const db = new DatabaseSync(join(base,'mixed-rc.sqlite'));
    t.after(()=>db.close());
    db.exec("CREATE TABLE ratings(chartkey TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,revision TEXT NOT NULL,dp100 INTEGER,error TEXT,updated INTEGER NOT NULL); INSERT INTO ratings VALUES('XTest','old','mma-cd8b181-rc-1x-v1',999,NULL,1)");
    const row = () => db.prepare('SELECT * FROM ratings').get();
    const run = () => scan(file,base,1,{write(){}});
    writeFileSync(chart, originalFixture('sm'));
    assert.equal((await run()).calculated,1);
    assert.equal(row().origin,'sm');
    assert.ok(JSON.parse(row().trace).lnRatio > 0);
    assert.ok(row().revision.endsWith(version));
    assert.equal((await run()).reused,1);
    writeFileSync(chart, originalFixture('sm',false));
    assert.equal((await run()).calculated,1);
    assert.equal(JSON.parse(row().trace).lnRatio,0);
    rmSync(chart);
    assert.equal((await run()).calculated,1);
    assert.equal(row().origin,'cache');
    assert.equal(row().dp100,expected[1]);
    writeFileSync(chart, originalFixture('sm'));
    assert.equal((await run()).calculated,1);
    assert.equal(row().origin,'sm');
});

test('SM and SSC ignore digits in comments and count real hold warnings per chart', t => {
    const warn = t.mock.method(console, 'warn', () => {});
    for (const format of ['sm','ssc']) {
        const text = originalFixture(format);
        const source = { text, format, difficulty: 'Hard' };
        const notes = fixture(16);
        const expected = originalChart(source, notes);
        const commented = text.replaceAll('2000\n0100','// measure 3; 24\n2000\n0100 // 334');
        const trace = {};
        assert.equal(originalChart({ ...source, text: cleanNoteBlocks(commented) }, notes, trace), expected);
        assert.equal(trace.holdIssues, undefined);
        const malformed = text.replaceAll('2000\n0100', '2000\n0103');
        assert.equal(originalChart({ ...source, text: malformed }, notes, trace), expected);
        assert.deepEqual(trace.holdIssues, { orphanEnds: 64, overlappingStarts: 0, unclosed: 0 });
        assert.equal(cleanNoteBlocks('#TITLE:https://example.org/3;\n' + text), '#TITLE:https://example.org/3;\n' + text);
    }
    assert.equal(warn.mock.callCount(), 0);
});
