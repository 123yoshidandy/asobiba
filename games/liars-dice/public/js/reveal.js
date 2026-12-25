/**
 * 「ウソだ！」のあと、全員のカップを開けて数える場面
 * game の reveal の出来事（全員の目・宣言・負けた人）を、ビューの人の名前と合わせて、1つずつ見せる
 *   ① 「ウソだ！」の判を押す → ② 疑った人から順に、カップが持ち上がり、サイコロが転がって現れる
 *   → ③ 宣言の目に当たるサイコロ（ワイルドの1も）が光り、数が1つずつ増える → ④ 宣言に届いたか届かないかで、負けた人を決め、サイコロが1個消える
 * 「ぴったり」（event.spot）は、判の言葉と判定の文が違う。当たれば（event.exact）、指摘した人のサイコロが1個戻る
 * 画面をタップすると、最後まで一気に進む。動きを減らす設定のときは、最初から最後の状態を出す
 */

import { dieHtml, cupHtml, PLAYER_COLORS } from './art.js';
import { counts } from './game.js';

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// 各段の時間（ms。動きの倍率は Motion.ms を通して渡される ms 関数で掛ける）
export const STEP = { stamp: 1100, lift: 520, die: 150, rowGap: 650, verdict: 900 };

/**
 * root: 場面を入れる要素（#reveal）。event: reveal の出来事。view: 今のビュー（名前・自分の席）
 * options: { motion: 動かすか, ms: 時間の倍率関数, onSound(name), onDone() }
 * 返すもの: { skip(), close()（onDone を呼ぶ）, cancel()（呼ばずに片づける）, isDone() }
 */
