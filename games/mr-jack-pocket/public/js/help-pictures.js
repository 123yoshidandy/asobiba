/**
 * 遊び方の図：盤と同じ部品（districtShape の街区・detectiveShape の刑事・目の印・行動タイル）で、小さな場面を描く
 * ui.js の renderHelp の文字列の中に ${pic('…')} で入れる（docs/help-pictures.md）
 *   場面：board / tokens / move / turn / sight / clear / win
 * 帽子・刑事・アイコンの symbol は、ページの #symbols（ui.js が入れる）を使う
 */

import { districtShape, detectiveShape, actionIcon, icon } from './art.js';
import { TOKENS, ACTION_NAMES, DETECTIVES, HOURGLASSES_TO_WIN, ROUNDS, SUSPECTS } from './data.js';
import { TRACK, spaceCell, UP, RIGHT, DOWN, LEFT } from './board.js';
import { wallOf, visibleSuspects } from './game.js';

// ui.js の tileXY・spaceXY と同じ（盤は 5×5 の格子、1マス 10）
const tileXY = (pos) => ({ x: 10 + (pos % 3) * 10, y: 10 + Math.floor(pos / 3) * 10 });
const spaceXY = (space) => {
    const { row, col } = spaceCell(space);
    return { x: col * 10 + 5, y: row * 10 + 5 };
};

const tile = (suspect, rot, cleared = false) => ({ suspect, rot, cleared });
const SAMPLE = [
    tile('lestrade', DOWN), tile('stealthy', LEFT), tile('bert', UP),
    tile('pizer', RIGHT), tile('smith', UP), tile('lane', DOWN),
    tile('madame', LEFT), tile('goodley', RIGHT), tile('gull', UP)
];
const START = Object.fromEntries(DETECTIVES.map(d => [d.key, d.start]));

// 盤（ui.js の renderBoard と同じ描き方。hints：金の輪の道のマス、view：切り取る viewBox）
function board({ tiles = SAMPLE, detectives = START, hints = [], view = '0 0 50 50', width = 150, eyes = true } = {}) {
    const seen = eyes ? visibleSuspects(tiles, detectives) : new Set();
    let body = '<rect class="track" x="0" y="0" width="50" height="50" rx="3"/>';
    for (let k = 0; k < TRACK; k++) {
        const { x, y } = spaceXY(k);
        body += `<circle class="space" cx="${x}" cy="${y}" r="3.4"/>`;
    }
    tiles.forEach((t, pos) => {
        const { x, y } = tileXY(pos);
        body += districtShape(t, x, y, wallOf(t), { seen: seen.has(t.suspect) && !t.cleared });
        if (seen.has(t.suspect) && !t.cleared) body += `<use class="eye" href="#i-eye" x="${x + 6.6}" y="${y + 0.4}" width="3" height="3"/>`;
    });
    hints.forEach(k => {
        const { x, y } = spaceXY(k);
        body += `<circle class="hint" cx="${x}" cy="${y}" r="3.8"/>`;
    });
    Object.entries(detectives).forEach(([key, space]) => {
        const { x, y } = spaceXY(space);
        body += detectiveShape(key, x, y);
    });
    const [, , w, h] = view.split(' ').map(Number);
    return `<svg class="pic-board" viewBox="${view}" width="${width}" height="${Math.round(width * h / w)}" aria-hidden="true">${body}</svg>`;
}

// 街区の横1列と、左の刑事（目撃の説明用。tiles は左から3枚、刑事は左から右を見る）
function row(tiles, { eyes = [] } = {}) {
    let body = '<rect class="track" x="0" y="-1" width="40" height="12" rx="2"/><circle class="space" cx="5" cy="5" r="3.4"/>';
    tiles.forEach((t, i) => {
        body += districtShape(t, 10 + i * 10, 0, wallOf(t), { seen: eyes.includes(i) });
        if (eyes.includes(i)) body += `<use class="eye" href="#i-eye" x="${16.6 + i * 10}" y="0.4" width="3" height="3"/>`;
    });
    body += detectiveShape('holmes', 5, 5);
    return `<svg class="pic-board" viewBox="0 -1 40 12" width="204" height="61" aria-hidden="true">${body}</svg>`;
}

