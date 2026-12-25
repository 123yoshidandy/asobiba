// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
/**
 * はじめての1局だけの案内。自分の番に「いまの場面」と「次に押す所」を出し、押す所を枠と印で示す
 * ゲームごとの違いは js/first-steps-data.js の値だけ
 *
 * - 出すのは、この端末で遊んだことのない人の、CPU との最初の1局。自分が手を count 回打つか、閉じたら終わり
 * - 押す所は、おすすめの手（hint）から決める。画面に見つからなければ何も出さず、操作はさえぎらない
 * - 記録は localStorage の <ゲーム>.firstSteps だけ。対局の保存・記録・オンラインには触れない
 */

export const DONE = 'done';

// ---- 段を決める関数（画面に触れない） ----

// 読み込んだときの記録。null はまだ始めていない。遊んだことがある人には出さない
export function openRecord(stored, played) {
    if (stored === DONE) return DONE;
    if (stored && Number.isInteger(stored.step) && stored.step >= 0) return { id: stored.id ?? null, step: stored.step };
    return played ? DONE : null;
}

// 案内する対局を1つに決める。ほかの対局が始まったら終わり
export function bindRecord(record, id) {
    if (record === DONE) return DONE;
    if (!record || record.id === null) return { id, step: record?.step ?? 0 };
    return record.id === id ? record : DONE;
}

// 今の段に出すもの。done は案内の終わり、targets は [押す所, 文] の優先順（空なら何も出さない）
export function guideStep(guide, step, command, view) {
    if (step >= guide.count) return { done: true, targets: [] };
    return { done: false, targets: command ? guide.targets(command, view, step) : [] };
}

// この端末でこのゲームを始めたことがあるか（途中の保存・始めた設定・最近遊んだ・CPU との勝敗の控え）
export function hasPlayed(guide, storage) {
    const read = (key) => {
        try {
            return JSON.parse(storage.getItem(key) ?? 'null');
        } catch {
            return null;
        }
    };
    const keys = guide.playedKeys ?? [`${guide.game}.save`, `${guide.game}.settings.start`];
    const recent = read('portal.recent');
    return keys.some(key => read(key) !== null)
        || (Array.isArray(recent) && recent.some(entry => entry?.game === guide.game))
        || Boolean(read('netplay.cpuStreak')?.[guide.game]);
}

// ---- 画面 ----

const STYLE = `
.fs-card { display: flex; align-items: center; gap: 6px; flex: none; margin: 0; padding: 3px 4px 3px 8px; border: 2px solid #1d1a12; border-radius: 8px; background: #fff6d5; color: #1d1a12; text-align: left; }
.fs-card p { flex: 1; min-width: 0; margin: 0; font-size: 12px; font-weight: 700; line-height: 1.35; }
.fs-card button { flex: none; min-height: 34px; padding: 2px 8px; border: 1px solid #1d1a12; border-radius: 6px; background: #fff; color: #1d1a12; font: inherit; font-size: 11px; cursor: pointer; }
.fs-card.fs-float { position: fixed; left: 8px; bottom: 8px; width: min(360px, calc(100% - 16px)); z-index: 900; }
dialog .fs-card { margin-bottom: 6px; }
.fs-ring { position: fixed; z-index: 1000; box-sizing: border-box; border: 3px solid #ffd92e; border-radius: 8px; box-shadow: 0 0 0 2px #111, inset 0 0 0 2px #111; pointer-events: none; }
.fs-ring span { position: absolute; left: -3px; bottom: 100%; padding: 0 6px; border: 2px solid #111; border-radius: 6px; background: #ffd92e; color: #111; font-size: 11px; font-weight: 800; line-height: 1.5; white-space: nowrap; }
.fs-ring.fs-below span { bottom: auto; top: 100%; }
@media (prefers-reduced-motion: no-preference) {
    .fs-ring { animation: fs-pulse 1.1s ease-in-out infinite alternate; }
    @keyframes fs-pulse { to { transform: scale(1.06); } }
}`;

const TICK_MS = 300;

