import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { asRC, mixedRC } from '../mixed-rc.mjs';
import { scan } from '../scanner.mjs';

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
    assert.equal(await mixedRC(fixture(12)), 194);
    assert.equal(await mixedRC(fixture(16)), 385);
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
        assert.equal(readFileSync(target, 'utf8'), '# Mixed RC 1x v1\nXA\t194\nXB\t1061\n');
        db.exec("DELETE FROM steps WHERE CHARTKEY='XD'");
        assert.equal((await run()).reused, 2);
        db.prepare("UPDATE steps SET SERIALIZEDNOTEDATA=? WHERE CHARTKEY='XB'").run(fixture(16));
        assert.equal((await run()).calculated, 1);
        add('XA', 24);
        assert.equal((await run()).exported, 1);
        db.exec('DELETE FROM steps');
        await assert.rejects(run(), /No hay charts/);
        assert.equal(readFileSync(target, 'utf8'), '# Mixed RC 1x v1\nXB\t385\n');
    } finally { db.close(); }
});
