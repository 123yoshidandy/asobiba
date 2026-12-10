/**
 * 遊び方の図：盤と同じ部品（board-svg.js の穴・駒の絵）で、盤の一部分や全体の場面を描く
 * 場面の盤は本物の盤（121穴）として組み、隣・飛び越し・動ける先は rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('goal')} の形で入れる（docs/help-pictures.md）
 *   場面：goal / step / jump / chain / camps / win
 */

import { CELLS, CORNERS, SEAT_CORNERS, NEIGHBOR, holeAt, initialBoard, reachFrom } from './rules.js';
import { boardSvg } from './board-svg.js';
import { pegSvg } from './art.js';

const SCALE = 17;   // 図の穴の大きさ（隣どうしの距離 1 あたりの px）
const RED = 0;      // 図の2人の駒の色（陣の番号）：赤と青
const BLUE = 3;
const two = (n) => (n === 1 ? RED : BLUE);

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const who = (color, text) => `<span class="pic-who">${pegSvg(color)}${text}</span>`;
const hole = (row, x) => holeAt(row, x);

// 盤を作る：持ち主 1（赤）・2（青）の穴の並びから
const boardOf = (reds = [], blues = []) => {
    const board = new Int8Array(CELLS);
    reds.forEach(i => { board[i] = 1; });
    blues.forEach(i => { board[i] = 2; });
    return board;
};

// 穴の集まりと、そのまわり（隣）を描く範囲にする
const around = (holes, margin = 1) => {
    const set = new Set(holes);
    for (let k = 0; k < margin; k++) {
        for (const i of [...set]) for (const n of NEIGHBOR[i]) if (n >= 0) set.add(n);
    }
    return set;
};

const view = (board, options) => boardSvg({ board, colorOf: two, scale: SCALE, className: 'pic-board', plate: false, tint: false, ...options });

const SCENES = {
    // 盤全体：2人のとき、赤は上の陣から、むかいの青の陣へ
    goal: () => {
        const board = initialBoard(2);
        return `<div class="pic">${panel(boardSvg({ board, colorOf: two, width: 190, className: 'pic-board', goalCorner: 3, orient: 3, label: '2人で遊ぶときの盤' }))}${caption([
            `${who(RED, '赤')}は、上の陣から<b>下の陣</b>へ`,
            `${who(BLUE, '青')}は、下の陣から<b>上の陣</b>へ`,
            '10個の駒を、先に全部むかいの陣へ移した方が勝ち'
        ])}</div>`;
    },

    // 歩く：隣の空いた穴へ1歩（6方向）。駒のある隣へは進めない
    step: () => {
        const center = hole(8, 12);
        const blocked = NEIGHBOR[center][0];
        const free = NEIGHBOR[center].filter(n => n >= 0 && n !== blocked);
        const board = boardOf([center], [blocked]);
        return `<div class="pic">${panel(view(board, { only: around([center]), goal: free, label: '駒の6つの隣' }))}${caption([
            '点線の輪が、<b>歩いて行ける穴</b>',
            '隣に駒がある方向（右）へは、歩けない'
        ])}</div>`;
    },

    // 飛ぶ：隣の駒を飛び越して、すぐ向こうの空きに着く。飛び越した駒は取らない
    jump: () => {
        const a = hole(8, 10);
        const b = hole(8, 12);
        const c = hole(8, 14);
        const before = boardOf([a], [b]);
        const after = boardOf([c], [b]);
        const only = around([a, b, c]);
        return `<div class="pic">${panel(`<span class="pic-step">${view(before, { only, goal: [c] })}<span class="pic-note">飛ぶ前</span></span>${arrow}<span class="pic-step">${view(after, { only, put: [c] })}<span class="pic-note">飛んだあと</span></span>`)}${caption([
            `${who(RED, '赤')}が、隣の${who(BLUE, '青')}を<b>飛び越して</b>、すぐ向こうの空きへ`,
            '飛び越された駒は、<b>取られずにそのまま</b>残る'
        ])}</div>`;
    },

    // 連続ジャンプ：着いた先から、続けて飛ぶ（途中で止まってもよい）
    chain: () => {
        const path = [hole(10, 6), hole(10, 10), hole(8, 12), hole(8, 16)];
        const helpers = [hole(10, 8), hole(9, 11), hole(8, 14)];
        const board = boardOf([path[0]], helpers);
        // 計算で確かめる：この並びで、道すじの終点まで着ける
        const reach = reachFrom(board, path[0]).find(m => m.to === path.at(-1));
        const route = reach?.path ?? path;
        const only = around(route.concat(helpers), 1);
        const numbers = new Map(route.slice(1).map((i, k) => [i, String(k + 1)]));
        const routes = route.slice(1).map((i, k) => [route[k], i]);
        const finished = boardOf([route.at(-1)], helpers);
        return `<div class="pic">${panel(`<span class="pic-step">${view(board, { only, routes, goal: route.slice(1), numbers, label: '連続ジャンプの道すじ' })}<span class="pic-note">3回飛べる</span></span>${arrow}<span class="pic-step">${view(finished, { only, put: [route.at(-1)] })}<span class="pic-note">1回の番で到着</span></span>`)}${caption([
            '1・2・3の順に、<b>続けて飛ぶ</b>',
            '途中の穴（1・2）で止まってもよい'
        ])}</div>`;
    },

    // 人数と陣
    camps: () => {
        const mini = (n) => {
            const board = initialBoard(n);
            const colors = (owner) => SEAT_CORNERS[n][owner - 1];
            return `<span class="pic-step">${boardSvg({ board, colorOf: colors, width: 92, className: 'pic-board', label: `${n}人で遊ぶときの盤` })}<span class="pic-note">${n}人</span></span>`;
        };
        return `<div class="pic">${panel([2, 3, 4, 6].map(mini).join(''))}${caption([
            '人数ごとに使う陣が決まる',
            '向かい合う陣が、たがいのゴール'
        ])}</div>`;
    },

    // 勝ち：自分の10個がゴールに入ると、陣が金色に光る
    win: () => {
        const goal = CORNERS[3];
        const reds = goal;
        const blues = [...CORNERS[0].slice(0, 6), hole(6, 8), hole(7, 11), hole(8, 14), hole(9, 9)];
        const board = boardOf(reds, blues);
        return `<div class="pic">${panel(boardSvg({ board, colorOf: two, win: goal, orient: 3, width: 190, className: 'pic-board', label: '赤の10個がゴールに入った盤' }))}${caption([
            `${who(RED, '赤')}の10個が、むかいの陣に<b>全部入った</b>`,
            '入った陣が金色に光って、赤の勝ち'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();

