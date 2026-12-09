/**
 * 遊び方の図：画面と同じトランプとチップ（art.js の cardHtml・chipHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 点・ナチュラル・バンカーが引くか、はゲームの判定（handTotal・isNatural・bankerDraws）から出す
 *   場面：value / bets / deal / player / banker / payout / six
 */

import { cardHtml, chipHtml } from './art.js';
import { handTotal, isNatural, playerDraws, bankerDraws, cardValue, SPOT_NAMES } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const item = (body, text = '') => `<div class="pic-card">${body}${note(text)}</div>`;
const row = (cards, cls = '') => `<span class="pic-row">${cards.map(card => cardHtml(card, { cls })).join('')}</span>`;

// 引くときの相手の3枚目（0〜9）の並びを、読みやすい言葉にする
function rangeText(values) {
    if (values.length === 10) return 'すべて';
    if (values.length === 0) return '引かない';
    if (values.length === 9) return `${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].find(v => !values.includes(v))} 以外`;
    return values.length === 2 ? `${values[0]}・${values[1]}` : `${values[0]}〜${values.at(-1)}`;
}

const SCENES = {
    // 数え方：A は 1、絵札と10は 0。合計の1の位が点
    value: () => {
        const sum = ['7H', '8C'];
        return pic(`${[['AD', '1'], ['7H', '7'], ['KS', '0']].map(([card, text]) => item(row([card]), text)).join('')}${caption(['A は <b>1</b>、2〜9 は、その数', '10・J・Q・K は <b>0</b>', `7 と 8 は 15 → 点は <b>${handTotal(sum)}</b>（1の位）`])}`);
    },

    // 賭け先の一覧
    bets: () => pic(`<div class="pic-stack">${[['player', '1倍'], ['banker', '1倍（5%引く）'], ['tie', '8倍'], ['playerPair', '11倍'], ['bankerPair', '11倍']].map(([spot, how]) => `<div class="pic-line"><b class="pic-rank">${SPOT_NAMES[spot]}</b><b class="pic-gain">${how}</b></div>`).join('')}</div>${caption(['プレイヤーとバンカーは、両方には賭けられない'])}`),

    // 配る：最初の2枚。ナチュラル（8か9）で終わり
    deal: () => {
        const p = ['KS', '9H'];
        const b = ['4C', '3D'];
        return pic(`${item(row(p, 'pic-win'), `プレイヤー ${handTotal(p)}`)}${item(row(b), `バンカー ${handTotal(b)}`)}${caption([isNatural(handTotal(p)) ? '<b>ナチュラル</b>（8か9）が出たら、そこで終わり' : '', 'プレイヤーの勝ち'])}`);
    },

    // プレイヤーの3枚目
    player: () => {
        const draw = ['4H', 'KS'];
        const stay = ['6H', 'KC'];
        const third = '3D';
        return pic(`${item(row(draw), `${handTotal(draw)} → ${playerDraws(handTotal(draw)) ? '引く' : '止まる'}`)}${arrow}${item(row([...draw, third]), `${handTotal([...draw, third])}`)}${item(row(stay), `${handTotal(stay)} → ${playerDraws(handTotal(stay)) ? '引く' : '止まる'}`)}${caption(['<b>0〜5</b> は引く', '<b>6・7</b> は止まる'])}`);
    },

    // バンカーの3枚目：プレイヤーの3枚目で決まる
    banker: () => {
        const rows = [0, 1, 2, 3, 4, 5, 6, 7].map(total => {
            const values = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter(v => bankerDraws(total, v));
            return `<tr><th>${total === 0 ? '0〜2' : total}</th><td>${rangeText(values)}</td></tr>`;
        }).filter((_, i) => i !== 1 && i !== 2).join('');
        return pic(`<div class="pic-stack"><div class="pic-line"><span>プレイヤーが<b>引かなかった</b>とき</span><b class="pic-rank">0〜5 で引く</b></div>
            <table class="pic-table"><caption>プレイヤーが引いたとき（3枚目の数え方が、これなら引く）</caption><tr><th>バンカーの点</th><th>プレイヤーの3枚目</th></tr>${rows}</table></div>`);
    },

    // 払い（ベット 100 のとき）
    payout: () => pic(`<div class="pic-stack">${[['当たり：プレイヤー', '1倍', '+100'], ['当たり：バンカー', '1倍−5%', '+95'], ['当たり：タイ', '8倍', '+800'], ['当たり：ペア', '11倍', '+1100'], ['引き分け（タイ）', 'P・B は戻る', '±0'], ['外れ', '賭け金を失う', '−100']].map(([name, how, gain], i) => `<div class="pic-line"><b class="pic-rank ${i < 4 ? 'best' : ''}">${name}</b><span>${how}</span><b class="pic-gain ${i === 5 ? 'minus' : ''}">${gain}</b></div>`).join('')}</div>${caption(['賭け 100 のとき'])}`),

    // ノーコミッション：バンカーが6で勝つと半額
    six: () => {
        const b = ['2S', '4D'];
        const p = ['3H', 'KC'];
        const six = handTotal(b) === 6 && handTotal(b) > handTotal(p);
        return pic(`${item(row(b, six ? 'pic-win' : ''), `バンカー ${handTotal(b)}`)}${item(row(p), `プレイヤー ${handTotal(p)}`)}${arrow}${item(chipHtml(100), 'バンカーに 100')}${item('<b class="pic-gain">+50</b>', '6 で勝つと半額')}${caption(['ノーコミッションでは、ふだんは <b>+100</b>', `${cardValue(b[0])} と ${cardValue(b[1])} で 6 の勝ちだけ、半額`])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
