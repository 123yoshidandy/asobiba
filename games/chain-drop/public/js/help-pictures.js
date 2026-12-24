/**
 * 遊び方の図：画面と同じ玉の描画（render.js）と、ゲームのルール（game.js）で小さな盤を描く（docs/help-pictures.md）
 *   場面：move（動かす・影） / match（4 個で消える） / chain（連鎖） / garbage（じゃま玉） / finger（指の操作）
 */

import { emptyBoard, index, landing, GROUP, ATTACK_UNIT } from './game.js';
import { COLORS, drawField, drawOrb, text } from './render.js';

export const HELP_NUMBERS = { group: GROUP, unit: ATTACK_UNIT };

// rows は上から下の順の文字列（'.' は空き、数字は色、9 はじゃま玉）
export function boardOf(rows) {
    const board = emptyBoard();
    rows.forEach((line, i) => [...line].forEach((ch, x) => { board[index(x, rows.length - 1 - i)] = ch === '.' ? 0 : Number(ch); }));
    return board;
}

const CELL = 26;
const field = (ctx, x, rows, extra = {}) => drawField(ctx, { x, y: 8, cell: CELL, rows: rows.length, board: boardOf(rows), exit: false, ...extra });

// 連鎖の図の形（縦の 1 が消えると、上の 2 が落ちて横に 4 個そろう）
export const CHAIN_ROWS = ['2.....', '1.....', '1.....', '1.....', '1222..'];

const SCENES = {
    move: {
        rows: 6,
        cap: '玉は <b>2 個 1 組</b>で落ちてきます。点線が落ちる先です。横向きで段差があると、ちぎれて下まで落ちます。',
        draw(ctx) {
            const rows = ['......', '......', '......', '......', '...3..', '1..33.'];
            const cur = { x: 2, y: 4, rot: 1, a: 1, b: 4 };
            field(ctx, 8, rows, { cur, ghost: landing({ board: boardOf(rows), cur }) });
        }
    },
    match: {
        rows: 5,
        cap: `同じ色（模様）が縦か横に <b>${GROUP} 個</b>つながると消えます。斜めはつながりません。`,
        draw(ctx) {
            field(ctx, 8, ['......', '......', '......', '.41.33', '411333'], { popping: [index(3, 0), index(4, 0), index(5, 0), index(4, 1), index(5, 1)] });
        }
    },
    chain: {
        rows: 5,
        cap: '消えた上の玉が落ちて、また 4 個そろうと<b>連鎖</b>です。連鎖するほど点が増えます。',
        draw(ctx) {
            // 左：これから消える形　右：1 回消えて、次の色がそろった形
            drawField(ctx, { x: 4, y: 8, cell: 22, rows: 5, board: boardOf(CHAIN_ROWS), popping: [0, 6, 12, 18], exit: false });
            drawField(ctx, { x: 160, y: 8, cell: 22, rows: 5, board: boardOf(['......', '......', '......', '......', '2222..']), popping: [0, 1, 2, 3], exit: false });
            text(ctx, '→', 148, 63, { size: 18, color: COLORS.gold });
            text(ctx, '2 連鎖！', 226, 40, { size: 16, color: COLORS.gold });
        }
    },
    garbage: {
        rows: 5,
        cap: `対戦では、<b>${ATTACK_UNIT} 点ごとに 1 個</b>、灰色の<b>じゃま玉</b>を相手へ送ります。となりで玉が消えると、一緒に消えます。`,
        draw(ctx) {
            field(ctx, 8, ['......', '999999', '.9939.', '133314', '214142']);
            drawOrb(ctx, 9, 196, 40, 30);
            text(ctx, '×18', 232, 40, { size: 18, color: COLORS.gold });
            text(ctx, '予告', 210, 70, { size: 12, color: COLORS.muted });
        }
    },
    finger: {
        rows: 5,
        cap: '盤の上で、<b>左右になぞる</b>と移動、<b>タップ</b>で回転、<b>下へなぞる</b>と速く落ち、<b>下へはじく</b>と一気に落ちます。',
        draw(ctx) {
            const rows = ['......', '......', '......', '......', '......'];
            field(ctx, 8, rows, { cur: { x: 2, y: 3, rot: 0, a: 2, b: 3 } });
            text(ctx, '◀　▶', 73, 70, { size: 18, color: COLORS.gold });
            text(ctx, '▼', 73, 118, { size: 20, color: COLORS.gold });
            text(ctx, 'タップで回す', 230, 40, { size: 13 });
            text(ctx, '下へはじくと', 230, 82, { size: 13 });
            text(ctx, '一気に落ちる', 230, 100, { size: 13 });
        }
    }
};

export const SCENE_NAMES = Object.keys(SCENES);

export const sceneSize = (name) => ({ w: name === 'move' || name === 'match' ? 172 : 290, h: SCENES[name].rows * (name === 'chain' ? 22 : CELL) + 16 });

export function sceneHtml(name) {
    const { w, h } = sceneSize(name);
    return `<span class="pic-panel"><canvas class="pic-canvas" data-scene="${name}" width="${w * 2}" height="${h * 2}" style="width:${w}px;aspect-ratio:${w}/${h}" aria-hidden="true"></canvas></span><span class="pic-cap">${SCENES[name].cap}</span>`;
}

export function drawScene(name, ctx) {
    const { w, h } = sceneSize(name);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, w, h);
    SCENES[name].draw(ctx);
}

export function renderHelpPictures(root) {
    for (const el of root.querySelectorAll('[data-pic]')) {
        const name = el.dataset.pic;
        if (!SCENES[name]) continue;
        el.classList.add('pic');
        el.innerHTML = sceneHtml(name);
        const ctx = el.querySelector('canvas').getContext('2d');
        if (!ctx) continue;
        ctx.scale(2, 2);
        drawScene(name, ctx);
    }
    for (const el of root.querySelectorAll('[data-num]')) el.textContent = HELP_NUMBERS[el.dataset.num];
}
