// packages/puzzle-kit 0.12.1 からコピーしたファイル。ここでは直さず、packages/puzzle-kit で直してから同期する
/**
 * 今日のパズル（日替わり）の日付・進み具合・共有の文。DOM とゲームの設定に触れない
 *
 * 日付は日本時間（JST）で決める。世界のどこで開いても、同じ日なら同じ問題になる
 * 進み具合は1つの保存（<頭>.daily）に持つ：
 *   解きかけ：{ key: 'YYYY-MM-DD', setup, commands, t }
 *   解いた  ：{ key: 'YYYY-MM-DD', done: { total, penaltyMs, hints, times: [ミリ秒 | null], difficulties: [難しさ] } }
 * その日は1回だけ：始めたら続きからしか遊べず、解いたら結果を見るだけになる（やり直して時間を縮められない）
 */

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const isDateKey = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

// 日本時間の日付 'YYYY-MM-DD'（now はミリ秒か Date）
export function jstDateKey(now = Date.now()) {
    const ms = now instanceof Date ? now.getTime() : Number(now);
    return new Date(ms + JST_OFFSET_MS).toISOString().slice(0, 10);
}

// 'YYYY-MM-DD' の days 日あと（負なら前）。暦だけで数える（端末の時差・夏時間に左右されない）
export function addDays(key, days) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS).toISOString().slice(0, 10);
}

// 表示用の日付（'12月8日'）
export function dateLabel(key) {
    const [, m, d] = key.split('-').map(Number);
    return `${m}月${d}日`;
}

// 保存から、今日（key）の状態を読む。'new'（まだ）・'playing'（解きかけ）・'done'（解いた）
export function dailyStatus(saved, key) {
    if (!saved || typeof saved !== 'object' || saved.key !== key) return 'new';
    if (saved.done && Number.isFinite(saved.done.total)) return 'done';
    if (saved.setup && Array.isArray(saved.commands)) return 'playing';
    return 'new';
}

// 解いた日の保存（結果を見せ直すのに要る分だけ）
export function dailyDone(key, { total, penaltyMs = 0, hints = 0, times = [], difficulties = [] }) {
    return { key, done: { total, penaltyMs, hints, times, difficulties } };
}

const formatTime = (ms) => {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

// 共有の文（答えは含まない）。labels は難しさの id → 表示名
export function dailyShareText({ title, key, done, streak = 0, labels = {}, url = '' }) {
    const lines = [`${title} 今日のパズル ${dateLabel(key)}`];
    lines.push(`🧩 ${done.times.length}問 ${formatTime(done.total)}${done.hints ? `（ヒント${done.hints}回）` : '（ヒントなし）'}`);
    const parts = done.times.map((ms, i) => `${labels[done.difficulties[i]] ?? done.difficulties[i] ?? i + 1} ${ms === null || ms === undefined ? '—' : formatTime(ms)}`);
    if (parts.length) lines.push(parts.join(' / '));
    if (streak > 1) lines.push(`🔥 ${streak}日連続`);
    if (url) lines.push(url);
    return lines.join('\n');
}
