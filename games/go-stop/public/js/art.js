/**
 * 花札の絵（すべて自作の SVG）。双ピ（カス2枚分）の札には、右上に「双」を付ける
 * 48枚の絵は symbol としてページに一度だけ入れ、use で使い回す（1枚の絵は 60×96）
 * - 月ごとの花を下地に描き、光・タネの札には生き物や道具を重ねる
 * - 左上に月の数字。右上に、光は金の丸に「光」、タネは緑の角丸に「種」
 * - 短冊は、赤短に「赤」、青短に「青」の文字。青短は下の端を切り込みにして、形でも見分けられるようにする
 */

import { CARDS, MONTH_NAMES, KIND_NAMES } from './cards.js';

const INK = '#2a2320';
const RED = '#c8372d';
const GREEN = '#3d7a3a';
const DEEP = '#24552a';
const GOLD = '#e8b830';
const PURPLE = '#6b4a9c';
const BLUE = '#3b55a8';
const PINK = '#f2a7b8';
const BROWN = '#6b4426';

// 5弁の花（梅・桜）
const flower = (x, y, r, fill, core = GOLD) => `<g transform="translate(${x} ${y})">${[0, 72, 144, 216, 288].map(a => `<circle r="${r * 0.56}" cy="${-r * 0.56}" transform="rotate(${a})" fill="${fill}" stroke="${INK}" stroke-width=".5"/>`).join('')}<circle r="${r * 0.3}" fill="${core}"/></g>`;
const leaf = (x, y, rx, ry, rot, fill = GREEN) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(${rot} ${x} ${y})" fill="${fill}" stroke="${INK}" stroke-width=".5"/>`;
// 小鳥（右向き）。色を変えて、鶯・不如帰・燕に使う
const bird = (x, y, s, body, belly, extra = '') => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-12 3 L-20 -2 L-18 6Z" fill="${body}" stroke="${INK}" stroke-width=".6"/><ellipse rx="10" ry="6.5" fill="${body}" stroke="${INK}" stroke-width=".7"/><path d="M-6 3 Q0 8 8 2 Q2 5 -6 3Z" fill="${belly}"/><circle cx="9" cy="-4" r="4.6" fill="${body}" stroke="${INK}" stroke-width=".7"/><path d="M13 -5 L19 -3.5 L13 -2Z" fill="${GOLD}" stroke="${INK}" stroke-width=".4"/><circle cx="10" cy="-5" r="1" fill="${INK}"/>${extra}</g>`;
// 飛ぶ鳥（雁）
const goose = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-11 -5 Q-4 -8 0 -1 Q5 -8 11 -4 Q5 -4 1 3 L7 5 L0 5 Q-4 -3 -11 -5Z" fill="#a5542e" stroke="${INK}" stroke-width=".7"/><circle cx="8" cy="5" r="1.6" fill="${INK}"/></g>`;
const butterfly = (x, y, s, c1, c2, rot = 0) => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><ellipse cx="-6" cy="-4" rx="6" ry="5" fill="${c1}" stroke="${INK}" stroke-width=".6"/><ellipse cx="6" cy="-4" rx="6" ry="5" fill="${c1}" stroke="${INK}" stroke-width=".6"/><ellipse cx="-4.5" cy="4" rx="4" ry="3.5" fill="${c2}" stroke="${INK}" stroke-width=".6"/><ellipse cx="4.5" cy="4" rx="4" ry="3.5" fill="${c2}" stroke="${INK}" stroke-width=".6"/><path d="M0 -6V6M0 -6l-3 -5M0 -6l3 -5" stroke="${INK}" stroke-width="1.2" fill="none"/></g>`;

// ---- 月ごとの花（full：カスや短冊の札では全体に、光・タネの札では控えめに） ----

const PLANTS = {
    // 松：濃い緑の山形に、松葉の筋
    1: (full) => {
        const dome = (cx, r, base = 97) => `<path d="M${cx - r} ${base} A${r} ${r * 1.15} 0 0 1 ${cx + r} ${base}Z" fill="${DEEP}" stroke="${INK}" stroke-width=".8"/>${[-60, -30, 0, 30, 60].map(a => `<path d="M${cx} ${base - 2}L${cx + Math.sin(a * Math.PI / 180) * r * 0.9} ${base - 2 - Math.cos(a * Math.PI / 180) * r}" stroke="#8fbf7a" stroke-width=".9"/>`).join('')}`;
        return full ? dome(14, 16) + dome(44, 18) + dome(28, 26, 99) + `<path d="M28 62V40M20 48l8 -8 8 8" stroke="${DEEP}" stroke-width="3" fill="none"/>` : dome(12, 13) + dome(46, 15) + dome(29, 19, 99);
    },
    // 梅：茶の枝に赤い花
    2: (full) => `<path d="M6 96Q16 74 30 66T54 ${full ? 26 : 50}" stroke="${BROWN}" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M26 69Q24 56 14 ${full ? 44 : 58}" stroke="${BROWN}" stroke-width="2.5" fill="none"/>${flower(14, 84, 8, RED)}${flower(40, 62, 8, RED)}${full ? flower(14, 42, 8, RED) + flower(50, 32, 7, RED) + flower(30, 50, 6, '#fff') : flower(52, 80, 7, RED)}`,
    // 桜：桃色の花が重なる
    3: (full) => {
        const spots = full ? [[12, 30], [30, 22], [48, 32], [20, 48], [42, 50], [10, 68], [30, 66], [50, 70], [20, 86], [42, 86]] : [[10, 26], [28, 30], [48, 28], [18, 42], [40, 43]];
        return (full ? `<path d="M30 96V20" stroke="${BROWN}" stroke-width="3"/>` : '') + spots.map(([x, y]) => flower(x, y, 9.5, PINK, RED)).join('');
    },
    // 藤：上のつるから、紫の房が下がる
    4: (full) => {
        const bunch = (x, y, n) => Array.from({ length: n }, (_, i) => `<ellipse cx="${x - 2.6}" cy="${y + i * 6}" rx="${3.2 - i * 0.2}" ry="2.6" fill="${PURPLE}" stroke="${INK}" stroke-width=".4"/><ellipse cx="${x + 2.6}" cy="${y + i * 6 + 2}" rx="${3.2 - i * 0.2}" ry="2.6" fill="#8d6cc0" stroke="${INK}" stroke-width=".4"/>`).join('');
        return `<path d="M0 ${full ? 14 : 56}Q30 ${full ? 26 : 66} 60 ${full ? 12 : 54}" stroke="${BROWN}" stroke-width="2.4" fill="none"/>${full ? leaf(40, 15, 7, 3.4, -20) + leaf(22, 19, 7, 3.4, 20) + bunch(14, 26, 9) + bunch(31, 30, 10) + bunch(48, 24, 8) : leaf(30, 61, 6, 3, 0) + bunch(12, 64, 5) + bunch(30, 70, 4) + bunch(48, 63, 5)}`;
    },
    // 菖蒲：細長い葉と、紫の花
    5: (full) => {
        const iris = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 4V30" stroke="${GREEN}" stroke-width="2.4"/><ellipse cx="-7" cy="3" rx="7" ry="4" transform="rotate(25 -7 3)" fill="${PURPLE}" stroke="${INK}" stroke-width=".5"/><ellipse cx="7" cy="3" rx="7" ry="4" transform="rotate(-25 7 3)" fill="${PURPLE}" stroke="${INK}" stroke-width=".5"/><ellipse cy="-5" rx="4.2" ry="8" fill="${BLUE}" stroke="${INK}" stroke-width=".5"/><path d="M0 -2V5" stroke="${GOLD}" stroke-width="2"/></g>`;
        const blade = (x, top, lean) => `<path d="M${x - 3} 97Q${x + lean} ${(97 + top) / 2} ${x + lean * 2} ${top}Q${x + lean + 3} ${(97 + top) / 2} ${x + 3} 97Z" fill="${GREEN}" stroke="${INK}" stroke-width=".5"/>`;
        return full ? blade(10, 40, -2) + blade(22, 28, 1) + blade(40, 34, -1) + blade(52, 46, 2) + iris(31, 26, 1.1) + iris(14, 56, .9) + iris(48, 60, .9) : blade(8, 54, -2) + blade(50, 50, 2) + blade(30, 60, 0) + iris(18, 46, .8) + iris(44, 40, .8);
    },
    // 牡丹：大きな赤い花と葉
    6: (full) => {
        const peony = (x, y, r) => `<g transform="translate(${x} ${y})"><circle r="${r}" fill="${RED}" stroke="${INK}" stroke-width=".7"/>${[0, 60, 120, 180, 240, 300].map(a => `<circle r="${r * 0.42}" cy="${-r * 0.55}" transform="rotate(${a})" fill="#e2665a" stroke="${INK}" stroke-width=".4"/>`).join('')}<circle r="${r * 0.3}" fill="${GOLD}" stroke="${INK}" stroke-width=".4"/></g>`;
        return full ? leaf(14, 78, 11, 6, -25) + leaf(46, 80, 11, 6, 25) + leaf(40, 30, 9, 5, 30) + peony(22, 40, 14) + peony(38, 68, 15) : leaf(10, 88, 9, 5, -20) + leaf(50, 88, 9, 5, 20) + peony(30, 80, 13);
    },
    // 萩：しなる細い茎に、赤と緑の小さな葉
    7: (full) => {
        const stem = (d, pts) => `<path d="${d}" stroke="${GREEN}" stroke-width="1.6" fill="none"/>${pts.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="2.7" fill="${i % 2 ? '#d9584c' : GREEN}" stroke="${INK}" stroke-width=".4"/>`).join('')}`;
        const low = stem('M4 96Q14 70 36 62', [[8, 84], [13, 76], [20, 69], [28, 65], [36, 62]]) + stem('M26 96Q38 78 58 74', [[31, 89], [38, 82], [46, 78], [54, 75]]);
        return full ? low + stem('M10 96Q10 50 34 26', [[10, 62], [13, 50], [19, 40], [26, 32], [34, 26]]) + stem('M30 60Q44 44 56 20', [[38, 51], [45, 42], [50, 32], [55, 22]]) : low;
    },
    // 芒：黒い山。月の札は赤い空
    8: (full) => `<path d="M-2 97V${full ? 58 : 66}Q30 ${full ? 26 : 44} 62 ${full ? 58 : 66}V97Z" fill="${INK}"/>${[8, 16, 24, 32, 40, 48, 54].map((x, i) => `<path d="M${x} 96Q${x + (i % 2 ? 3 : -3)} ${full ? 70 : 78} ${x + (i % 2 ? -2 : 2)} ${full ? 56 - (i % 3) * 3 : 68}" stroke="#d9d2c0" stroke-width=".9" fill="none"/>`).join('')}`,
    // 菊：黄色い花びらが放射に並ぶ
    9: (full) => {
        const mum = (x, y, r) => `<g transform="translate(${x} ${y})">${Array.from({ length: 12 }, (_, i) => `<ellipse cy="${-r * 0.6}" rx="${r * 0.2}" ry="${r * 0.42}" transform="rotate(${i * 30})" fill="${GOLD}" stroke="${INK}" stroke-width=".4"/>`).join('')}<circle r="${r * 0.26}" fill="#d98a1e" stroke="${INK}" stroke-width=".4"/></g>`;
        return full ? leaf(14, 82, 10, 5.5, -30) + leaf(46, 84, 10, 5.5, 30) + leaf(46, 44, 8, 4.5, 40) + `<path d="M24 96V50M38 96V74" stroke="${GREEN}" stroke-width="2"/>` + mum(24, 38, 15) + mum(40, 68, 13) : leaf(8, 88, 8, 4.5, -25) + leaf(52, 90, 8, 4.5, 25) + mum(16, 76, 11) + mum(44, 80, 12);
    },
    // 紅葉：赤と橙の、5つに裂けた葉
    10: (full) => {
        const maple = (x, y, s, fill, rot = 0) => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})">${[-80, -40, 0, 40, 80].map(a => `<path d="M0 2L-2.6 -5L0 -13L2.6 -5Z" transform="rotate(${a})" fill="${fill}" stroke="${INK}" stroke-width=".4"/>`).join('')}<path d="M0 2V8" stroke="${BROWN}" stroke-width="1"/></g>`;
        const low = maple(12, 84, 1.05, RED, -20) + maple(32, 78, 1.1, '#e07a2a', 10) + maple(50, 86, 1, RED, 25);
        return full ? `<path d="M8 96Q24 60 52 22" stroke="${BROWN}" stroke-width="2.6" fill="none"/>` + low + maple(16, 56, 1.1, '#e07a2a', -30) + maple(38, 50, 1.15, RED, 15) + maple(24, 30, 1.05, RED, -10) + maple(48, 26, 1.05, '#e07a2a', 30) : low;
    },
    // 柳：上から垂れる緑の枝
    11: (full) => [6, 16, 26, 36, 46, 55].map((x, i) => `<path d="M${x} -1Q${x + (i % 2 ? 5 : -4)} ${full ? 40 : 14} ${x + (i % 2 ? -3 : 3)} ${full ? 84 - (i % 3) * 10 : 30 - (i % 3) * 4}" stroke="${GREEN}" stroke-width="2.6" stroke-dasharray="3.2 1.6" fill="none"/>`).join(''),
    // 桐：大きな葉の上に、紫の花の穂
    12: (full) => {
        const spike = (x, y, n) => `<path d="M${x} ${y + n * 6}V${y}" stroke="${BROWN}" stroke-width="1.4"/>${Array.from({ length: n }, (_, i) => `<circle cx="${x + (i % 2 ? 3 : -3)}" cy="${y + i * 5.5}" r="3" fill="${i % 3 ? PURPLE : '#9a7fd0'}" stroke="${INK}" stroke-width=".4"/>`).join('')}`;
        const leaves = (y) => leaf(13, y + 4, 12, 7.5, -18, DEEP) + leaf(47, y + 4, 12, 7.5, 18, DEEP) + leaf(30, y, 12, 8.5, 0, GREEN);
        return full ? spike(16, 34, 6) + spike(30, 22, 8) + spike(44, 34, 6) + leaves(80) : spike(18, 66, 3) + spike(42, 66, 3) + leaves(84);
    }
};

