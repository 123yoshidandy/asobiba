/**
 * 遊び方の図：画面と同じ牌と列（art.js の tileHtml・trackHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 出せる列・点は、ゲームの判定（legalMoves・attach・pointsOf）から出す
 *   場面：start / trains / turn / draw / double / open / end / rounds
 */

import { tileHtml, trackHtml, hubHtml, backHtml } from './art.js';
import { legalMoves, attach, pointsOf, handPoints, MEXICAN, MAX_PIP } from './game.js';

const ENGINE = 12;
const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const item = (body, text = '') => `<div class="pic-card">${body}${note(text)}</div>`;
const tag = (ok) => (ok ? '<span class="pic-mark ok">○ 出せる</span>' : '<span class="pic-mark ng">✕ 出せない</span>');

// 列：tiles は牌の id の並び。端の目は、並びの最後の牌から決まる
function train(id, title, tiles, { marker = false, open = false, meta = '', cls = '', endCls = '' } = {}) {
    let end = ENGINE;
    tiles.forEach(tile => { end = attach(end, tile).b; });
    return { id, title, tiles, end, marker, open, meta, cls, endCls, owner: id === MEXICAN ? null : id };
}
const row = (t) => trackHtml({ ...t, engine: ENGINE });

const SCENES = {
    // はじめ：エンジンと手札
    start: () => {
        const hand = ['1-3', '4-12', '7-9', '0-5', '8-8', '2-11'];
        return pic(`${item(`<span class="pic-engine">${tileHtml('12-12')}</span>`, 'エンジン（第1局は 12-12）')}${item(`<span class="pic-row">${hand.map(t => tileHtml(t, { vertical: true })).join('')}</span>`, '手札は15枚（一部）')}${caption(['91枚から、エンジンを先に取り出す', '1人に<b>15枚</b>ずつ配り、残りは山札'])}`);
    },

    // 列：自分の列・メキシカン・トレイン・ほかの人の列
    trains: () => pic(`<div class="pic-tracks">${[
        train(0, 'あなたの列', ['5-12', '5-8'], { cls: 'me' }),
        train(MEXICAN, 'メキシカン・トレイン', ['3-12', '3-6'], { cls: 'mexican' }),
        train(1, 'CPU1の列', ['9-12'])
    ].map(row).join('')}</div>${caption(['どの列も、<b>エンジンの目（12）</b>から始まる', '列の端の目と同じ目の牌を、つなげていく', '<b>メキシカン・トレイン</b>は、だれでも使える列'])}`),

    // 出せる列：自分の列・メキシカン・目印のある列
    turn: () => {
        const trains = [
            train(0, 'あなたの列', ['5-12'], { cls: 'me' }),
            train(MEXICAN, 'メキシカン・トレイン', ['8-12']),
            train(1, 'CPU1の列', ['5-12', '5-9']),
            train(2, 'CPU2の列', ['5-12', '5-8'], { marker: true })
        ];
        const tile = '5-8';
        const ok = new Set(legalMoves([tile], trains, { seat: 0 }).map(m => m.train));
        const rows = trains.map(t => row({ ...t, meta: tag(ok.has(t.id)), cls: `${t.cls} ${ok.has(t.id) ? '' : 'pic-dim'}` })).join('');
        return pic(`<div class="pic-tracks">${rows}</div>${item(tileHtml(tile, { vertical: true }), '手札の 5-8')}${caption(['出せるのは、<b>自分の列</b>・<b>メキシカン・トレイン</b>・<b>目印のあるほかの人の列</b>', '目印のない、ほかの人の列には出せない'])}`);
    },

    // 出せないとき：引く → パス → 目印
    draw: () => {
        const hand = ['1-3', '4-10'];
        const trains = [train(0, 'あなたの列', ['5-12'], { cls: 'me' }), train(MEXICAN, 'メキシカン・トレイン', ['8-12'])];
        const stuck = legalMoves(hand, trains, { seat: 0 }).length === 0;
        const after = train(0, 'あなたの列', ['5-12'], { cls: 'me', marker: true });
        return pic(`${item(`<span class="pic-row">${hand.map(t => tileHtml(t, { vertical: true, cls: stuck ? 'pic-ng' : '' })).join('')}</span>`, stuck ? '出せる牌がない' : '')}<span class="pic-arrow" aria-hidden="true">→</span>${item(`<span class="pic-row pic-back">${backHtml('tiny')}</span>`, '山札から1枚引く')}<span class="pic-arrow" aria-hidden="true">→</span><div class="pic-tracks">${row({ ...after, meta: '' })}</div>${caption(['引いた牌も出せなければ<b>パス</b>', '自分の列に<b>目印</b>が付き、ほかの人もその列に出せる', '自分の列に出すと、目印は外れる'])}`);
    },

    // ダブル：続けてもう1枚
    double: () => {
        const before = train(0, 'あなたの列', ['5-12'], { cls: 'me' });
        const after = train(0, 'あなたの列', ['5-12', '5-5'], { cls: 'me', open: true });
        return pic(`<div class="pic-tracks">${row(before)}${row({ ...after, endCls: 'mine target' })}</div>${item(tileHtml('5-9', { vertical: true }), '続けて出す牌')}${caption(['<b>ダブル</b>（5-5 など）を出したら、同じ人が続けてもう1枚出す', '出せる牌がなければ、引く・パスは同じ'])}`);
    },

    // 開いたダブル：全員がそこに出す
    open: () => {
        const trains = [
            train(0, 'あなたの列', ['5-12'], { cls: 'me' }),
            train(MEXICAN, 'メキシカン・トレイン', ['8-12', '8-8'], { open: true })
        ];
        const tile = '5-8';
        const ok = new Set(legalMoves([tile], trains.map(t => ({ ...t, end: t.end })), { seat: 0, openDouble: MEXICAN }).map(m => m.train));
        const rows = trains.map(t => row({ ...t, meta: tag(ok.has(t.id)), cls: `${t.cls} ${ok.has(t.id) ? '' : 'pic-dim'}` })).join('');
        return pic(`<div class="pic-tracks">${rows}</div>${item(tileHtml(tile, { vertical: true }), '手札の 5-8')}${caption(['ダブルに牌がつながるまで（ダブルが<b>開いている</b>間）、<b>全員がそのダブルにだけ</b>出せる', '5-8 は自分の列（端 5）にもつながるが、今は出せない'])}`);
    },

    // チキンフット：ぞろ目に3枚つなぐと、3本の枝になる
    chicken: () => {
        const branch = (title, from, tiles, extra = {}) => {
            let end = from;
            tiles.forEach(tile => { end = attach(end, tile).b; });
            return trackHtml({ id: title, title, tiles, engine: from, end, ...extra });
        };
        const before = branch('枝1', ENGINE, ['5-12', '5-5'], { open: true, openLabel: 'ぞろ目', meta: '足あと3枚' });
        const after = [['枝5', ['2-5']], ['枝6', ['5-9']], ['枝7', ['0-5']]].map(([title, tiles]) => branch(title, 5, tiles)).join('');
        return pic(`<div class="pic-tracks">${before}</div><span class="pic-arrow" aria-hidden="true">↓</span><div class="pic-tracks">${after}</div>${caption(['ぞろ目には、同じ目の牌を<b>3枚</b>つなぐまで、ほかに出せない', 'そろうと、<b>3本の枝</b>に分かれる'])}`);
    },

    // 終わり：出し切り・詰まりと点
    end: () => {
        const left = ['3-4', '9-12', '0-0'];
        const sum = left.map(pointsOf);
        return pic(`${item(`<span class="pic-row">${left.map(t => tileHtml(t, { cls: 'mini' })).join('')}</span>`, '手札に残った牌')}${caption([
            `<b>手札を出し切った人</b>がいたら、その局は終わり（0点）`,
            `山札がなく、だれも出せなくなっても終わり（詰まり）`,
            `残った牌の目の合計が点：${sum.join(' + ')} = <b>${handPoints(left)}点</b>（0-0 は50点）`,
            '点が少ないほどよい'
        ])}`);
    },

    // 局：エンジンが12から下がる
    rounds: () => pic(`${item(`<span class="pic-hubs">${Array.from({ length: MAX_PIP + 1 }, (_, i) => hubHtml(MAX_PIP - i, 'small')).join('')}</span>`, '局ごとのエンジン')}${caption(['局の数は 1・4・13 から選ぶ', '第1局のエンジンは 12、あとは1つずつ小さくなり、13局目は 0', '各局の点を足して、合計が少ない人の勝ち'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
