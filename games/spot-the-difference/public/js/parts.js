/**
 * 絵の部品（SVG の文字列。DOM に依存しない）
 * どの部品も、左上を 0,0 とした w×h の箱の中に描く
 *   color：主な色（色の違いはここを変える。tint: false は色の面が小さいので、色の違いを作らない）  count：数えられる飾りの数（[最小, 最大]）  directional：左右を反転すると見て分かる
 */

export const LINE = '#2b2320';

// 主な色。明るさ（luma）も離れた組だけを「色の違い」に使う（色の見え方が違っても分かるように）
export const PALETTE = ['#d8382f', '#f6d13a', '#2f5fc4', '#3d9b4a', '#f4f1ea', '#6b3fa0', '#ee8a2b', '#f59ac0', '#22336b', '#8fd0ee', '#8a5a32', '#33302e'];
export function luma(hex) {
    const n = parseInt(hex.slice(1), 16);
    return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
}

// 本体の色に沈まない飾りの色を選ぶ
const contrast = (main, dark, light) => (luma(main) > 150 ? dark : light);

const attr = (fill, width = 2) => `fill="${fill}" stroke="${LINE}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"`;
const rect = (x, y, w, h, fill, r = 2) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" ${attr(fill)}/>`;
const circle = (x, y, r, fill, width = 2) => `<circle cx="${x}" cy="${y}" r="${r}" ${attr(fill, width)}/>`;
const ellipse = (x, y, rx, ry, fill) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" ${attr(fill)}/>`;
const path = (d, fill, width = 2) => `<path d="${d}" ${attr(fill, width)}/>`;
const line = (d, width = 3) => `<path d="${d}" fill="none" stroke="${LINE}" stroke-width="${width}" stroke-linecap="round"/>`;
const repeat = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join('');

