/**
 * 出した札・使ったイベント・めくられたトリガーを、画面の中央に一時的に大きく出す
 * 出た札と使った札はビューの plays（公開の出来事。match.js が操作から作る）、トリガーはビューの pending で分かる
 * 出している間は Motion に数えさせて、CPU の次の手を待たせる（操作は止めない。押すと閉じる）
 */
import { cardHtml, escapeHtml, triggerText, cardLines } from './art.js';
import { showLarge } from './card-art.js';
import * as Motion from './motion/motion.js';

// 1回の操作で増える出来事は1つまで。これより多く増えていたら、再接続などの追いつきとして出さない
const CATCH_UP = 2;
const MAX_QUEUE = 2;

// 出す時間（ミリ秒）。相手の札は、読めるように長くする
const DURATIONS = {
    own: { enter: 900, raid: 1100, event: 1600, trigger: 1800 },
    foe: { enter: 1500, raid: 1800, event: 2800, trigger: 2800 }
};
const HEADS = { enter: '札を出した', raid: 'レイド', event: 'イベントを使った', trigger: 'トリガー' };

// 前に見た番号 seen より後の出来事。seen が null（開いた直後）か、番号が戻った（別の対戦）なら、覚えるだけ
export function freshPlays(seen, plays = []) {
    const last = plays.at(-1)?.seq ?? 0;
    if (seen === null || last < seen || last - seen > CATCH_UP) return { show: [], seen: last };
    return { show: plays.filter((play) => play.seq > seen), seen: last };
}

export const revealMs = (item, you) => DURATIONS[item.seat === you ? 'own' : 'foe'][item.kind];

// who：出した人の名前（HTML にしてよい形）。絵の場所（.rv-face）は、あとで showLarge が埋める
export function revealHtml({ kind }, data, who) {
    const text = kind === 'trigger' ? triggerText(data.trigger) : kind === 'event' ? cardLines({ effect: data.effect }).join('／') : '';
    return `<div class="rv-panel ${kind}">
        <p class="rv-head"><b class="ellipsis">${who}</b><span>${HEADS[kind]}</span></p>
        <div class="rv-face"></div>
        <p class="rv-name">${escapeHtml(data.name)}</p>${text ? `<p class="rv-text">${escapeHtml(text)}</p>` : ''}</div>`;
}

export default class Reveal {
    constructor(element) {
        this.element = element;
        this.seen = null;
        this.trigger = null;
        this.queue = [];
        this.done = null;   // 出している札の待ちを終える関数
        this.timer = null;
        element.addEventListener('click', () => this.next());
    }

    // 新しい対戦の画面を開くとき・画面を離れるとき
    reset() {
        this.seen = null;
        this.trigger = null;
        this.clear();
    }

    clear() {
        this.queue = [];
        this.next();
    }

    // wait：札の動きにかかる時間。動き終わってから出す
    update(view, cards, who, wait = 0) {
        const opened = this.seen === null;
        const { show, seen } = freshPlays(this.seen, view.plays);
        this.seen = seen;
        const pending = view.pending?.kind === 'trigger' ? view.pending : null;
        const flipped = pending && pending.id !== this.trigger && !opened;
        this.trigger = pending?.id ?? null;
        if (view.winner !== null) return this.clear();
        const items = [...show, ...(flipped ? [{ kind: 'trigger', seat: pending.player, id: pending.card.id }] : [])];
        if (document.hidden || !items.length) return undefined;
        this.queue = [...this.queue, ...items.map((item) => ({
            id: item.id, data: cards[item.id], html: revealHtml(item, cards[item.id], who(item.seat)), ms: revealMs(item, view.you)
        }))].slice(-MAX_QUEUE);
        if (!this.done) {
            if (wait > 0) this.hold(wait);
            else this.next();
        }
        return undefined;
    }

    // 出す前の間。CPU は、この間も待つ
    hold(wait) {
        Motion.track(new Promise((resolve) => { this.done = resolve; }), wait);
        this.timer = setTimeout(() => this.next(), wait);
    }

    // 次の札を出す（なければ閉じる）
    next() {
        clearTimeout(this.timer);
        const finish = this.done;
        this.done = null;
        const item = this.queue.shift();
        this.element.hidden = !item;
        this.element.innerHTML = item?.html ?? '';
        if (item) {
            showLarge(this.element.querySelector('.rv-face'), item.id, escapeHtml(item.data.name), cardHtml(item.data));
            Motion.track(new Promise((resolve) => { this.done = resolve; }), item.ms);
            this.timer = setTimeout(() => this.next(), item.ms);
        }
        // 次を数え始めてから前を終える（間があくと、CPU が先に進む）
        finish?.();
    }
}
