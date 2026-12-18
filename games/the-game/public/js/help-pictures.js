/**
 * 遊び方の図：画面と同じカード（数字で色が変わる）と山・合図の部品で、小さな場面を描く（docs/help-pictures.md）
 * index.html の [data-pic] の中に描く
 *   場面：piles / rule / back / turn / signal / result
 */

import { PILES, BACK_STEP, EXCELLENT, MARK_NAMES, handSizeFor } from './game.js';

// main.js の hueOf・cardHtml と同じ（main.js は読み込むと画面を作り始めるので、ここに写す）
const hueOf = value => Math.round(212 - (Math.min(99, Math.max(1, value)) - 1) / 98 * 200);
const card = (value, cls = '') => `<span class="card ${cls}" style="--h:${hueOf(value)}"><span class="num">${value}</span></span>`;
const base = value => `<span class="card base"><span class="num">${value}</span></span>`;
const sym = id => `<svg aria-hidden="true"><use href="#sym-${id}"/></svg>`;

// 山（main.js の renderPiles と同じクラス。top が null なら始まりの枠）
const pile = (dir, top, { jump = '', back = false, marks = '' } = {}) => `<div class="pile ${dir} pic-pile">
    <div class="pile-head">${sym(dir)}${dir === 'up' ? '上り' : '下り'}</div>
    <span class="pic-slot">${top === null ? base(dir === 'up' ? 1 : 100) : card(top)}${jump ? `<span class="pile-jump${back ? ' back' : ''}">${jump}</span>` : ''}</span>
    ${marks ? `<div class="pile-marks">${marks}</div>` : ''}
</div>`;
const mark = (type, name) => `<span class="mark ${type}">${sym(type)}${name}</span>`;
const item = (body, note = '') => `<div class="pic-item">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;

const panel = body => `<div class="pic-panel">${body}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = rows => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const OK = '<span class="pic-mark ok">○</span>';
const NG = '<span class="pic-mark ng">✕</span>';

const SCENES = {
    // 4つの山：上り2つは 1 から、下り2つは 100 から
    piles: () => `<div class="pic">${panel(PILES.map(p => pile(p.dir, null)).join(''))}${caption([
        `${sym('up')} 上りは 1 から大きく`,
        `${sym('down')} 下りは 100 から小さく`
    ])}</div>`,

    // 上りには大きいカード、下りには小さいカード
    rule: () => `<div class="pic pic-stack">
        ${panel(`${pile('up', 23)}${arrow}${item(card(31, 'pic-ok'), `${OK} +8`)}${item(card(18, 'pic-ng'), `${NG} 小さい`)}`)}
        ${panel(`${pile('down', 60)}${arrow}${item(card(52, 'pic-ok'), `${OK} +8`)}${item(card(71, 'pic-ng'), `${NG} 大きい`)}`)}
    </div>`,

    // 10戻し：ちょうど10違えば逆向きに出せる
    back: () => `<div class="pic">${panel(`${item(pile('up', 47 - BACK_STEP, { jump: '10戻し', back: true }), '47 に 37')}${item(pile('down', 52 + BACK_STEP, { jump: '10戻し', back: true }), '52 に 62')}`)}${caption([
        `ちょうど ${BACK_STEP} 違えば`,
        '逆向きにも出せる'
    ])}</div>`,

    // 自分の番：2枚以上出して、元の枚数まで引く
    turn: () => {
        const n = handSizeFor(3);
        return `<div class="pic pic-stack">
            ${panel(`<div class="pic-hand">${[14, 29, 33, 58, 77, 91].map((c, i) => card(c, i === 1 || i === 2 ? 'pic-play' : '')).join('')}</div>`)}
            ${caption([
                `${card(29, 'pic-mini')}${card(33, 'pic-mini')} 2枚以上出したら「番を終える」`,
                `手札が ${n} 枚（3人のとき）になるまで引く`
            ])}
        </div>`;
    },

    // 合図：数字は言えないので、山に印を置く
    signal: () => `<div class="pic">${panel(`${pile('up', 34, { marks: mark('stop', 'CPU1') })}${pile('down', 71, { marks: mark('good', 'CPU3') })}`)}${caption([
        `${mark('stop', '')} ${MARK_NAMES.stop}`,
        `${mark('good', '')} ${MARK_NAMES.good}`
    ])}</div>`,

    // 結果：残った枚数で決まる
    result: () => `<div class="pic">${panel(`<div class="pic-hand">${[41, 66, 88].map(c => card(c)).join('')}</div>`)}${caption([
        '残り <b>3枚</b>',
        `${EXCELLENT}枚以下ならすばらしい`
    ])}</div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
