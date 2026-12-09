/**
 * 遊び方の図：画面と同じ部品（村のタイル・幽霊の札・置き場・僧の駒・ダイス）で、小さな場面を描く（docs/help-pictures.md）
 * 盤は ui.js の renderBoard と同じクラス（cell・tile・slot・ghost・monk-panel）を、小さな格子に組み立てる
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：board / win / arrive / full / move / exorcise / haunter / curse
 */

import { ghostSvg, monkSvg, haunterSvg, tileSvg, effectSvg, dieSvg, curseDieSvg, COLOR_HEX } from './art.js';
import { TILES, GHOSTS, INCARNATIONS, COLOR_NAMES, MAX_QI, HAUNT_LIMIT, BASE_DICE, WHITE, BLACK } from './data.js';
import { CURSE_FACES } from './game.js';

const RED = 0;
const YELLOW = 1;
// ui.js の CURSE_TEXT と同じ
const CURSE_TEXT = { none: '何もなし', qi: '気を失う', tao: '札を失う', haunt: '前のタイルが呪われる', ghost: '幽霊が来る' };

// ui.js の ghostCard と同じ形の幽霊の札（名前は図では短いものを選ぶ）
function ghostCard(g, { haunterOnCard = false, mini = false } = {}) {
    const pips = Array.from({ length: g.res }, () => '<i></i>').join('');
    const fx = [...g.arrive.filter(e => e !== 'haunter' || !haunterOnCard), ...g.yin.filter(e => e !== 'haunt')];
    return `<span class="ghost c${g.color} ${g.incarnation ? 'boss' : ''} ${mini ? 'mini' : ''}">
        ${ghostSvg(g.color, { incarnation: g.incarnation })}
        <span class="g-name">${g.name.replace('魔王の化身・', '魔王・')}</span>
        <span class="g-res">${pips}</span>
        <span class="g-fx">${fx.map(e => `<span class="fx fx-${e}">${effectSvg(e)}</span>`).join('')}${haunterOnCard ? `<span class="fx fx-haunter">${effectSvg('haunter')}</span>` : ''}</span>
    </span>`;
}
// 名前が札の幅に収まる（3文字まで）幽霊を選ぶ
const ghost = (color, test = () => true) => GHOSTS.find(g => g.color === color && !g.incarnation && g.name.length <= 3 && test(g));

// 格子の1マス（r・c は図の格子の行と列。0 から）
const at = (r, c) => `grid-row:${r + 1};grid-column:${c + 1}`;
const tile = (i, r, c, { monk = null, haunted = false, target = false, here = false, haunter = null } = {}) => `<span class="cell tile${haunted ? ' haunted' : ''}${target ? ' target' : ''}${here ? ' here' : ''}" style="${at(r, c)}">
    <span class="t-icon">${tileSvg(TILES[i].key)}</span><span class="t-name">${TILES[i].name}</span>
    <span class="t-monks">${monk !== null ? `<span class="pawn">${monkSvg(monk)}</span>` : ''}</span>
    ${haunter !== null ? `<span class="haunter">${haunterSvg(haunter)}</span>` : ''}
    ${haunted ? '<span class="curse-seal" aria-hidden="true">呪</span>' : ''}
</span>`;
const slot = (board, r, c, g = null, { haunterOnCard = false, selected = false } = {}) => `<span class="cell slot ${g ? 'full' : 'empty'}${selected ? ' selected' : ''}" style="${at(r, c)};--bc:${COLOR_HEX[board]}">${g ? ghostCard(g, { haunterOnCard }) : ''}</span>`;
const monkPanel = (i, qi, r, c, { lost = 0 } = {}) => `<span class="cell monk-panel" style="${at(r, c)};--bc:${COLOR_HEX[i]}">
    <span class="mp-head">${monkSvg(i)}</span>
    <span class="mp-qi">${Array.from({ length: MAX_QI }, (_, k) => `<i class="${k < qi ? 'on' : k < qi + lost ? 'lost' : ''}"></i>`).join('')}</span>
</span>`;
const grid = (cols, rows, body, extra = '') => `<div class="pic-board${extra}" style="grid-template-columns:repeat(${cols}, var(--cell));grid-template-rows:repeat(${rows}, var(--cell))">${body}</div>`;

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const note = (text) => `<span class="pic-note">${text}</span>`;
const item = (body, text) => `<span class="pic-item">${body}${note(text)}</span>`;
const die = (face) => `<span class="pic-die">${dieSvg(face)}</span>`;

