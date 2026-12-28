/**
 * カードの表。スターターデッキ「烏野高校」（HV-D01）と「音駒高校」（HV-D02）の24種
 * 数値・枚数・スキルは、公式の収録カードの画像で確かめた（出典は README）。スキルの文は、意味を変えずに言い換えた
 * 札は表の番号（0〜23）で持つ。同じ番号の札どうしは区別しない
 *
 * points：サーブ・ブロック・レシーブ・トス・アタックの順。null は「－」（そのエリアに登場できない）
 * skill：{ area, guts（払う枚数）か discard（手札をドロップする枚数）, kind, text }。area のエリアに登場したときに使える
 */

export const AREAS = ['serve', 'block', 'receive', 'toss', 'attack'];
export const AREA_NAMES = { serve: 'サーブ', block: 'ブロック', receive: 'レシーブ', toss: 'トス', attack: 'アタック', draw: 'ドロー' };
export const AREA_LETTERS = { serve: 'サ', block: 'ブ', receive: 'レ', toss: 'ト', attack: 'ア' };

const chara = (no, count, name, short, year, position, points, skill = null) => ({ no, count, name, short, year, position, points, skill });
const event = (no, count, name, short, timing, kind, text) => ({ no, count, name, short, event: true, timing, kind, text });

const KARASUNO = [
    chara('HV-D01-001', 4, '日向 翔陽', '日向', 1, 'MB', [2, 2, 2, 0, 2], { area: 'attack', guts: 2, kind: 'boost', plus: 2, text: '登場したとき、2ガッツを払えば、このキャラのアタック+2' }),
    chara('HV-D01-002', 4, '影山 飛雄', '影山', 1, 'S', [1, 1, 2, 1, 1], { area: 'toss', guts: 2, kind: 'boost', plus: 2, text: '登場したとき、2ガッツを払えば、このキャラのトス+2' }),
    chara('HV-D01-003', 2, '月島 蛍', '月島', 1, 'MB', [1, 3, 1, 0, 2], { area: 'block', guts: 1, kind: 'read', text: '登場したとき、相手のオフェンスポイントが4以下なら、1ガッツを払えば1枚引く' }),
    chara('HV-D01-004', 2, '山口 忠', '山口', 1, 'MB', [5, 3, 3, 0, 1]),
    chara('HV-D01-005', 2, '西谷 夕', '西谷', 2, 'Li', [null, null, 5, 0, 0], { area: 'receive', guts: 3, kind: 'boost', plus: 2, draw: 1, text: '登場したとき、3ガッツを払えば、1枚引き、このキャラのレシーブ+2' }),
    chara('HV-D01-006', 4, '田中 龍之介', '田中', 2, 'WS', [1, 2, 2, 1, 3]),
    chara('HV-D01-007', 2, '縁下 力', '縁下', 2, 'WS', [2, 1, 2, 0, 3], { area: 'receive', discard: 1, kind: 'boost', plus: 3, text: '登場したとき、手札1枚をドロップすれば、このキャラのレシーブ+3' }),
    chara('HV-D01-008', 4, '澤村 大地', '澤村', 3, 'WS', [3, 1, 5, 0, 2]),
    chara('HV-D01-009', 4, '菅原 孝支', '菅原', 3, 'S', [1, 1, 2, 2, 3]),
    chara('HV-D01-010', 4, '東峰 旭', '東峰', 3, 'WS', [2, 2, 4, 0, 3]),
    event('HV-D01-011', 4, 'バレーは!!!常に上を向くスポーツだ', '上を向く', ['receive'], 'lookUp', '1枚引き、自分のキャラ1人のレシーブ+1。そのキャラのレシーブが4以下なら、さらに+1'),
    event('HV-D01-012', 4, 'ブロード攻撃', 'ブロード', ['attack'], 'broad', '1枚引き、自分の烏野のキャラ1人のアタック+1。トスが影山でアタックが日向なら、次の相手のターン、相手はブロックに1人しか登場できない')
];

