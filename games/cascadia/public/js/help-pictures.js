/**
 * 遊び方の図：盤と同じ部品（地形タイル・動物トークン・自然トークン、art.js）で、小さな場面を描く
 * ui.js の renderHelp の文字列に ${pic('take')} のように入れる（docs/help-pictures.md）
 *   場面：take / place / ng / keystone / wipe / bear / habitat
 */

import { tileSvg, tileOnlySvg, tokenSvg, natureSvg, habitatSwatch, ANIMALS } from './art.js';
import { toPixel } from './hex.js';
import { TILES } from './tiles.js';
import { TABLES } from './scoring.js';

const S = 10;
// 地形と印で、本物のタイルを1枚探す
const find = (habitats, wildlife) => TILES.find(t => !t.starter && t.habitats.join() === habitats.join() && t.wildlife.join() === wildlife.join())
    ?? TILES.find(t => !t.starter && t.habitats.join() === habitats.join());

// 六角の小さなまとまり。items：{ q, r, tile, rot, token, cls }
function hexes(items, px) {
    const pos = items.map(it => ({ ...it, ...toPixel(it.q, it.r, S) }));
    const w = Math.sqrt(3) * S;
    const minX = Math.min(...pos.map(p => p.x)) - w / 2 - 1;
    const maxX = Math.max(...pos.map(p => p.x)) + w / 2 + 1;
    const minY = Math.min(...pos.map(p => p.y)) - S - 1;
    const maxY = Math.max(...pos.map(p => p.y)) + S + 1;
    const body = pos.map(p => tileSvg(p.tile, p.rot ?? 0, p.x, p.y, S, { token: p.token ?? null, cls: p.cls ?? '' })).join('');
    const vw = maxX - minX;
    const vh = maxY - minY;
    return `<svg class="pic-hex" viewBox="${minX.toFixed(1)} ${minY.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}" width="${px}" height="${(px * vh / vw).toFixed(1)}" aria-hidden="true">${body}</svg>`;
}

const panel = (body, cls = '') => `<div class="pic-panel${cls ? ` ${cls}` : ''}">${body}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const token = (animal, px = 18) => tokenSvg(animal, px, 'aria-hidden="true"');
const NG = '<span class="pic-mark ng" aria-label="置けない">✕</span>';
const name = (animal) => ANIMALS[animal].name;

const SCENES = {
    // 手番：場の4組から、タイルとトークンの組を1つ取る
    take: () => {
        const pairs = [
            [find(['forest', 'prairie'], ['bear', 'elk']), 'elk'],
            [find(['river'], ['salmon']), 'hawk'],
            [find(['mountain', 'forest'], ['bear', 'fox']), 'bear'],
            [find(['forest', 'wetland'], ['hawk', 'fox']), 'fox']
        ];
        const body = pairs.map(([tile, animal], i) => `<div class="pic-pair${i === 2 ? ' sel' : ' dim'}">${tileOnlySvg(tile, 0, 38)}${token(animal, 22)}</div>`).join('');
        return `<div class="pic">${panel(body)}${caption(['場の4組から', '<b>タイルとトークンの組</b>を1つ取る'])}</div>`;
    },

    // 置く：タイルは自分の地のとなりに好きな向きで。トークンは印のあるタイルへ
    place: () => {
        const svg = hexes([
            { q: 0, r: 0, tile: find(['forest', 'prairie'], ['elk', 'fox']), rot: 5 },
            { q: 0, r: 1, tile: find(['river'], ['salmon']) },
            { q: 1, r: 0, tile: find(['mountain', 'forest'], ['bear', 'fox']), rot: 2, token: 'bear', cls: 'last' }
        ], 92);
        return `<div class="pic">${panel(svg)}${caption([
            '金の枠：自分の地のとなりに置いた（向きは自由）',
            `${token('bear')}${name('bear')}は、${name('bear')}の印があるタイルへ`
        ])}</div>`;
    },

    // 置けない：印のない動物、もうトークンのあるタイル
    ng: () => `<div class="pic">${panel(`${token('salmon', 26)}${arrow}${tileOnlySvg(find(['forest', 'prairie'], ['bear', 'elk']), 0, 44)}${NG}`)}${caption([
        `印は${name('bear')}と${name('elk')}だけ`,
        `→ ${name('salmon')}は置けない`,
        '置けないトークンは袋へ戻す'
    ])}</div>`,

    // キーストーン：1地形のタイルに動物を置くと、自然トークン
    keystone: () => `<div class="pic">${panel(`${tileOnlySvg(find(['forest'], ['fox']), 0, 44)}${arrow}${tileOnlySvg(find(['forest'], ['fox']), 0, 44, 'fox')}<span class="pic-plus">+</span>${natureSvg(26)}`)}${caption([
        '1地形のタイル（点線の輪）に置くと',
        '自然トークンを1つもらう',
        '残った自然トークンは1つ<b>1点</b>'
    ])}</div>`,

    // 流し直し：4つ同じなら自動、3つ同じなら1回だけ流し直せる
    wipe: () => {
        const row = (list, text) => `<div class="pic-row">${list.map(a => token(a, 24)).join('')}<span class="pic-note">${text}</span></div>`;
        return `<div class="pic">${panel(`${row(['hawk', 'hawk', 'hawk', 'hawk'], '4つ同じ → 自動')}${row(['elk', 'elk', 'elk', 'fox'], '3つ同じ → 選べる')}`, 'pic-col')}${caption(['3つ同じときは、', '手番の初めに1回だけ、その3つを流し直せる'])}</div>`;
    },

    // 動物の点の例：クマ A（ちょうど2頭の群れ）
    bear: () => {
        const svg = hexes([
            { q: 0, r: 0, tile: find(['forest'], ['bear']), token: 'bear' },
            { q: 1, r: 0, tile: find(['forest', 'prairie'], ['bear', 'elk']), rot: 2, token: 'bear' },
            { q: 0, r: 1, tile: find(['river'], ['salmon']), token: 'salmon' }
        ], 92);
        return `<div class="pic">${panel(svg)}${caption([
            `例：${token('bear')}${name('bear')} A（ペア）`,
            `となり合う2頭で1組 → <b>${TABLES.bearA[0]}点</b>`,
            `2組なら${TABLES.bearA[1]}点`
        ])}</div>`;
    },

    // 地形の点：いちばん大きいつながりのタイル数
    habitat: () => {
        const svg = hexes([
            { q: 0, r: 0, tile: find(['forest', 'prairie'], ['elk', 'fox']), rot: 5 },
            { q: 1, r: 0, tile: find(['forest'], ['bear']) },
            { q: 2, r: 0, tile: find(['forest'], ['elk']) },
            { q: 3, r: 0, tile: find(['forest', 'river'], ['bear', 'salmon']), rot: 2 },
            { q: 1, r: 1, tile: find(['river'], ['salmon']) }
        ], 132);
        return `<div class="pic">${panel(svg)}${caption([
            `${habitatSwatch('forest', 16)}森が4枚つながる → <b>4点</b>`,
            'いちばん大きい人にボーナス'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