const SCENES = {
    // 盤の見方：真ん中の 3×3 が村、まわりが僧のボード（幽霊の置き場）、隅が僧
    board: () => {
        // 盤の左下の 4×4 を切り取る（左は黄のボード、下は赤のボード、左下の隅が赤の僧）
        const cells = TILES.map((t, i) => tile(i, Math.floor(i / 3), 1 + (i % 3), { monk: i === 7 ? RED : null }));
        [0, 1, 2].forEach(k => {
            cells.push(slot(YELLOW, k, 0, k === 1 ? ghost(YELLOW, g => g.res === 1) : null));
            cells.push(slot(RED, 3, 1 + k, k === 0 ? ghost(RED, g => g.res === 2) : null));
        });
        cells.push(monkPanel(RED, MAX_QI, 3, 0));
        return row(`${grid(4, 4, cells.join(''), ' pic-small')}${caption([
            '真ん中の 3×3：<b>村のタイル</b>',
            'まわり：僧のボード（幽霊の置き場。色ごとに3か所）',
            `隅：僧と気（${MAX_QI}つの丸）`
        ])}`, 'pic-wide');
    },

    // 勝ち負け：魔王の化身を祓えば勝ち。呪われたタイルが上限になると負け
    win: () => row(`<div class="pic-line">${ghostCard(GHOSTS.find(g => g.key === INCARNATIONS[0].key), { mini: true })}${arrow}<span>祓えば<b>勝ち</b></span></div>
        <div class="pic-line">${grid(HAUNT_LIMIT, 1, Array.from({ length: HAUNT_LIMIT }, (_, k) => tile(k + 3, 0, k, { haunted: true })).join(''))}${arrow}<span>${HAUNT_LIMIT}枚呪われたら<b>負け</b></span></div>`, 'pic-stack'),

    // 陰の段階：幽霊が来る。色の幽霊はその色のボード、黒い幽霊は手番の僧のボード
    arrive: () => row(`<div class="pic-line">${ghostCard(ghost(RED, g => g.res === 1), { mini: true })}${arrow}${grid(3, 1, slot(RED, 0, 0, ghost(RED, g => g.res === 1)) + slot(RED, 0, 1) + slot(RED, 0, 2))}</div>${caption([
        `${COLOR_NAMES[RED]}の幽霊 ${arrow} ${COLOR_NAMES[RED]}のボードの空き`,
        `${COLOR_NAMES[BLACK]}い幽霊 ${arrow} 手番の僧のボード`
    ])}`, 'pic-stack'),

    // 陰の段階：ボードの3か所が埋まっていれば、気を1つ失う
    full: () => row(`${grid(4, 1, [0, 1, 2].map(k => slot(RED, 0, k, GHOSTS.filter(g => g.color === RED && g.name.length <= 3)[k])).join('') + monkPanel(RED, MAX_QI - 1, 0, 3, { lost: 1 }))}${caption([
        `3か所とも埋まっている ${arrow} <b>気を1つ失う</b>`
    ])}`),

    // 陽の段階：となり（斜めも）へ1歩動ける
    move: () => {
        const from = 3;
        const near = [0, 1, 4, 6, 7];
        return row(`${grid(3, 3, TILES.map((t, i) => tile(i, Math.floor(i / 3), i % 3, { monk: i === from ? RED : null, here: i === from, target: near.includes(i) })).join(''))}${caption([
            '点線のタイルへ1歩（斜めも）',
            `そのあと ${arrow} <b>頼む</b>・<b>除霊</b>・<b>終える</b> から1つ`
        ])}`);
    },

    // 除霊：いるタイルに向いた幽霊を、色の目と白の目で抵抗の数だけそろえる
    exorcise: () => {
        const g = ghost(RED, x => x.res === 2);
        return row(`${grid(1, 2, tile(7, 0, 0, { monk: RED, here: true }) + slot(RED, 1, 0, g, { selected: true }))}${caption([
            `道のダイス${BASE_DICE}つ：${die(RED)}${die(WHITE)}${die(3)}`,
            `${COLOR_NAMES[RED]}＋白（どの色にもなる）＝ 2 ${arrow} 抵抗2を<b>祓える</b>`,
            '向いている幽霊だけ（角のタイルは2体）'
        ])}`);
    },

    // 憑き手：札の上 → 前のタイルへ → 次の陰の段階でタイルを呪う
    haunter: () => {
        const g = ghost(RED, x => x.arrive.includes('haunter'));
        return row(`<div class="pic-line">
            ${item(grid(1, 1, slot(RED, 0, 0, g, { haunterOnCard: true })), '来たとき')}${arrow}
            ${item(grid(1, 1, tile(7, 0, 0, { haunter: RED })), '前のタイル')}${arrow}
            ${item(grid(1, 1, tile(7, 0, 0, { haunted: true })), '呪われる')}
        </div>${caption(['陰の段階ごとに1歩。祓えば止まる'])}`, 'pic-stack');
    },

    // 呪いのダイスの面
    curse: () => {
        const faces = [...new Set(CURSE_FACES)];
        const count = (f) => CURSE_FACES.filter(x => x === f).length;
        return row(`<div class="pic-faces">${faces.map(f => `<span class="pic-face"><span class="pic-die">${curseDieSvg(f)}</span>${note(`${CURSE_TEXT[f]}${count(f) > 1 ? `（${count(f)}面）` : ''}`)}</span>`).join('')}</div>`, 'pic-plain');
    }
};

export const pic = (name) => SCENES[name]();