export const PARTS = {
    // ---- 空 ----
    sun: {
        zone: 'sky', w: 48, h: 48, count: [4, 7],
        draw: (c, n) => repeat(n, i => {
            const a = i / n * Math.PI * 2;
            return line(`M${24 + Math.cos(a) * 16} ${24 + Math.sin(a) * 16}L${24 + Math.cos(a) * 23} ${24 + Math.sin(a) * 23}`, 4);
        }) + circle(24, 24, 12, c)
    },
    cloud: { zone: 'sky', w: 62, h: 34, draw: (c) => path('M12 32C0 32 0 17 13 17C13 4 33 -2 39 12C50 7 62 15 57 24C64 33 52 32 48 32Z', c) },
    bird: { zone: 'sky', w: 40, h: 28, directional: true, draw: (c) => path('M2 8L14 13C18 6 28 6 31 12L39 14L31 17C28 27 12 27 9 17Z', c) + path('M15 15L22 2L27 15Z', c) + circle(28, 12, 1.5, LINE, 1) },
    balloons: {
        zone: 'sky', w: 54, h: 52, count: [1, 3],
        draw: (c, n) => repeat(n, i => line(`M${11 + i * 16} 26L27 50`, 1.5) + ellipse(11 + i * 16, 16 - (i % 2) * 4, 8.5, 11, c))
    },
    kite: { zone: 'sky', w: 46, h: 52, directional: true, draw: (c) => path('M16 2L30 18L16 36L2 18Z', c) + line('M16 2V36M2 18H30', 1.5) + line('M16 36C24 44 30 36 36 46L44 50', 2) },
    airplane: { zone: 'sky', w: 62, h: 34, directional: true, draw: (c) => path('M4 4L14 14H46C62 14 62 24 46 24H10Z', c) + path('M26 22L18 33H28L40 22Z', c) + circle(46, 18, 2.5, '#f4f1ea', 1.5) },
    hotair: { zone: 'sky', w: 40, h: 54, draw: (c) => path('M20 2C45 2 40 30 26 38H14C0 30 -5 2 20 2Z', c) + line('M15 38L17 46M25 38L23 46', 1.5) + rect(14, 45, 12, 8, '#8a5a32') },
    butterfly: { zone: 'sky', w: 38, h: 32, draw: (c) => ellipse(10, 11, 8, 9, c) + ellipse(28, 11, 8, 9, c) + ellipse(11, 23, 7, 7, c) + ellipse(27, 23, 7, 7, c) + rect(17, 6, 4, 22, '#33302e') },
    helicopter: { zone: 'sky', w: 58, h: 36, directional: true, draw: (c) => line('M20 4H54M37 4V12', 3) + path('M2 12H10L16 20H26V14C36 8 56 10 56 22C56 30 46 30 36 30H28L14 24H6Z', c) + circle(46, 19, 5, '#8fd0ee') + line('M30 34H50', 3) },

    // ---- 地面 ----
    tree: {
        zone: 'ground', w: 54, h: 70, count: [2, 5],
        draw: (c, n) => rect(22, 42, 11, 27, '#8a5a32') + path('M13 48C-4 44 0 22 11 20C10 0 44 -4 44 18C58 24 56 48 40 48Z', c)
            + repeat(n, i => circle(...[[17, 34], [34, 16], [40, 35], [21, 15], [28, 31]][i], 6, contrast(c, '#d8382f', '#f6d13a')))
    },
    pine: { zone: 'ground', w: 42, h: 64, draw: (c) => rect(17, 50, 8, 13, '#8a5a32') + path('M21 2L36 22H29L40 38H31L41 52H1L11 38H2L13 22H6Z', c) },
    house: {
        zone: 'ground', w: 66, h: 62, count: [1, 3], directional: true,
        draw: (c, n) => rect(44, 8, 9, 18, '#8a5a32') + rect(7, 28, 52, 33, c) + path('M2 29L33 3L64 29Z', '#8a5a32')
            + repeat(n, i => rect(11 + i * 16, 36, 12, 12, contrast(c, '#22336b', '#8fd0ee')))
    },
    car: { zone: 'ground', w: 70, h: 38, directional: true, draw: (c) => path('M3 28V18H12L22 5H44L52 18H64C68 18 68 22 68 28Z', c) + path('M25 9H36V18H18Z', '#8fd0ee') + circle(64, 22, 2.5, '#f6d13a', 1.5) + circle(17, 29, 7.5, '#33302e') + circle(53, 29, 7.5, '#33302e') },
    dog: { zone: 'ground', w: 56, h: 42, directional: true, draw: (c) => line('M8 20L2 8', 5) + rect(14, 30, 5, 11, c) + rect(32, 30, 5, 11, c) + ellipse(23, 26, 17, 10, c) + circle(41, 16, 11, c) + ellipse(36, 13, 4, 9, '#8a5a32') + circle(45, 13, 1.5, LINE, 1) + circle(52, 19, 2.5, LINE, 1) },
    cat: { zone: 'ground', w: 46, h: 46, directional: true, draw: (c) => `<path d="M9 36C-2 32 2 18 8 14" fill="none" stroke="${LINE}" stroke-width="7" stroke-linecap="round"/><path d="M9 36C-2 32 2 18 8 14" fill="none" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/>` + ellipse(19, 33, 12, 11, c) + path('M22 17L23 2L31 9L39 2L42 17C44 30 22 30 22 17Z', c) + circle(28, 16, 1.6, LINE, 1) + circle(37, 16, 1.6, LINE, 1) },
    rabbit: { zone: 'ground', w: 38, h: 50, directional: true, draw: (c) => ellipse(20, 11, 4, 10, c) + ellipse(30, 13, 4, 10, c) + ellipse(17, 37, 13, 12, c) + circle(26, 26, 10, c) + circle(5, 39, 4.5, '#f4f1ea') + circle(30, 23, 1.6, LINE, 1) },
    duck: { zone: 'ground', w: 46, h: 36, directional: true, draw: (c) => path('M2 14C8 18 14 18 22 18C22 2 40 2 40 14L45 17L39 20C44 36 8 38 2 14Z', c) + path('M39 13L46 15L39 19Z', '#ee8a2b') + circle(33, 11, 1.6, LINE, 1) },
    flower: {
        zone: 'ground', w: 52, h: 42, count: [1, 3],
        draw: (c, n) => repeat(n, i => {
            const x = 10 + i * 16;
            return line(`M${x} 16V34`, 3) + repeat(5, k => circle(x + Math.cos(k * 1.256) * 6, 12 + Math.sin(k * 1.256) * 6, 4, c, 1.5)) + circle(x, 12, 3.5, '#f6d13a', 1.5);
        }) + path('M6 30H46L42 41H10Z', '#8a5a32')
    },
    mushroom: {
        zone: 'ground', w: 46, h: 40, count: [1, 4],
        draw: (c, n) => rect(16, 20, 14, 19, '#f4f1ea', 5) + path('M2 24C2 -5 44 -5 44 24Z', c)
            + repeat(n, i => circle(...[[13, 16], [30, 11], [35, 19], [22, 18]][i], 4, contrast(c, '#33302e', '#f4f1ea'), 1.5))
    },
    fence: {
        zone: 'ground', w: 64, h: 34, count: [3, 5],
        draw: (c, n) => rect(1, 12, 62, 5, c, 1) + rect(1, 23, 62, 5, c, 1) + repeat(n, i => path(`M${3 + i * 12.5} 33V8L${7 + i * 12.5} 2L${11 + i * 12.5} 8V33Z`, c))
    },
    pond: {
        zone: 'ground', w: 68, h: 36, count: [1, 3],
        draw: (c, n) => ellipse(34, 18, 32, 16, c) + repeat(n, i => {
            const [x, y] = [[18, 13], [40, 24], [46, 11]][i];
            return path(`M${x} ${y}C${x + 4} ${y - 6} ${x + 11} ${y - 4} ${x + 13} ${y}C${x + 11} ${y + 4} ${x + 4} ${y + 6} ${x} ${y}L${x - 5} ${y - 4}V${y + 4}Z`, '#ee8a2b', 1.5);
        })
    },
    snowman: {
        zone: 'ground', w: 38, h: 54, count: [1, 3], tint: false,
        draw: (c, n) => circle(19, 37, 16, '#f4f1ea') + circle(19, 17, 11, '#f4f1ea') + rect(10, 1, 18, 9, c, 2) + repeat(n, i => circle(19, 29 + i * 9, 4, LINE, 1)) + circle(15, 15, 1.5, LINE, 1) + circle(23, 15, 1.5, LINE, 1)
    },
    mailbox: { zone: 'ground', w: 40, h: 48, directional: true, draw: (c) => rect(13, 28, 6, 19, '#8a5a32') + path('M3 30V15C3 2 27 2 27 15V30Z', c) + line('M9 15H21', 2.5) + line('M28 22V6', 3) + rect(28, 4, 11, 9, '#f6d13a', 1) },
    flag: { zone: 'ground', w: 36, h: 62, directional: true, draw: (c) => line('M5 4V60', 3.5) + path('M7 5L34 14L7 26Z', c) + circle(5, 4, 3, '#f6d13a', 1.5) },
    bicycle: { zone: 'ground', w: 60, h: 40, directional: true, tint: false, draw: (c) => circle(13, 28, 11, 'none', 3) + circle(46, 28, 11, 'none', 3) + `<path d="M13 28L23 13H42L46 28M23 13L30 28L42 13L40 7M13 28H30" fill="none" stroke="${c}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>` + line('M18 11H28M40 7H46', 3) + rect(46, 9, 10, 8, '#8a5a32', 1) },
    tent: { zone: 'ground', w: 60, h: 44, draw: (c) => path('M2 42L30 4L58 42Z', c) + path('M30 16L19 42H41Z', '#33302e') + line('M30 4V1', 2) },
    ball: { zone: 'ground', w: 30, h: 30, draw: (c) => circle(15, 15, 13.5, c) + line('M3 9C12 14 18 14 27 9M3 21C12 16 18 16 27 21', 2) },
    lamp: { zone: 'ground', w: 26, h: 62, tint: false, draw: (c) => line('M13 22V58M6 60H20', 4) + path('M5 6H21L19 22H7Z', c) + path('M3 7L13 1L23 7Z', '#33302e') },
    bench: { zone: 'ground', w: 56, h: 34, draw: (c) => line('M8 18V33M48 18V33M10 4V18M46 4V18', 3.5) + rect(2, 3, 52, 8, c) + rect(2, 17, 52, 7, c) },
    rock: { zone: 'ground', w: 46, h: 30, draw: (c) => path('M2 28L8 13L18 4L32 6L42 17L44 28Z', c) + line('M18 4L22 16L16 22', 1.5) },
    person: { zone: 'ground', w: 30, h: 58, draw: (c) => line('M11 40V56M19 40V56M6 24L1 36M24 24L29 36', 4) + path('M9 20H21L25 42H5Z', c) + circle(15, 11, 9, '#f2c7a0') + path('M6 9C8 -1 22 -1 24 9C18 5 12 5 6 9Z', '#8a5a32', 1.5) + circle(12, 12, 1.2, LINE, 1) + circle(18, 12, 1.2, LINE, 1) },
    windmill: { zone: 'ground', w: 52, h: 70, draw: (c) => path('M19 68L23 28H31L35 68Z', '#f4f1ea') + path('M27 26L14 2L26 4Z', c) + path('M27 26L51 13L49 25Z', c) + path('M27 26L40 50L28 48Z', c) + path('M27 26L3 39L5 27Z', c) + circle(27, 26, 4, '#f6d13a') }
};

export const KINDS = Object.keys(PARTS);
