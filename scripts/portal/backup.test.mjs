// 記録の書き出しと読み込みのテスト
// 使い方: node --test scripts/portal/backup.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    applyImport, BACKUP_FORMAT, BACKUP_VERSION, createBackup, isBackupKey, MAX_FILE_BYTES, parseBackup, planImport
} from './backup.js';

const PREFIXES = ['gomoku', 'sudoku', 'pokemon-card-game', 'wordle', 'tm', 'netplay', 'portal'];

// localStorage の形。limit は、値の長さの合計の上限（超える書き込みは投げる）
const fakeStorage = (initial = {}, limit = Infinity) => {
    const data = new Map(Object.entries(initial));
    return {
        get length() { return data.size; },
        key: (index) => [...data.keys()][index] ?? null,
        getItem: (key) => (data.has(key) ? data.get(key) : null),
        setItem(key, value) {
            const used = [...data].reduce((sum, [k, v]) => sum + (k === key ? 0 : v.length), 0);
            if (used + value.length > limit) throw new Error('QuotaExceededError');
            data.set(key, value);
        },
        removeItem: (key) => { data.delete(key); },
        dump: () => Object.fromEntries([...data].sort(([a], [b]) => a.localeCompare(b)))
    };
};

const RECORDS = {
    'gomoku.save': '{"seed":1,"players":[],"commands":[]}',
    'gomoku.sound': '{"bgm":false}',
    'sudoku.stats': '{"easy":3}',
    'pokemon-card-game:decks': '[]',
    'wordle-daily': '{}',
    'tm.settings': '{}',
    'portal.favorites': '["gomoku"]',
    'netplay.cpuStreak': '{}',
    'asobiba.default-sound': 'off'
};
const SECRETS = {
    'netplay.name': 'たろう',
    'netplay.session.ABCD': '{"roomCode":"ABCD","token":"secret"}',
    'netplay.statsQueue': '[]',
    'gomoku.online': '{"roomCode":"ABCD","token":"secret"}',
    'sudoku.race': '{}',
    'wordle.name': 'たろう',
    'portal.favorites.account': '{"name":"たろう","games":[]}',
    'gomoku.other': '{"roomCode":"ABCD","token":"secret"}',
    'gomoku.save.broken': '{',
    'pokemon-card-game:shared-decks': '[]',
    'other-site.save': '{}',
    'token': 'x'
};
const fileOf = (data, extra = {}) => JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: '2026-01-02T03:04:05.000Z', data, ...extra });

test('書き出して、別の端末で読み込むと同じになる', () => {
    const backup = createBackup(fakeStorage({ ...RECORDS, ...SECRETS }), PREFIXES, new Date('2026-01-02T03:04:05Z'));
    assert.equal(backup.exportedAt, '2026-01-02T03:04:05.000Z');
    assert.equal(backup.version, BACKUP_VERSION);
    const parsed = parseBackup(JSON.stringify(backup), PREFIXES);
    assert.ok(parsed.ok);
    assert.equal(parsed.ignored, 0);
    const target = fakeStorage();
    const result = applyImport(target, parsed.entries);
    assert.equal(result.added, Object.keys(RECORDS).length);
    assert.deepEqual(target.dump(), fakeStorage(RECORDS).dump());
});

test('合い鍵・名前・参加情報・ほかのサイトの鍵は、書き出さないし読み込まない', () => {
    assert.deepEqual(Object.keys(createBackup(fakeStorage(SECRETS), PREFIXES).data), []);
    const parsed = parseBackup(fileOf({ ...SECRETS, 'gomoku.save': '{}' }), PREFIXES);
    assert.deepEqual(parsed.entries, [['gomoku.save', '{}']]);
    assert.equal(parsed.ignored, Object.keys(SECRETS).length);
    assert.equal(isBackupKey('netplay.cpuStreak', PREFIXES), true);
    assert.equal(isBackupKey('netplay.other', PREFIXES), false);
    assert.equal(isBackupKey('__proto__', PREFIXES), false);
});

test('壊れたファイル・違う版・形や大きさがおかしいファイルは読まない', () => {
    for (const text of ['', '{', 'null', '[]', '{"data":{}}', fileOf([]), fileOf(null), fileOf({ 'gomoku.save': 1 }),
        fileOf({}, { version: BACKUP_VERSION + 1 }), fileOf({}, { format: 'other' }), 'a'.repeat(MAX_FILE_BYTES + 1),
        fileOf(Object.fromEntries(Array.from({ length: 5001 }, (_, i) => [`gomoku.k${i}`, ''])))]) {
        const parsed = parseBackup(text, PREFIXES);
        assert.equal(parsed.ok, false, text.slice(0, 60));
        assert.ok(parsed.message);
    }
});

test('ぶつかる鍵は、端末を残す（既定）か、ファイルで置き換える。今の記録は消えない', () => {
    const entries = [['gomoku.save', 'new'], ['sudoku.stats', 'same'], ['tm.settings', 'added']];
    const initial = { 'gomoku.save': 'old', 'sudoku.stats': 'same', 'gomoku.sound': 'mine' };
    const plan = planImport(fakeStorage(initial), entries);
    assert.deepEqual([plan.added.length, plan.conflicts.length, plan.same], [1, 1, 1]);

    const keep = fakeStorage(initial);
    assert.deepEqual(applyImport(keep, entries), { ok: true, added: 1, replaced: 0, kept: 1, same: 1 });
    assert.deepEqual(keep.dump(), fakeStorage({ ...initial, 'tm.settings': 'added' }).dump());

    const replace = fakeStorage(initial);
    assert.deepEqual(applyImport(replace, entries, { replace: true }), { ok: true, added: 1, replaced: 1, kept: 0, same: 1 });
    assert.deepEqual(replace.dump(), fakeStorage({ ...initial, 'gomoku.save': 'new', 'tm.settings': 'added' }).dump());
});

test('途中で容量が足りなくなったら、始める前の状態に戻る', () => {
    const initial = { 'gomoku.save': 'old', 'gomoku.sound': 'mine' };
    const storage = fakeStorage(initial, 20);
    const result = applyImport(storage, [['gomoku.save', 'n'], ['tm.settings', 'abc'], ['sudoku.stats', 'x'.repeat(30)]], { replace: true });
    assert.deepEqual(result, { ok: false, restored: true });
    assert.deepEqual(storage.dump(), fakeStorage(initial).dump());
});
