/**
 * 遊び方の図：画面と同じ盤面（boardSvg：火・煙・壁・扉・消防士・要救助者の印）で、小さな場面を描く（docs/help-pictures.md）
 * 盤面は本物の boardSvg を作ったビューで描き、viewBox で数マスだけを切り取る（1マスは 10×10）
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：move / extinguish / wall / carry / roll / explosion / end
 */

import { boardSvg, poiSvg } from './render.js';
import { CELL_COUNT, cellOf, edgeKey, DAMAGE_LIMIT, WIN_RESCUED, LOSE_LOST, SAVE_LIMIT, FAMILY_ROLE } from './board.js';

const AP_PER_TURN = FAMILY_ROLE.ap; // 毎手番の AP（家族向けの消防士）

// 盤面の一部。box：[列, 行, 幅, 高さ]（マスの数）。fire：{マス: 1 煙 | 2 火}。edges：[[マス, マス, 辺]]。labels：[[マス, 文字]]
function board(box, { fire = {}, edges = [], ff = [], pois = [], reach = [], roll, labels = [], width } = {}) {
    const view = {
        mode: 'family',
        phase: 'turn',
        current: 0,
        players: ff.map(([cell, carry], id) => ({ id, cell, carry: carry ?? null })),
        fire: Array.from({ length: CELL_COUNT }, (_, cell) => fire[cell] ?? 0),
        edges: Object.fromEntries(edges.map(([a, b, e]) => [edgeKey(a, b), e])),
        hotspots: [],
        pois: pois.map(([cell, revealed], id) => ({ id, cell, revealed, treated: false })),
        hazmats: [],
        vehicles: null
    };
    const [c, r, w, h] = box;
    const text = labels.map(([cell, s]) => `<text class="pic-ap" x="${(cell % 10) * 10 + 5}" y="${Math.floor(cell / 10) * 10 + 3.6}" text-anchor="middle">${s}</text>`).join('');
    return boardSvg(view, { reach: new Set(reach), roll })
        .replace(/viewBox="[^"]*"/, `viewBox="${c * 10} ${r * 10} ${w * 10} ${h * 10}" style="width:${width ?? w * 55}px"`)
        .replace('class="board-svg"', 'class="board-svg pic-board"')
        .replace('role="img" aria-label="家の盤面"', 'aria-hidden="true"')
        .replace('</svg>', `${text}</svg>`);
}

const at = cellOf;
const WALL = { t: 'wall', d: 0 };
const DAMAGED = { t: 'wall', d: 1 };
const BROKEN = { t: 'broken' };
const CLOSED = { t: 'door', s: 'closed' };

// 印1つだけの小さな絵（render.js の poiSvg）
const poi = (revealed) => `<svg class="pic-poi" viewBox="0 0 6 6" aria-hidden="true">${poiSvg({ id: 0, revealed, treated: false }, 3, 3, 5.4)}</svg>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const one = (cell, opts) => board([cell % 10, Math.floor(cell / 10), 1, 1], { width: 44, ...opts });

const SCENES = {
    // 動く：となりへ1AP、火のマスへは2AP。閉じた扉と壁は通れない
    move: () => row(`${board([1, 1, 3, 2], {
        ff: [[at(1, 2)]],
        fire: { [at(2, 2)]: 2 },
        edges: [[at(1, 1), at(1, 2), CLOSED], [at(1, 3), at(2, 3), WALL]],
        reach: [at(1, 3), at(2, 2)],
        labels: [[at(1, 3), '1AP'], [at(2, 2), '2AP'], [at(1, 1), '扉']]
    })}${caption([
        `毎手番 <b>${AP_PER_TURN}AP</b>（${SAVE_LIMIT}まで持ち越せる）`,
        'となりへ1AP。火のマスへは2AP',
        '閉じた扉は開けて（1AP）から。壁は通れない'
    ])}`),

    // 消火：火 → 煙 → 消える（1AP ずつ）
    extinguish: () => {
        const cell = at(1, 1);
        return row(`<div class="pic-pair">${one(cell, { fire: { [cell]: 2 } })}${arrow}<small>1AP</small>${one(cell, { fire: { [cell]: 1 } })}${arrow}<small>1AP</small>${one(cell)}</div>${caption([
            '消火：火を煙に、煙を消す（自分かとなりのマス）'
        ])}`, 'pic-stack');
    },

    // 壁を壊す：2APでダメージ1、2つで壊れる
    wall: () => {
        const a = at(1, 1);
        const b = at(1, 2);
        const w = (e) => board([1, 1, 2, 1], { edges: [[a, b, e]], width: 80 });
        return row(`<div class="pic-pair">${w(WALL)}${arrow}${w(DAMAGED)}${arrow}${w(BROKEN)}</div>${caption([
            '2APでダメージ1。2つで壊れて通れる',
            `ダメージが合わせて<b>${DAMAGE_LIMIT}</b>で建物が崩れて負け`
        ])}`, 'pic-stack');
    },

    // 要救助者：? に入ると正体がわかる。運ぶと1歩2AP、外へ出たら救出
    carry: () => row(`${board([0, 3, 3, 1], {
        ff: [[at(3, 2), 'p0']],
        pois: [[at(3, 2), true]],
        labels: [[at(3, 1), '2AP'], [at(3, 0), '外']],
        reach: [at(3, 1)]
    })}${caption([
        `${poi(false)} に入る ${arrow} ${poi(true)} 要救助者か、誤報（消える）`,
        '運ぶと1歩2AP。外へ出たら救出'
    ])}`),

    // 火が広がる：ダイスで出たマスに煙を置く
    roll: () => {
        const cell = at(1, 1);
        const line = (before, after, text) => `<div class="pic-line">${one(cell, { fire: { [cell]: before }, roll: cell, width: 36 })}${arrow}${after}<span>${text}</span></div>`;
        return row(`<div class="pic-lines">
            ${line(0, one(cell, { fire: { [cell]: 1 }, width: 36 }), '何もない → 煙')}
            ${line(1, one(cell, { fire: { [cell]: 2 }, width: 36 }), '煙 → 火')}
            ${line(2, '<b class="pic-boom">爆発</b>', '火 → 爆発')}
        </div>${caption([
            '手番の終わりにダイスを振る。点線の枠が出たマス',
            '火のとなりの煙は、そのあと火になる'
        ])}`);
    },

    // 爆発：4方向のとなりを火に、壁にダメージ、閉じた扉は吹き飛ぶ
    explosion: () => {
        const c = at(2, 2);
        return row(`${board([1, 1, 3, 3], {
            fire: { [c]: 2, [at(1, 2)]: 2, [at(2, 1)]: 2, [at(3, 2)]: 2 },
            edges: [[at(2, 1), c, BROKEN], [c, at(2, 3), DAMAGED], [at(1, 2), at(1, 3), WALL], [at(3, 1), at(3, 2), WALL]],
            roll: c
        })}${caption([
            '真ん中で爆発',
            '上・下・左が火に',
            '右の壁にダメージ（×の印）',
            '左の扉は吹き飛んだ'
        ])}`);
    },

    // 勝ちと負け
    end: () => row(caption([
        `<b>勝ち</b>：${poi(true)} 要救助者を<b>${WIN_RESCUED}人</b>救出`,
        `<b>負け</b>：${LOSE_LOST}人を失う・壁のダメージが${DAMAGE_LIMIT}`
    ]), 'pic-plain')
};

export const pic = (name) => SCENES[name]();
