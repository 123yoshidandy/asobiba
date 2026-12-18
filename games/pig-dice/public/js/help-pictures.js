/**
 * 遊び方の図：画面と同じサイコロ・積み上げ（art.js の dieSvg・.die・.chip・.tower）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：goal / turn / bust / hold / variants / big / snake
 * 点・判定は game.js の scoreRoll・VARIANTS から計算する
 */

import { dieSvg, piggyBankSvg } from './art.js';
import { scoreRoll, VARIANTS } from './game.js';

// サイコロ1個（kind が bust・snake なら赤く、double なら金色に）
const die = (value, kind = '') => `<span class="die${kind ? ` ${kind}` : ''}">${dieSvg(value)}</span>`;
const dice = (values) => {
    const { kind } = scoreRoll(values);
    return `<span class="pic-dice">${values.map(v => die(v, kind === 'bust' || kind === 'snake' ? (v === 1 ? 'bad' : '') : kind === 'double' ? 'gold' : '')).join('')}</span>`;
};

// 積み上げた点（下から上へ）
const tower = (chips, cls = '') => `<span class="pic-tower ${cls}">${chips.map(points => `<i class="chip ${points >= 9 ? 'big' : ''}"><b>+${points}</b></i>`).join('')}</span>`;

const panel = (body, note = '') => `<div class="pic-panel">${note ? `<span class="pic-note">${note}</span>` : ''}${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const sum = (list) => list.reduce((s, v) => s + v, 0);

const SCENES = {
    // 目標までの競争
    goal: () => {
        const target = VARIANTS.classic.target;
        const bar = (name, score, cls = '') => `<div class="pic-prow ${cls}"><span>${name}</span><span class="pic-bar"><i style="width:${Math.min(100, score / target * 100)}%"></i></span><b>${score}</b></div>`;
        return `<div class="pic">${panel(`<div class="pic-board">${bar('あなた', 82, 'pic-me')}${bar('CPU1', 64)}${bar('CPU2', 40)}</div>`)}${caption([
            `持ち点が <b>${target}点</b> に届いた人の勝ち`,
            '届いた時点で、すぐ終わり'
        ])}</div>`;
    },

    // 振る → 積み上がる → また振る
    turn: () => {
        const rolls = [[3], [5], [6]];
        const points = rolls.map(r => scoreRoll(r).points);
        return `<div class="pic pic-stack">${panel(`<div class="pic-seq">${rolls.map((r, i) => `<span class="pic-step">${dice(r)}<small>${i + 1}回目</small></span>`).join('<span class="pic-arrow">→</span>')}</div>`, '1以外が出たら、その目が積み上がる')}
            <div class="pic pic-row">${panel(tower(points), 'ターンの点')}${caption([
                `${points.map(p => `+${p}`).join(' ')} ＝ <b>${sum(points)}点</b>`,
                '続けて振る？　止める？'
            ])}</div></div>`;
    },

    // 1が出たら全部消える
    bust: () => {
        const chips = [3, 5, 6];
        const r = scoreRoll([1]);
        return `<div class="pic">${panel(`<div class="pic-seq">${tower(chips, 'fading')}<span class="pic-arrow">→</span>${dice([1])}</div>`, '4回目に1が出た')}${caption([
            r.kind === 'bust' ? '<b>1が出た！</b>' : '',
            `ターンの <b>${sum(chips)}点は全部なくなる</b>`,
            '持ち点はそのまま。手番が移ります'
        ].filter(Boolean))}</div>`;
    },

    // 止めると持ち点に入る
    hold: () => {
        const chips = [3, 5, 6];
        const before = 30;
        return `<div class="pic">${panel(`<div class="pic-seq">${tower(chips)}<span class="pic-arrow">→</span><span class="pic-bank">${piggyBankSvg()}<b>${before}<em>→</em>${before + sum(chips)}</b></span></div>`, '止める')}${caption([
            `<b>${sum(chips)}点</b>が持ち点に入る（${before} → ${before + sum(chips)}）`,
            '手番が移ります'
        ])}</div>`;
    },

    // 3つの遊び方
    variants: () => {
        const card = (id) => {
            const v = VARIANTS[id];
            return `<div class="pic-variant"><b>${v.label}</b>${dice(v.dice === 1 ? [4] : [4, 3])}<span>${v.target}点</span></div>`;
        };
        return `<div class="pic">${panel(`<div class="pic-variants">${['intro', 'classic', 'big'].map(card).join('')}</div>`)}${caption([
            '入門：1個・短い勝負',
            'ピッグ：1個・標準',
            'ビッグピッグ：2個・ゾロ目が2倍'
        ])}</div>`;
    },

    // 2個振りの出目
    big: () => {
        const row = (values, label) => {
            const r = scoreRoll(values);
            const result = r.kind === 'bust' ? '<b class="bad">0点（ターンの点が消える）</b>' : `<b>+${r.points}点</b>`;
            return `<div class="pic-lrow">${dice(values)}<span>${label}</span>${result}</div>`;
        };
        return `<div class="pic">${panel(`<div class="pic-lower">${row([4, 6], '合計')}${row([3, 3], 'ゾロ目は2倍')}${row([1, 5], '1が1個')}</div>`)}${caption([
            '2個とも2〜6：合計が点になる',
            'ゾロ目は、合計の <b>2倍</b>',
            'どちらかが1：ターンの点が消える'
        ])}</div>`;
    },

    // スネークアイ：持ち点も消える
    snake: () => {
        const r = scoreRoll([1, 1]);
        return `<div class="pic">${panel(`<div class="pic-seq">${dice([1, 1])}<span class="pic-arrow">→</span><span class="pic-bank lost">${piggyBankSvg()}<b>45<em>→</em>0</b></span></div>`, 'スネークアイ')}${caption([
            r.kind === 'snake' ? '<b>2個とも1</b>' : '',
            'ターンの点と、<b>持ち点も全部なくなる</b>',
            '（ビッグピッグだけ）'
        ].filter(Boolean))}</div>`;
    }
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
