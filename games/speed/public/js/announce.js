// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
// 画面の読み上げ。index.html の #announce（描き直さない欄）の中の文だけを入れ替える

const WAIT_MS = 150;   // 同じ更新の知らせは、まとめて1回で読ませる
const MAX_LINES = 6;   // ためこんだときは、新しいものだけ読む
const seen = new Map();
let queue = [];
let timer = null;
let waiting = null;    // 開いている窓（閉じるまで、後ろの欄は読まれない）

function schedule() {
    const box = document.getElementById('announce');
    if (!box || timer !== null || !queue.length) return;
    box.textContent = ''; // 同じ理由がもう一度出たときも読ませる
    timer = setTimeout(() => {
        timer = null;
        const dialog = document.querySelector('dialog[open]');
        if (!dialog) {
            box.textContent = queue.slice(-MAX_LINES).join('。');
            queue = [];
        } else if (waiting !== dialog) {
            waiting = dialog;
            dialog.addEventListener('close', () => { waiting = null; schedule(); }, { once: true });
        }
    }, WAIT_MS);
}

// 一度だけの知らせ（操作の返事・できない理由）
export function say(text) {
    const line = String(text ?? '').trim().replace(/。$/, '');
    if (!line || queue.includes(line)) return;
    queue.push(line);
    schedule();
}

// 状態の文：stamp（省くと文そのもの）が変わったときだけ読む。空の文を渡すと、次は同じ文でも読む
export function follow(key, text, stamp = text) {
    const mark = text ? String(stamp) : '';
    if (seen.get(key) === mark) return;
    seen.set(key, mark);
    say(text);
}

// 記録（古い順の文の並び）：前より増えた行だけ読む。最初の1回は読まない
export function followLog(lines) {
    const before = seen.get('log');
    seen.set('log', [...lines]);
    if (!before) return;
    let drop = 0;
    while (drop < before.length && !before.slice(drop).every((line, i) => line === lines[i])) drop++;
    lines.slice(before.length - drop).slice(-MAX_LINES).forEach(say);
}

// 出来事（seq の付いた並び）：新しいものだけ、toText で文にして読む。最初の1回は読まない
export function followEvents(events, toText) {
    const last = events.at(-1)?.seq ?? 0;
    const before = seen.get('events');
    seen.set('events', Math.max(last, before ?? 0));
    if (before === undefined) return;
    events.filter(e => e.seq > before).map(toText).filter(Boolean).slice(-MAX_LINES).forEach(say);
}

// 新しい対戦を始めるとき
export function resetAnnounce() {
    seen.clear();
    queue = [];
}