const NEKOMA = [
    chara('HV-D02-001', 4, '孤爪 研磨', '孤爪', 2, 'S', [1, 2, 1, 1, 0], { area: 'toss', guts: 2, kind: 'boost', plus: 1, foeAttack: 2, text: '登場したとき、2ガッツを払えば、このキャラのトス+1。次の相手のターン、相手のアタックキャラは登場するたびにアタック−2' }),
    chara('HV-D02-002', 4, '黒尾 鉄朗', '黒尾', 3, 'MB', [1, 3, 1, 0, 2], { area: 'block', guts: 1, kind: 'shut', op: 5, text: '登場したとき、1ガッツを払えば、このターンにブロックが成功したとき「ドシャット5」（ターンの終わりに自分のオフェンスポイントが5になる）' }),
    chara('HV-D02-003', 2, '夜久 衛輔', '夜久', 3, 'Li', [null, null, 5, 0, 0], { area: 'receive', discard: 1, kind: 'boost', plus: 2, text: '登場したとき、手札1枚をドロップすれば、このキャラのレシーブ+2' }),
    chara('HV-D02-004', 4, '灰羽 リエーフ', '灰羽', 1, 'MB', [1, 2, 1, 0, 3], { area: 'attack', guts: 2, kind: 'join', text: 'このキャラがアタックキャラのまま自分のブロックキャラが登場したとき、2ガッツを払えば、このキャラをサイドブロッカーとしてブロックに登場させる（灰羽がもういるか、ブロックが3人なら使えない）' }),
    chara('HV-D02-005', 2, '海 信行', '海', 3, 'WS', [1, 2, 5, 0, 2]),
    chara('HV-D02-006', 4, '山本 猛虎', '山本', 2, 'WS', [5, 2, 2, 0, 3]),
    chara('HV-D02-007', 4, '福永 招平', '福永', 2, 'WS', [1, 0, 4, 1, 3]),
    chara('HV-D02-008', 4, '犬岡 走', '犬岡', 1, 'WS', [2, 3, 3, 0, 3]),
    chara('HV-D02-009', 2, '芝山 優生', '芝山', 1, 'Li', [null, null, 5, 0, 0], { area: 'receive', guts: 2, kind: 'draw', draw: 1, text: '登場したとき、2ガッツを払えば1枚引く' }),
    chara('HV-D02-010', 2, '手白 球彦', '手白', 1, 'S', [4, 1, 4, 1, 0]),
    event('HV-D02-011', 4, '手は前っつったでしょ ノブカツくん', '手は前', ['block', 'receive'], 'hands', '1枚引き、どちらかを選ぶ。ブロックキャラの黒尾1人のブロック+1か、自分のキャラ1人のレシーブ+1'),
    event('HV-D02-012', 4, '物理攻撃でブン殴ればいい だよね', '物理攻撃', ['draw'], 'search', '1枚引く。山札の上から3枚を見て、灰羽か犬岡を1枚まで公開して手札に加え、残りは山札の下へ')
];

export const DECKS = {
    karasuno: { name: '烏野高校', short: '烏野', from: 0, size: KARASUNO.length },
    nekoma: { name: '音駒高校', short: '音駒', from: KARASUNO.length, size: NEKOMA.length }
};
export const DECK_KEYS = Object.keys(DECKS);

export const CARDS = [...KARASUNO.map(c => ({ ...c, team: 'karasuno' })), ...NEKOMA.map(c => ({ ...c, team: 'nekoma' }))]
    .map((c, code) => ({ ...c, code }));

export const codeOf = (no) => CARDS.findIndex(c => c.no === no);
export const isEvent = (code) => CARDS[code].event === true;
export const nameOf = (code) => CARDS[code].name;
export const shortOf = (code) => CARDS[code].short;
export const skillTextOf = (code) => CARDS[code].text ?? CARDS[code].skill?.text ?? '';

// POINT[エリア][札]。出せない札は null
export const POINT = Object.fromEntries(AREAS.map((area, i) => [area, CARDS.map(c => (c.event ? null : c.points[i]))]));

// デッキの40枚（並べる前）
export function deckCards(key) {
    const { from, size } = DECKS[key];
    return CARDS.slice(from, from + size).flatMap(c => Array(c.count).fill(c.code));
}