// ---- 光とタネの札に重ねる絵 ----

const SUBJECTS = {
    // 鶴と赤い日
    crane: () => `<circle cx="31" cy="20" r="10" fill="${RED}"/><path d="M12 58Q4 50 7 66Q13 68 19 62Z" fill="${INK}"/><ellipse cx="27" cy="60" rx="14" ry="9" fill="#fff" stroke="${INK}" stroke-width=".8"/><path d="M36 54Q46 44 38 32" stroke="${INK}" stroke-width="5.4" fill="none" stroke-linecap="round"/><path d="M36 54Q46 44 38 32" stroke="#fff" stroke-width="3.6" fill="none" stroke-linecap="round"/><circle cx="38" cy="31" r="4" fill="#fff" stroke="${INK}" stroke-width=".8"/><path d="M35 28.5Q38 26 41 28.5Z" fill="${RED}"/><path d="M42 30L51 31.5L42 33.5Z" fill="${GOLD}" stroke="${INK}" stroke-width=".4"/><circle cx="39.5" cy="31" r=".9" fill="${INK}"/><path d="M24 68V80M31 68V80" stroke="${INK}" stroke-width="1.2"/>`,
    warbler: () => bird(30, 34, 1.25, '#9aa832', '#f0e6a0'),
    // 幕：桜の下に張った幕
    curtain: () => `<path d="M0 52H60V84Q52.5 91 45 84Q37.5 91 30 84Q22.5 91 15 84Q7.5 91 0 84Z" fill="${RED}" stroke="${INK}" stroke-width=".8"/><path d="M0 58H60V63H0Z" fill="#fff"/><path d="M0 68H60V76H0Z" fill="${PURPLE}"/><path d="M0 52H60" stroke="${INK}" stroke-width="2"/>`,
    cuckoo: () => `<path d="M40 18A11 11 0 1 0 50 34A9 9 0 1 1 40 18Z" fill="${RED}"/>${bird(26, 36, 1.2, '#7d6a58', '#e6dccb', `<path d="M-4 -4L-12 -16L4 -6Z" fill="#5d4d40" stroke="${INK}" stroke-width=".6"/>`)}`,
    // 八橋：折れ曲がった板の橋
    bridge: () => `<g fill="#d0a650" stroke="${INK}" stroke-width=".8"><path d="M2 84L26 76L30 82L6 90Z"/><path d="M24 72L48 80L46 86L22 78Z"/><path d="M38 86L58 80L60 86L40 92Z"/></g><path d="M14 80V94M36 76V92M50 84V96" stroke="${BROWN}" stroke-width="2.2"/>`,
    butterfly: () => butterfly(18, 30, 1.15, GOLD, '#e07a2a', -15) + butterfly(43, 46, 1, '#8fb8e8', BLUE, 20),
    // 猪
    boar: () => `<path d="M16 46V58M24 48V58M38 48V58M45 46V57" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><ellipse cx="29" cy="40" rx="18" ry="11" fill="#7a5a3c" stroke="${INK}" stroke-width=".8"/><path d="M41 33Q52 32 56 42Q50 48 42 46Z" fill="#7a5a3c" stroke="${INK}" stroke-width=".8"/><path d="M40 30L44 24L46 32Z" fill="#5a4028" stroke="${INK}" stroke-width=".5"/><circle cx="48" cy="38" r="1.2" fill="${INK}"/><path d="M52 44L55 39" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><path d="M13 34Q22 26 38 29" stroke="#4a3320" stroke-width="2" fill="none" stroke-dasharray="2 1.5"/><path d="M11 40Q6 38 7 33" stroke="${INK}" stroke-width="1.4" fill="none"/>`,
    // 月：赤い空に白い満月
    moon: () => `<path d="M0 0H60V60H0Z" fill="${RED}"/><circle cx="30" cy="30" r="16" fill="#fffdf2" stroke="${INK}" stroke-width=".6"/>`,
    geese: () => goose(16, 30, 1) + goose(34, 22, 1.05) + goose(44, 42, .95),
    // 盃：「寿」の赤い盃
    sake: () => `<path d="M24 64H38L40 70H22Z" fill="${INK}"/><path d="M10 40Q12 62 31 64Q50 62 52 40Z" fill="${RED}" stroke="${INK}" stroke-width=".9"/><ellipse cx="31" cy="40" rx="21" ry="6" fill="#e25546" stroke="${INK}" stroke-width=".9"/><text x="31" y="59" text-anchor="middle" font-size="12" font-weight="800" fill="#fff">寿</text>`,
    // 鹿：ふり返る鹿
    deer: () => `<path d="M18 50V66M24 52V66M36 52V66M41 50V65" stroke="${BROWN}" stroke-width="2.6" stroke-linecap="round"/><ellipse cx="29" cy="46" rx="15" ry="8.5" fill="#b9783c" stroke="${INK}" stroke-width=".8"/><path d="M38 42Q42 30 36 26" stroke="#b9783c" stroke-width="6" fill="none" stroke-linecap="round"/><ellipse cx="32" cy="24" rx="6.5" ry="4.2" fill="#b9783c" stroke="${INK}" stroke-width=".8"/><circle cx="30" cy="23" r="1" fill="${INK}"/><path d="M36 21L34 12M34 15l-4 -3M36 21L41 13M40 15l4 -2" stroke="${BROWN}" stroke-width="1.4" fill="none" stroke-linecap="round"/><circle cx="24" cy="44" r="1.3" fill="#fff"/><circle cx="31" cy="48" r="1.3" fill="#fff"/><circle cx="35" cy="43" r="1.3" fill="#fff"/><path d="M14 44l-4 -3" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>`,
    // 小野道風：傘をさした人と蛙
    rain: () => `<path d="M30 40V78" stroke="${BROWN}" stroke-width="1.6"/><path d="M8 44Q30 12 52 44Q41 38 30 44Q19 38 8 44Z" fill="${GOLD}" stroke="${INK}" stroke-width=".9"/><path d="M30 20V44M19 27L24 41M41 27L36 41" stroke="${INK}" stroke-width=".7"/><path d="M33 54L43 84H27L29 56Z" fill="${BLUE}" stroke="${INK}" stroke-width=".8"/><circle cx="35" cy="50" r="4.4" fill="#f3d9b8" stroke="${INK}" stroke-width=".7"/><path d="M31 47Q35 42 40 47Z" fill="${INK}"/><ellipse cx="12" cy="86" rx="6.5" ry="4.2" fill="#4c9a48" stroke="${INK}" stroke-width=".7"/><circle cx="9.5" cy="82.4" r="1.6" fill="#fff" stroke="${INK}" stroke-width=".5"/><circle cx="14.5" cy="82.4" r="1.6" fill="#fff" stroke="${INK}" stroke-width=".5"/><path d="M0 92Q15 88 30 92T60 92V97H0Z" fill="#7fb2d9"/>`,
    swallow: () => `<g transform="translate(30 56) rotate(-18)"><path d="M-10 0L-26 -7L-18 1L-26 8Z" fill="#26356b" stroke="${INK}" stroke-width=".6"/><path d="M-2 -3L-10 -20L8 -4Z" fill="#26356b" stroke="${INK}" stroke-width=".6"/><ellipse rx="12" ry="6" fill="#26356b" stroke="${INK}" stroke-width=".7"/><path d="M-8 3Q0 8 10 3Q2 5 -8 3Z" fill="#fff"/><circle cx="11" cy="-3" r="4.6" fill="#26356b" stroke="${INK}" stroke-width=".7"/><path d="M9 0Q12 3 15 -1Z" fill="${RED}"/><path d="M15 -4L21 -2.5L15 -1Z" fill="${GOLD}" stroke="${INK}" stroke-width=".4"/><circle cx="12" cy="-4" r="1" fill="#fff"/></g>`,
    // 鳳凰：長い尾の鳥
    phoenix: () => `<path d="M22 40Q6 44 4 62" stroke="${RED}" stroke-width="3.4" fill="none" stroke-linecap="round"/><path d="M24 42Q14 50 14 66" stroke="${GOLD}" stroke-width="3.4" fill="none" stroke-linecap="round"/><path d="M27 43Q24 54 27 64" stroke="${GREEN}" stroke-width="3.4" fill="none" stroke-linecap="round"/><path d="M26 34L12 22L34 30Z" fill="${RED}" stroke="${INK}" stroke-width=".7"/><ellipse cx="31" cy="38" rx="11" ry="7" fill="${GOLD}" stroke="${INK}" stroke-width=".8"/><path d="M39 34Q46 28 44 20" stroke="${GOLD}" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="44" cy="19" r="4.4" fill="${GOLD}" stroke="${INK}" stroke-width=".8"/><path d="M42 15L40 9M44.5 14.6L45 8M47 15.6L50 10" stroke="${RED}" stroke-width="1.5" stroke-linecap="round"/><path d="M48 18.5L54 21L47.5 22Z" fill="${RED}" stroke="${INK}" stroke-width=".4"/><circle cx="45" cy="18.4" r=".9" fill="${INK}"/>`
};

