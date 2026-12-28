/**
 * 登場・イベント・スキルの札を、画面の中央に一時的に大きく出す
 * 何が出たかは、ビューの plays（公開の出来事だけ。game.js が操作から作る）で決める。上の関数は DOM に頼らない
 * 出している間は Motion に数えさせて、CPU の次の手を待たせる（操作は止めない）
 */

import { AREA_NAMES, CARDS, DECKS, POINT, nameOf, schoolOf, skillTextOf } from './cards.js';
import { cardHtml } from './art.js';
import { artHtml, refreshArt } from './card-art.js';
import * as Motion from './motion/motion.js';

// 1回の操作で増える出来事は1つまで。これより多く増えていたら、再接続などの追いつきとして出さない
const CATCH_UP = 2;
const MAX_QUEUE = 2; // 順番待ちの上限（超えたら古いものから省く）

// 出す時間（ミリ秒）。相手のイベントとスキルは、読めるように長くする
const DURATIONS = {
    own: { enter: 900, event: 1600, skill: 1200, reveal: 2000 },
    foe: { enter: 1600, event: 3200, skill: 2800, reveal: 2800 }
};

/**
 * 前に見た番号 seen より後の出来事。seen が null（開いた直後）なら、何も出さずに番号だけ覚える
 * 番号が戻っていたら、別の対戦になったので、同じく覚えるだけ
 */
export function freshPlays(seen, plays = []) {
    const last = plays.at(-1)?.seq ?? 0;
    if (seen === null || last < seen || last - seen > CATCH_UP) return { show: [], seen: last };
    return { show: plays.filter(play => play.seq > seen), seen: last };
}

export const trimQueue = (queue) => queue.slice(-MAX_QUEUE);

export const revealMs = (play, you) => DURATIONS[play.seat === you ? 'own' : 'foe'][play.kind];

const KIND_NAMES = { enter: 'キャラ', event: 'イベント', skill: 'スキル' };

// スキル（山口）で山札の上を公開した出来事。cards は公開した札
function scoutHtml({ cards: [card], hit }, who) {
    const { team } = CARDS[card];
    return `<div class="rv-panel ${team} shown">
        <p class="rv-head"><b class="ellipsis">${who}</b><span class="team ${team}">${DECKS[team]?.short ?? ''}</span><span>山札の上を公開</span></p>
        <div class="rv-arts"><span class="rv-art">${cardHtml(card)}${artHtml(card)}</span></div>
        <p class="rv-name">${nameOf(card)}</p><p class="rv-text">${hit ? '烏野なので、次の相手の番は相手のトスキャラが登場するたびトス−2' : '烏野ではないので効果なし'}（札は山札の下へ）</p></div>`;
}

// who：出した人の名前（HTML にしてよい形）
export function revealHtml(play, who) {
    if (play.kind === 'reveal') return scoutHtml(play, who);
    const { kind, area, cards } = play;
    const where = kind === 'enter' ? `${AREA_NAMES[area]}に登場` : `${AREA_NAMES[area]}で${kind === 'event' ? '使用' : '発動'}`;
    const arts = cards.map(code => `<span class="rv-art">${cardHtml(code)}${artHtml(code)}</span>`).join('');
    const names = cards.map(code => (kind === 'enter' ? `${nameOf(code)} <em>${POINT[area][code]}</em>` : nameOf(code))).join('・');
    const text = kind === 'enter' ? '' : skillTextOf(cards[0]);
    return `<div class="rv-panel ${CARDS[cards[0]].team} ${kind}">
        <p class="rv-head"><b class="ellipsis">${who}</b><span class="team ${CARDS[cards[0]].team}">${DECKS[CARDS[cards[0]].team]?.short ?? ''}</span><span>${KIND_NAMES[kind]}・${where}</span></p>
        <div class="rv-arts ${cards.length > 1 ? 'many' : ''}">${arts}</div>
        <p class="rv-name">${names}</p>${text ? `<p class="rv-text">${text}</p>` : ''}</div>`;
}

// 公開した札を見分ける印（同じターンの同じ札は、使ったイベントの数で分ける）。公開がなければ空
export const shownKey = (view) => (view.shown ? [view.set, view.turns, view.shown.seat, view.shown.card, view.players[view.shown.seat].events.length].join('-') : '');

export const shownMs = (shown, you) => (shown.seat === you ? 2000 : 2800);

// 効果で公開した札（両者に見せる）
export function shownHtml({ card }, who) {
    const { team } = CARDS[card];
    const to = schoolOf(card, '青葉城西') ? '手札に加えた' : '山札の下へ';
    return `<div class="rv-panel ${team} shown">
        <p class="rv-head"><b class="ellipsis">${who}</b><span class="team ${team}">${DECKS[team]?.short ?? ''}</span><span>山札の上を公開</span></p>
        <div class="rv-arts"><span class="rv-art">${cardHtml(card)}${artHtml(card)}</span></div>
        <p class="rv-name">${nameOf(card)}</p><p class="rv-text">${to}</p></div>`;
}

export default class Reveal {
    constructor(element) {
        this.element = element;
        this.seen = null;
        this.shown = '';
        this.queue = [];
        this.done = null;   // 出している札の待ちを終える関数
        this.timer = null;
        element.addEventListener('click', () => this.next());
    }

    // 新しい対戦の画面を開くとき・画面を離れるとき
    reset() {
        this.seen = null;
        this.clear();
    }

    clear() {
        this.queue = [];
        this.next();
    }

    update(view, who) {
        const opened = this.seen === null;   // 開いた直後は、過去の分を出さない
        const { show, seen } = freshPlays(this.seen, view.plays);
        const behind = !show.length && seen !== this.seen; // まとめて届いた
        this.seen = seen;
        const key = shownKey(view);
        const revealed = key && key !== this.shown && !opened && !behind;
        this.shown = key;
        if (view.phase === 'end') return this.clear();
        if (document.hidden || (!show.length && !revealed)) return undefined;
        const items = show.map(play => ({ html: revealHtml(play, who(play.seat)), ms: revealMs(play, view.you) }));
        if (revealed) items.push({ html: shownHtml(view.shown, who(view.shown.seat)), ms: shownMs(view.shown, view.you) });
        this.queue = trimQueue([...this.queue, ...items]);
        if (!this.done) this.next();
        return undefined;
    }

    // 次の札を出す（なければ閉じる）
    next() {
        clearTimeout(this.timer);
        const finish = this.done;
        this.done = null;
        const item = this.queue.shift();
        this.element.hidden = !item;
        this.element.innerHTML = item?.html ?? '';
        refreshArt(this.element);
        if (item) {
            Motion.track(new Promise(resolve => { this.done = resolve; }), item.ms);
            this.timer = setTimeout(() => this.next(), item.ms);
        }
        // 次を数え始めてから前を終える（間があくと、CPU が先に進む）
        finish?.();
    }
}