export function playReveal(root, event, view, { motion = true, ms = (t) => t, onSound = () => {}, onDone = () => {} } = {}) {
    const { challenger, bidder, count, face, wild, dice, matches, total, bidTrue, loser, spot = false, exact = false, gained = false } = event;
    const me = view.seat;
    const name = (seat) => (seat === me ? 'あなた' : escapeHtml(view.players[seat]?.name ?? `席${seat + 1}`));
    const color = (seat) => PLAYER_COLORS[seat % PLAYER_COLORS.length];
    const n = dice.length;
    // 疑った人から順に開ける
    const order = Array.from({ length: n }, (_, i) => (challenger + i) % n).filter(seat => dice[seat].length > 0);

    const rows = order.map(seat => {
        const faces = dice[seat].map(d => {
            const hit = counts(d, face, wild);
            const cls = `${hit ? 'hit' : 'miss'} ${hit && wild && d === 1 && face !== 1 ? 'wildhit' : ''}`;
            return dieHtml(d, { cls });
        }).join('');
        return `<div class="rv-row ${seat === challenger ? 'is-challenger' : ''}" data-seat="${seat}" style="--pc:${color(seat)}">
            <span class="rv-name">${name(seat)}</span>
            <div class="rv-dice">${faces}<div class="rv-cover" aria-hidden="true">${cupHtml(color(seat))}</div></div>
            <span class="rv-n" aria-live="off"><b>0</b>個</span></div>`;
    }).join('');

    const wildNote = wild && face !== 1 ? '<span class="rv-wild">1はワイルド</span>' : '';
    root.innerHTML = `<div class="rv-panel" role="dialog" aria-modal="true" aria-label="サイコロを開ける">
        <div class="rv-stamp"><span>${spot ? 'ぴったり！' : 'ウソだ！'}</span></div>
        <p class="rv-claim">${name(challenger)}が、${name(bidder)}の宣言${spot ? 'はちょうどと指摘した' : 'を疑った'}</p>
        <div class="rv-bid"><span>宣言</span>${dieHtml(face, { cls: 'big' })}<b>${count}</b><span>個以上</span>${wildNote}</div>
        <div class="rv-rows">${rows}</div>
        <div class="rv-tally" aria-live="polite"><span>全部で</span><b class="rv-total">0</b><span>個</span><small>／宣言 ${count}個</small></div>
        <p class="rv-verdict" hidden></p>
        <div class="rv-lost" hidden></div>
        <button type="button" class="btn primary rv-next" hidden>つぎへ</button>
        <p class="rv-tap">画面を押すと、飛ばします</p></div>`;
    root.hidden = false;
    root.classList.remove('done', 'ng', 'ok');

    const q = (sel) => root.querySelector(sel);
    const state = { done: false, cancelled: false, finished: false, timers: [] };
    const after = (t, fn) => {
        state.timers.push(setTimeout(() => { if (!state.cancelled) fn(); }, t));
    };

    let running = 0;
    const openRow = (seat, animate) => {
        const row = root.querySelector(`.rv-row[data-seat="${seat}"]`);
        if (!row) return;
        row.classList.add('open');
        row.classList.toggle('animate', animate);
        running += matches[seat];
        row.querySelector('.rv-n b').textContent = String(matches[seat]);
        row.classList.toggle('has-hit', matches[seat] > 0);
        const totalEl = q('.rv-total');
        totalEl.textContent = String(running);
        q('.rv-tally').classList.toggle('reached', running >= count);
    };

    const showVerdict = () => {
        state.finished = true;
        const won = spot ? exact : bidTrue;
        root.classList.add('done', won ? 'ok' : 'ng');
        const verb = spot ? (exact ? `ちょうど<b>${total}個</b>。ぴったり！` : `<b>${total}個</b>で、ぴったりではない`)
            : bidTrue ? `<b>${total}個</b>あった。宣言どおり！` : `<b>${total}個</b>しかない。宣言はウソ！`;
        // サイコロが動く人：失う人。ぴったりが当たったときは、指摘した人
        const seat = loser ?? challenger;
        const result = loser !== null ? `${name(seat)}がサイコロを1個失う` : gained ? `${name(seat)}のサイコロが1個戻る` : `${name(seat)}は満杯なので増えない`;
        const p = q('.rv-verdict');
        p.innerHTML = `${verb}<br>${result}`;
        p.hidden = false;
        const remaining = event.dice[seat].length + (loser !== null ? -1 : gained ? 1 : 0);
        const lost = q('.rv-lost');
        const left = Array.from({ length: Math.max(0, remaining) }, () => dieHtml(null, { color: color(seat) })).join('');
        const going = loser !== null ? dieHtml(null, { color: color(seat), cls: 'going' }) : '';
        lost.innerHTML = `<span class="rv-lost-name">${name(seat)}</span>${left}${going}<small>${remaining > 0 ? `のこり${remaining}個` : '脱落'}</small>`;
        lost.hidden = false;
        q('.rv-next').hidden = false;
        q('.rv-tap').hidden = true;
        q('.rv-next').focus?.({ preventScroll: true });
        onSound((loser !== null ? loser === me : challenger !== me) ? 'pay' : 'gain');
    };

    const finishAll = () => {
        state.timers.forEach(clearTimeout);
        state.timers = [];
        running = 0;
        root.querySelectorAll('.rv-row').forEach(row => { row.classList.remove('open', 'animate'); });
        order.forEach(seat => openRow(seat, false));
        root.querySelector('.rv-stamp')?.classList.add('shown');
        if (!state.finished) showVerdict();
    };

    const close = () => {
        if (state.done) return;
        state.done = true;
        state.cancelled = true;
        state.timers.forEach(clearTimeout);
        root.hidden = true;
        root.innerHTML = '';
        onDone();
    };

    // 何も起こさず片づける（対戦をやめたとき）
    const cancel = () => {
        if (state.done) return;
        state.done = true;
        state.cancelled = true;
        state.timers.forEach(clearTimeout);
        root.hidden = true;
        root.innerHTML = '';
    };

    q('.rv-next').addEventListener('click', (e) => {
        e.stopPropagation();
        close();
    });
    root.onclick = () => { if (!state.finished) finishAll(); };

    if (!motion) {
        finishAll();
    } else {
        // 判 → 1段ずつ開ける → 判定
        q('.rv-stamp').classList.add('shown');
        onSound('capture');
        let t = ms(STEP.stamp);
        order.forEach(seat => {
            after(t, () => {
                openRow(seat, true);
                onSound(matches[seat] > 0 ? 'draw' : 'select');
            });
            t += ms(STEP.lift) + ms(STEP.die) * Math.max(1, dice[seat].length) + ms(STEP.rowGap);
        });
        after(t + ms(STEP.verdict) * 0.2, showVerdict);
    }

    return { skip: finishAll, close, cancel, isDone: () => state.done };
}