// 短冊：赤短は「赤」、青短は「青」と下の切り込み、ただの短冊は文字なし
function ribbon(tag) {
    const blue = tag === 'blue';
    const shape = blue ? 'M20 18H40V78L30 70L20 78Z' : 'M20 18H40V76H20Z';
    const label = tag === 'red' ? '赤' : blue ? '青' : '';
    return `<g transform="rotate(-7 30 48)"><path d="${shape}" fill="${blue ? BLUE : RED}" stroke="${INK}" stroke-width="1"/>${blue ? `<path d="M20 26H40M20 60H40" stroke="#fff" stroke-width="1.6"/>` : ''}${label ? `<text x="30" y="49" text-anchor="middle" font-size="15" font-weight="800" fill="#fff">${label}</text>` : ''}</g>`;
}

// 1枚の絵（60×96）
function cardSvg(card) {
    const special = card.kind === 'hikari' || card.kind === 'tane';
    let body = '';
    if (card.tag === 'moon') body = SUBJECTS.moon() + PLANTS[8](false);
    else if (card.tag === 'curtain') body = PLANTS[3](false) + SUBJECTS.curtain();
    else if (card.tag === 'rain') body = PLANTS[11](false) + SUBJECTS.rain();
    else if (special) body = PLANTS[card.month](false) + SUBJECTS[card.tag]();
    else if (card.kind === 'tan') body = PLANTS[card.month](true) + ribbon(card.tag);
    else if (card.month === 11) body = `<path d="M0 0H60V96H0Z" fill="#5c1d1a"/><path d="M0 60H60V96H0Z" fill="${INK}"/>${PLANTS[11](true)}<path d="M38 8L24 40H34L22 72L44 34H33L46 8Z" fill="${GOLD}" stroke="${INK}" stroke-width=".8"/>`;
    else if (card.month === 12 && card.variant === 2) body = `<path d="M0 70H60V96H0Z" fill="${GOLD}"/>${PLANTS[12](true)}`;
    else body = PLANTS[card.month](true);
    const month = `<circle cx="10" cy="10" r="8.6" fill="${INK}" stroke="#fff" stroke-width="1"/><text x="10" y="14.2" text-anchor="middle" font-size="${card.month > 9 ? 10.5 : 12.5}" font-weight="800" fill="#fff">${card.month}</text>`;
    const dbl = card.pi === 2 ? `<rect x="41.4" y="1.6" width="17" height="17" rx="4" fill="#d9541e" stroke="#fff" stroke-width="1"/><text x="50" y="14.2" text-anchor="middle" font-size="11.5" font-weight="800" fill="#fff">双</text>` : '';
    const badge = dbl || (card.kind === 'hikari' ? `<circle cx="50" cy="10" r="8.6" fill="${GOLD}" stroke="${INK}" stroke-width="1"/><text x="50" y="14.2" text-anchor="middle" font-size="11.5" font-weight="800" fill="${INK}">光</text>`
        : card.kind === 'tane' ? `<rect x="41.4" y="1.6" width="17" height="17" rx="4" fill="#2f7d4f" stroke="#fff" stroke-width="1"/><text x="50" y="14.2" text-anchor="middle" font-size="11.5" font-weight="800" fill="#fff">種</text>` : '');
    return `<rect width="60" height="96" fill="#f6edd8"/>${body}${month}${badge}<rect x="1" y="1" width="58" height="94" rx="4" fill="none" stroke="${INK}" stroke-width="2"/>`;
}

export const symbolsSvg = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${CARDS.map(card => `<symbol id="hf-${card.id}" viewBox="0 0 60 96">${cardSvg(card)}</symbol>`).join('')}</svg>`;

// 読み上げ用の名前（例：8月 芒に月（光））
export const cardLabel = (id) => `${CARDS[id].month}月 ${CARDS[id].name}${CARDS[id].kind === 'kasu' ? '' : `（${KIND_NAMES[CARDS[id].kind]}）`}`;
export const monthLabel = (month) => `${month}月 ${MONTH_NAMES[month]}`;

// 札の表
export function cardHtml(id, { cls = '', attrs = '' } = {}) {
    return `<div class="card ${cls}" data-card="${id}" ${attrs} role="img" aria-label="${cardLabel(id)}"><svg viewBox="0 0 60 96" aria-hidden="true"><use href="#hf-${id}"/></svg></div>`;
}

export const backHtml = (cls = '') => `<div class="card back ${cls}" aria-hidden="true"></div>`;

// アイコンなどに使う、1枚だけの SVG（symbol を使わない）
export const standaloneSvg = (id) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 96">${cardSvg(CARDS[id])}</svg>`;