// controllerOf: 今の対局のコントローラーを返す関数
export function startFirstSteps(guide, controllerOf) {
    let storage = null;
    try {
        storage = globalThis.localStorage;
    } catch {
        // 保存が使えなくても、この画面のあいだは覚えておく
    }
    const key = `${guide.game}.firstSteps`;
    let stored = null;
    try {
        stored = JSON.parse(storage?.getItem(key) ?? 'null');
    } catch {
        // 読めなければ、はじめてとして扱う
    }
    let record = openRecord(stored, storage ? hasPlayed(guide, storage) : false);
    const save = () => {
        try {
            storage?.setItem(key, JSON.stringify(record));
        } catch {
            // 書けないときは、次に開いたときにもう一度出る
        }
    };
    if (record === DONE && stored !== DONE) save();

    const screen = document.getElementById('screen-game');
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.append(style);
    const card = document.createElement('div');
    card.className = 'fs-card';
    card.innerHTML = '<p role="status"></p><button type="button">案内を閉じる</button>';
    const text = card.querySelector('p');
    const ring = document.createElement('div');
    ring.className = 'fs-ring';
    ring.setAttribute('aria-hidden', 'true');
    ring.innerHTML = '<span>▶ここ</span>';

    let timer = null;
    let cache = { key: null, command: null };
    let scrolled = null;

    // 欄の出し入れで盤の大きさが変わるので、知らせる
    const resized = () => window.dispatchEvent(new Event('resize'));
    const removeCard = () => {
        if (!card.isConnected) return;
        card.remove();
        resized();
    };
    const hide = () => {
        ring.remove();
        // 欄の場所は残す（相手の番のたびに盤が伸び縮みしないように）
        card.style.visibility = 'hidden';
        if (text.textContent) text.textContent = '';
    };
    const stop = () => {
        clearInterval(timer);
        timer = null;
        ring.remove();
        removeCard();
    };
    const finish = () => {
        record = DONE;
        save();
        stop();
    };
    card.querySelector('button').addEventListener('click', finish);

    // 案内する対局か（オンライン・再生・1台で交代する対戦には出さない）
    const eligible = (c) => {
        if (!c?.game || c.isOnline || c.isReplay) return false;
        const players = c.game.players ?? c.game.state?.players ?? c.game.setup ?? [];
        return players.filter(p => !p.isCPU).length === 1 && players.some(p => p.isCPU);
    };

    // 自分が打った手の数を数える（1手ごとに次の段へ）
    const watch = (c) => {
        if (c.firstStepsWatched) return;
        c.firstStepsWatched = true;
        const send = c.send;
        c.send = function (...args) {
            const ok = send.apply(this, args);
            if (ok !== false && record && record !== DONE && record.id === this.game?.options?.seed) {
                record = { ...record, step: record.step + 1 };
                save();
            }
            return ok;
        };
    };

    const usable = (el, modal) => {
        if (!el || el.disabled || (modal && !modal.contains(el)) || el.closest('[hidden]')) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    };

    const find = (targets, modal) => {
        for (const [target, message] of targets) {
            const el = typeof target === 'function' ? target(document) : document.querySelector(target);
            if (usable(el, modal)) return { el, message, id: `${record.step}:${message}` };
        }
        return null;
    };

    const place = (el, host) => {
        if (ring.parentElement !== host) host.append(ring);
        const r = el.getBoundingClientRect();
        const want = { left: r.left - 3, top: r.top - 3 };
        ring.style.left = `${want.left}px`;
        ring.style.top = `${want.top}px`;
        ring.style.width = `${r.width + 6}px`;
        ring.style.height = `${r.height + 6}px`;
        ring.classList.toggle('fs-below', r.top < 24);
        // ダイアログの中では固定の基準がずれることがあるので、測って直す
        const now = ring.getBoundingClientRect();
        if (Math.abs(now.left - want.left) > 8 || Math.abs(now.top - want.top) > 8) {
            ring.style.left = `${want.left * 2 - now.left}px`;
            ring.style.top = `${want.top * 2 - now.top}px`;
        }
    };

    const putCard = (modal) => {
        if (modal) {
            if (card.parentElement !== modal) modal.prepend(card);
            card.classList.remove('fs-float');
            return;
        }
        if (card.parentElement === screen) return;
        card.classList.toggle('fs-float', getComputedStyle(screen).display === 'grid');
        screen.insertBefore(card, screen.querySelector(`:scope > ${guide.before}`));
        resized();
    };

    const update = () => {
        const c = controllerOf();
        if (screen.hidden || !eligible(c)) {
            ring.remove();
            removeCard();
            return;
        }
        const next = bindRecord(record, c.game.options?.seed ?? 0);
        if (next !== record) {
            const changed = next === DONE || record?.id !== next.id;
            record = next;
            if (changed) save();
        }
        if (record === DONE) return stop();
        watch(c);
        const cacheKey = `${c.game.commands?.length}:${record.step}`;
        if (cache.controller !== c || cache.key !== cacheKey) {
            let command = null;
            try {
                command = guide.hint(c);
            } catch (error) {
                console.warn(error);
            }
            cache = { controller: c, key: cacheKey, command };
        }
        let found = null;
        const modal = [...document.querySelectorAll('dialog[open]')].pop() ?? null;
        try {
            const { done, targets } = guideStep(guide, record.step, cache.command, cache.command ? c.getView() : null);
            if (done) return finish();
            found = find(targets, modal);
        } catch (error) {
            console.warn(error);
        }
        // 開いている窓に押す所がないときは、何も出さない
        putCard(found ? modal : null);
        if (!found) return hide();
        card.style.visibility = '';
        if (text.textContent !== found.message) text.textContent = found.message;
        if (scrolled !== found.id) {
            scrolled = found.id;
            found.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
        place(found.el, modal ?? document.body);
    };

    const start = () => {
        if (timer === null && record !== DONE) timer = setInterval(update, TICK_MS);
    };

    // あそびかたの「もう一度」
    const help = document.getElementById(guide.helpDialog ?? 'help');
    if (help) {
        const again = document.createElement('button');
        const label = 'はじめの案内をもう一度';
        again.type = 'button';
        again.className = guide.helpButtonClass ?? 'btn secondary';
        again.textContent = label;
        again.addEventListener('click', () => {
            record = { id: null, step: 0 };
            save();
            cache = { key: null, command: null };
            scrolled = null;
            start();
            const c = controllerOf();
            if (!screen.hidden && eligible(c)) help.close();
            else again.textContent = '次の CPU との対局で案内します';
        });
        help.addEventListener('close', () => { again.textContent = label; });
        (help.querySelector('.buttons') ?? help.querySelector('.dialog-body') ?? help).append(again);
    }
    start();
}
