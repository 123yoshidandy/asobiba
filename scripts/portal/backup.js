// 遊んだ記録の書き出しと読み込み（画面を持たない部分。画面は backup-view.js）。ブラウザと node のテストの両方で読む
// 全ゲームと入口のページは、同じオリジンの localStorage に保存する。その中の、このサイトの鍵だけを1つの JSON にする
// 他人に渡ると成りすませる値は入れない（下の isBackupKey）：
//   netplay.name（ログインの名前）・netplay.session.*（席の合い鍵）・netplay.statsQueue（未送信の結果）
//   <頭>.online・<頭>.race（オンラインの参加情報）・<頭>.name（オンラインの名前）・portal.favorites.account（名前とお気に入りの写し）
//   ほかに、壊れてよけた控え（.broken）、配り直後を見た印（.seen-opening）、サーバーの写し（共有デッキ）も入れない

export const BACKUP_FORMAT = 'asobiba-backup';
export const BACKUP_VERSION = 1;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ENTRIES = 5000;
const MAX_KEY_LENGTH = 200;
const MAX_VALUE_LENGTH = 5 * 1024 * 1024;

// 「頭.残り」の形ではない鍵と、ゲームではない頭（portal・asobiba・netplay）の鍵は、ここに挙げたものだけ
const EXACT_KEYS = new Set([
    'netplay.cpuStreak',
    'portal.recent', 'portal.favorites', 'portal.news-seen',
    'asobiba.settings', 'asobiba.default-sound', 'asobiba.volume-bgm', 'asobiba.volume-effects', 'asobiba.last-filters',
    'wordle-mode', 'wordle-variant', 'wordle-game', 'wordle-daily',
    'panel-de-pon-settings'
]);
const SHARED_PREFIXES = new Set(['netplay', 'portal', 'asobiba']);
const EXCLUDED_REST = /(^|[.:])(online|race|name|broken|seen-opening|shared-decks)$/;

// このサイトの、持ち出してよい鍵か。prefixes はゲームの保存の名前の頭（build-site.mjs がゲームの一覧から作る）
export function isBackupKey(key, prefixes) {
    if (typeof key !== 'string' || key.length > MAX_KEY_LENGTH) return false;
    if (EXACT_KEYS.has(key)) return true;
    const match = /^([A-Za-z][\w-]*)[.:](.+)$/s.exec(key);
    if (!match) return false;
    const [, prefix, rest] = match;
    return !SHARED_PREFIXES.has(prefix) && new Set(prefixes).has(prefix) && !EXCLUDED_REST.test(rest);
}

// 鍵の名前にかかわらず、部屋の参加情報（部屋番号と合い鍵）の形の値は持ち出さない・読み込まない
export function isSessionValue(value) {
    try {
        const parsed = JSON.parse(value);
        return typeof parsed?.token === 'string' && 'roomCode' in parsed;
    } catch {
        return false;
    }
}

// storage（localStorage の形）から、持ち出す中身を集めてファイルの形にする
export function createBackup(storage, prefixes, now = new Date()) {
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index)).sort();
    const data = {};
    for (const key of keys) {
        if (!isBackupKey(key, prefixes)) continue;
        const value = storage.getItem(key);
        if (typeof value === 'string' && !isSessionValue(value)) data[key] = value;
    }
    return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now.toISOString(), data };
}

export const backupFileName = (now = new Date()) => `asobiba-backup-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}.json`;

const fail = (message) => ({ ok: false, message });
const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// ファイルの中身（文字列）を確かめる。{ ok: true, entries: [[鍵, 値]], ignored, exportedAt } か { ok: false, message }
export function parseBackup(text, prefixes) {
    if (typeof text !== 'string') return fail('ファイルを読めませんでした');
    if (text.length > MAX_FILE_BYTES) return fail('ファイルが大きすぎます');
    let file;
    try {
        file = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
        return fail('ファイルが壊れているか、記録のファイルではありません');
    }
    if (!isPlainObject(file) || file.format !== BACKUP_FORMAT) return fail('このサイトの記録のファイルではありません');
    if (file.version !== BACKUP_VERSION) return fail('このファイルの版には対応していません。ページを読み直してから、もう一度お試しください');
    if (!isPlainObject(file.data)) return fail('ファイルの中身の形が違います');
    const all = Object.entries(file.data);
    if (all.length > MAX_ENTRIES) return fail('ファイルの項目が多すぎます');
    if (all.some(([, value]) => typeof value !== 'string' || value.length > MAX_VALUE_LENGTH)) return fail('ファイルの中身の形が違います');
    const entries = all.filter(([key, value]) => isBackupKey(key, prefixes) && !isSessionValue(value));
    const exportedAt = typeof file.exportedAt === 'string' && !Number.isNaN(Date.parse(file.exportedAt)) ? file.exportedAt : null;
    return { ok: true, entries, ignored: all.length - entries.length, exportedAt };
}

// 今の端末と比べる。added：端末にない、conflicts：両方にあって中身が違う、same：同じ中身
export function planImport(storage, entries) {
    const added = [];
    const conflicts = [];
    let same = 0;
    for (const [key, value] of entries) {
        const current = storage.getItem(key);
        if (current === null) added.push([key, value]);
        else if (current !== value) conflicts.push([key, value]);
        else same++;
    }
    return { added, conflicts, same };
}

// 書き込む。replace が真ならぶつかる鍵をファイルの中身に置き換える（偽なら端末を残す）。鍵を消すことはしない
// 途中で書けなくなったら、始める前の状態に戻して { ok: false, restored }
export function applyImport(storage, entries, { replace = false } = {}) {
    let writes = [];
    const before = new Map();
    let result;
    try {
        const plan = planImport(storage, entries);
        writes = replace ? [...plan.conflicts, ...plan.added] : plan.added;
        result = { ok: true, added: plan.added.length, replaced: replace ? plan.conflicts.length : 0, kept: replace ? 0 : plan.conflicts.length, same: plan.same };
        for (const [key] of writes) before.set(key, storage.getItem(key));
        for (const [key, value] of writes) storage.setItem(key, value);
        return result;
    } catch {
        let restored = true;
        // 先に書いた分を全部消して空きを作ってから、元の値を書き戻す
        for (const key of before.keys()) {
            try {
                storage.removeItem(key);
            } catch {
                restored = false;
            }
        }
        for (const [key, value] of before) {
            if (value === null) continue;
            try {
                storage.setItem(key, value);
            } catch {
                restored = false;
            }
        }
        return { ok: false, restored };
    }
}