const token = (action, cls = '') => `<span class="token ${cls}">${actionIcon(action)}<span>${ACTION_NAMES[action]}</span></span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(r => `<div>${r}</div>`).join('')}</div>`;
const labeled = (body, note) => `<div class="pic-labeled">${body}<span class="pic-note">${note}</span></div>`;
const name = (key) => SUSPECTS.find(s => s.key === key).name;

const SCENES = {
    // 盤の見方
    board: () => `<div class="pic">${board()}${caption([
        'まん中の9枚：容疑者（だれか1人がジャック）',
        'まわりの道：刑事3人',
        `${icon('eye')} 今、刑事から見えている人`
    ])}</div>`,

    // 行動タイル4枚。表と裏
    tokens: () => `<div class="pic pic-stack"><div class="pic-tokens">${TOKENS.map(([a, b]) => `<div class="pic-token-pair">${token(a)}${token(b, 'back')}</div>`).join('')}</div>${caption([
        '上が表、下が裏。奇数ラウンドは投げて面を決める',
        '偶数ラウンドは、前のラウンドの4枚を裏返す'
    ])}</div>`,

    // 刑事を時計回りに1〜2マス
    move: () => `<div class="pic">${board({ detectives: { holmes: 1 }, hints: [2, 3], view: '10 0 40 30', width: 148, eyes: false })}${caption([
        `${ACTION_NAMES.holmes}を時計回りに`,
        '1マスか2マス（金の輪）',
        'ジョーカーは、どの刑事でも1マス'
    ])}</div>`,

    // 回転と入れ替え
    turn: () => {
        const one = (t, extra = '') => `<svg class="pic-board" viewBox="-0.5 -0.5 11 11" width="56" height="56" aria-hidden="true">${districtShape(t, 0, 0, wallOf(t))}${extra}</svg>`;
        return `<div class="pic pic-stack"><div class="pic-row">${labeled(one(tile('smith', UP)), '壁が上')}${arrow}${labeled(one(tile('smith', RIGHT)), '回転で右へ')}${caption([`${icon('rotate')} 回転：壁の向きを変える`])}</div>
            <div class="pic-row">${one(tile('madame', LEFT))}${one(tile('bert', DOWN))}${arrow}${one(tile('bert', DOWN))}${one(tile('madame', LEFT))}${caption([`${icon('exchange')} 入れ替え：2枚の場所を交換`])}</div></div>`;
    },

    // 目撃：壁にさえぎられるまで見える
    sight: () => `<div class="pic pic-stack">${labeled(row([tile('pizer', UP), tile('smith', RIGHT), tile('gull', DOWN)], { eyes: [0, 1] }), '奥の壁で止まる：2人が見える')}
        ${labeled(row([tile('pizer', LEFT), tile('smith', UP), tile('gull', DOWN)]), '手前の壁でさえぎられる：だれも見えない')}${caption([
        '刑事から通りをまっすぐ見る',
        `見えた人に ${icon('eye')} がつく`
    ])}</div>`,

    // ラウンドの終わり：ジャックが見えていなければ、見えていた人が無実
    clear: () => `<div class="pic pic-stack"><div class="pic-row">${row([tile('pizer', UP), tile('smith', RIGHT), tile('gull', DOWN)], { eyes: [0, 1] })}</div>
        <div class="pic-row">${arrow}${row([tile('pizer', UP, true), tile('smith', RIGHT, true), tile('gull', DOWN)])}</div>${caption([
        `ジャックが見えていない → 見えていた${name('pizer')}と${name('smith')}は無実（裏返す）`,
        `ジャック側は ${icon('hourglass')} +1`
    ])}</div>`,

    // 勝ち
    win: () => `<div class="pic"><div class="pic-hourglasses">${Array.from({ length: HOURGLASSES_TO_WIN }, () => icon('hourglass')).join('')}</div>${caption([
        `${icon('hourglass')} ${HOURGLASSES_TO_WIN}つでジャック側の勝ち`,
        '残りの容疑者がジャック1人なら刑事側の勝ち',
        `${ROUNDS}ラウンドで決まらなければジャック側`
    ])}</div>`
};

export const pic = (name) => SCENES[name]();
