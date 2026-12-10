/**
 * 遊び方の図：画面と同じサイコロ・お椀（art.js）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：flow / instant / reroll / choice / out / hands / settle / double
 * 役・倍率・払いは game.js の judge・payoutFor から計算する
 */

import { dieSvg, bowlSvg } from './art.js';
import { judge, handName, payoutFor, MAX_ROLLS } from './game.js';

// サイコロ1個（held で枠を金色に、out で赤く、fade で薄く）
const die = (value, { held = false, out = false, fade = false } = {}) =>
    `<span class="die${held ? ' held' : ''}${out ? ' out-die' : ''}${fade ? ' fade' : ''}">${dieSvg(value)}</span>`;
const dice = (values, opts = () => ({})) => `<span class="pic-dice">${values.map((v, i) => die(v, opts(v, i))).join('')}</span>`;

const panel = (body, note = '') => `<div class="pic-panel">${note ? `<span class="pic-note">${note}</span>` : ''}${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const tag = (text, kind = '') => `<span class="pic-tag ${kind}">${text}</span>`;

// 小さなお椀に、サイコロ3個（out の番号のサイコロは、お椀の外に置く）
let bowlCount = 0;
function miniBowl(values, outIndex = -1) {
    const spots = [[26, 34], [48, 30], [37, 54]]; // お椀の中の左上の位置（92 × 92 の中）
    const outSpot = [66, 66];
    const items = values.map((v, i) => {
        const [x, y] = i === outIndex ? outSpot : spots[i];
        return `<span class="die${i === outIndex ? ' out-die' : ''}" style="left:${x}px;top:${y}px;transform:rotate(${(i - 1) * 18}deg)">${dieSvg(v)}</span>`;
    }).join('');
    return `<span class="bowl-mini">${bowlSvg(`hp${++bowlCount}`)}${items}</span>`;
}

const nameOf = (values) => handName(judge(values));

const SCENES = {
    // 1回の流れ
    flow: () => `<div class="pic">${panel(miniBowl([4, 4, 2]), '親も子も、お椀に3個を振る')}${caption([
        '<b>①</b> 子が賭け点を決める',
        '<b>②</b> 親が振る',
        '<b>③</b> 子が倍賭けを選ぶ',
        '<b>④</b> 子が順に振る',
        '<b>⑤</b> 役を比べて精算'
    ])}</div>`,

    // 親の一発勝負
    instant: () => {
        const win = [4, 5, 6];
        const lose = [1, 2, 3];
        return `<div class="pic pic-stack">${panel(`${dice(win)} ${tag('子は振らない', 'ok')}`, `親が最初に${nameOf(win)}`)}
            ${caption([`親の勝ち。全員から <b>賭け点 × ${judge(win).mult}</b> を取る`])}
            ${panel(`${dice(lose)} ${tag('子は振らない', 'ok')}`, `親が最初に${nameOf(lose)}`)}
            ${caption(['親の負け。全員に <b>賭け点の2倍</b> を払う'])}</div>`;
    },

    // 目なしは振り直し（3回まで）
    reroll: () => {
        const first = [2, 4, 6];
        const second = [3, 3, 5];
        return `<div class="pic pic-stack">${panel(`${dice(first, () => ({ fade: true }))} <span class="pic-arrow">→</span> ${dice(second)}`, `1回目：${nameOf(first)}　→　2回目：${nameOf(second)}`)}
            ${caption([`役が出るまで、最大 <b>${MAX_ROLLS}回</b> まで振れる`, `${MAX_ROLLS}回振っても役が出なければ <b>目なし</b>`])}</div>`;
    },

    // 出目が出たら、そのままか、振り直すか
    choice: () => {
        const eye = [4, 4, 2];
        const again = [1, 2, 3];
        return `<div class="pic pic-stack">${panel(dice(eye, (v, i) => ({ held: i === 2 })), `${nameOf(eye)}（残る1個が目）`)}
            ${caption(['<b>そのまま</b>：この出目で勝負', '<b>振り直す</b>：前の出目は捨てる。次は目なしや、ヒフミが出ることも'])}
            ${panel(`${dice(again)} ${tag('ヒフミ', 'ng')}`, '振り直して、ヒフミになった例')}</div>`;
    },

    // お椀から出たら無効
    out: () => `<div class="pic">${panel(miniBowl([3, 5, 1], 2), 'サイコロがお椀の外へ')}${caption([
        '<b>無効</b>。役なしと同じに数える',
        '1回分は使う（3回目なら、目なし）'
    ])}</div>`,

    // 役の強さ（強い順）
    hands: () => {
        const row = (values, label, mult) => `<div class="pic-lrow">${dice(values)}<span>${label}</span><b>${mult}</b></div>`;
        const m = (values) => `×${judge(values).mult}`;
        return `<div class="pic">${panel(`<div class="pic-lower">${row([1, 1, 1], 'ピンゾロ', m([1, 1, 1]))}${row([6, 6, 6], '6のゾロ目', m([6, 6, 6]))}${row([4, 5, 6], 'シゴロ', m([4, 5, 6]))}${row([3, 3, 5], '5の目', m([3, 3, 5]))}${row([1, 3, 6], '目なし', m([1, 3, 6]))}${row([1, 2, 3], 'ヒフミ', '負け×2')}</div>`)}${caption([
            '上ほど強い',
            '出目は、ペアのほかの1個が目（5・5・2なら「2の目」）'
        ])}</div>`;
    },

    // 精算の例：親が5の目、賭け点は100点
    settle: () => {
        const parent = judge([3, 3, 5]);
        const bet = 100;
        const child = (values, who) => {
            const mult = payoutFor(parent, judge(values));
            const delta = mult * bet;
            const text = delta === 0 ? '引分' : delta > 0 ? `+${delta}` : `−${-delta}`;
            return `<div class="pic-lrow">${dice(values)}<span>${who}：${nameOf(values)}</span><b>${text}</b></div>`;
        };
        return `<div class="pic pic-stack">${panel(`<div class="pic-lower"><div class="pic-lrow">${dice([3, 3, 5])}<span>親：${nameOf([3, 3, 5])}</span></div>${child([2, 2, 4], '子A')}${child([2, 2, 6], '子B')}${child([1, 1, 5], '子C')}${child([1, 2, 3], '子D')}</div>`, `子の点は子から見た増減。賭け点はみな${bet}点`)}
            ${caption(['子が勝てば、賭け点 × 子の役の倍率を親が払う', '子が負ければ、賭け点 × 親の役の倍率を子が払う', 'ヒフミで負けると、さらに2倍'])}</div>`;
    },

    // 倍賭け
    double: () => {
        const parent = [3, 3, 2];
        return `<div class="pic pic-stack">${panel(`${dice(parent)} <span class="pic-arrow">→</span> ${tag('賭け点 100 → 200', 'ok')}`, `親が${nameOf(parent)}（弱い）なら、子は倍賭けで取り分を増やせる`)}
            ${caption(['親の役を見てから選ぶ', '持ち点が賭け点の2倍以上のときだけ', '親が一発勝負で決めたときは、倍賭けはない'])}</div>`;
    }
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
