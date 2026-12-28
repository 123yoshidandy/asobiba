/**
 * カードの表。スターターデッキ「烏野高校」（HV-D01）・「音駒高校」（HV-D02）・「稲荷崎高校」（HV-D03）・「青葉城西高校」（HV-D04）の50種と、青葉城西・烏野・音駒のブースターの単品40種
 * 数値・枚数・スキルは、公式の収録カードの画像で確かめた（出典は README）。スキルの文は、意味を変えずに言い換えた
 * 札は表の番号（0〜89）で持つ。同じ番号の札どうしは区別しない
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

// 稲荷崎（HV-D03）と青葉城西（HV-D04）。今の札の番号が変わらないように、表は後ろに足す
const INARIZAKI = [
    chara('HV-D03-001', 3, '宮 侑', '宮侑', 2, 'S', [2, 2, 0, 1, 0], { area: 'toss', guts: 2, kind: 'boost', plus: 1, recall: '今日 何をする？', text: '登場したとき、2ガッツを払えば、このキャラのトス+1。自分のイベントエリアの「今日 何をする？」を1枚まで手札に加える。加えたら、手札1枚を山札の下へ' }),
    chara('HV-D03-002', 3, '宮 治', '宮治', 2, 'WS', [1, 1, 1, 1, 2], { area: 'attack', bottom: 1, kind: 'boost', plus: 2, needToss: '宮 侑', text: '登場したとき、自分のトスキャラが宮侑なら、手札1枚を山札の下へ置けば、このキャラのアタック+2' }),
    chara('HV-D03-003', 2, '宮 侑', '宮侑', 2, 'S', [5, 0, 0, 1, 0], { area: 'serve', eventCost: 1, kind: 'choose', draw: 1, text: '登場したとき、手札のイベント1枚をイベントエリアに置けば（そのイベントは使えない）、1枚引き、どちらかを選ぶ。このキャラのサーブ+1か、次の相手のターン、相手のトスキャラは登場するたびにトス−2' }),
    chara('HV-D03-004', 2, '宮 侑', '宮侑', 2, 'S', [4, 0, 0, 2, 3]),
    chara('HV-D03-005', 2, '宮 治', '宮治', 2, 'WS', [1, 3, 0, 2, 2]),
    chara('HV-D03-006', 3, '北 信介', '北', 3, 'WS', [2, 0, 5, 1, 0]),
    chara('HV-D03-007', 4, '角名 倫太郎', '角名', 2, 'MB', [2, 3, 3, 0, 3]),
    chara('HV-D03-008', 4, '尾白 アラン', '尾白', 3, 'WS', [4, 0, 1, 0, 3], { area: 'attack', guts: 5, kind: 'boost', plus: 2, text: '登場したとき、5ガッツを払えば、このキャラのアタック+2' }),
    chara('HV-D03-009', 4, '銀島 結', '銀島', 2, 'WS', [2, 2, 4, 0, 3]),
    chara('HV-D03-010', 3, '大耳 練', '大耳', 3, 'MB', [3, 3, 2, 0, 3]),
    chara('HV-D03-011', 2, '赤木 路成', '赤木', 3, 'Li', [null, null, 5, 0, 0], { area: 'receive', guts: 2, kind: 'boost', plus: 2, text: '登場したとき、2ガッツを払えば、このキャラのレシーブ+2' }),
    event('HV-D03-012', 4, '優勝候補ってやつだ', '優勝候補', ['receive'], 'finalist', '1枚引き、自分の稲荷崎のキャラ1人のレシーブ+1。続けて、レシーブキャラの4ガッツを払えば1枚引く'),
    event('HV-D03-013', 4, '今日 何をする？', '今日何する', ['toss', 'attack'], 'today', '自分のトスキャラが宮侑か宮治のときだけ使える。1枚引き、そのキャラのトス+1')
];

const SEIJOH = [
    chara('HV-D04-001', 4, '及川 徹', '及川', 3, 'S', [4, 1, 0, 1, 0], { area: ['serve', 'toss'], guts: 2, kind: 'boost', plus: 2, paidSchool: '青葉城西', text: 'サーブかトスに登場したとき、2ガッツを払える。払った札がすべて青葉城西なら、このキャラの登場したエリアの数+2' }),
    chara('HV-D04-002', 4, '岩泉 一', '岩泉', 3, 'WS', [3, 3, 0, 0, 1], { area: 'attack', guts: 2, kind: 'boost', plus: 3, behind: 1, needToss: '及川 徹', text: '登場したとき、トスキャラが及川なら、2ガッツを払えば、このキャラのアタック+3。自分のセットカードが相手より少なければ、さらに+1' }),
    chara('HV-D04-003', 4, '及川 徹', '及川', 3, 'S', [5, 0, 1, 2, 2]),
    chara('HV-D04-004', 4, '岩泉 一', '岩泉', 3, 'WS', [5, 0, 4, 0, 3]),
    chara('HV-D04-005', 2, '金田一 勇太郎', '金田一', 1, 'MB', [1, 2, 0, 0, 3], { area: 'block', kind: 'shut', op: 6, forced: true, opMax: 2, text: 'ブロックに登場したとき、相手のオフェンスポイントが2以下なら、「ドシャット6」（必ず発動）' }),
    chara('HV-D04-006', 2, '松川 一静', '松川', 3, 'MB', [2, 3, 3, 0, 3]),
    chara('HV-D04-007', 2, '花巻 貴大', '花巻', 3, 'WS', [0, 0, 5, 1, 2]),
    chara('HV-D04-008', 3, '渡 親治', '渡', 2, 'Li', [null, null, 5, 1, 0], { area: 'receive', guts: 4, kind: 'boost', plus: 2, draw: 1, text: '登場したとき、4ガッツを払えば、1枚引き、このキャラのレシーブ+2' }),
    chara('HV-D04-009', 2, '矢巾 秀', '矢巾', 2, 'S', [2, 2, 1, 2, 2]),
    chara('HV-D04-010', 3, '国見 英', '国見', 1, 'WS', [1, 2, 5, 0, 2]),
    chara('HV-D04-011', 2, '京谷 賢太郎', '京谷', 2, 'WS', [4, 2, 3, 0, 3]),
    event('HV-D04-012', 4, '…残念ながら―― お前は決めるに決まっている', '決める', ['serve', 'attack'], 'surely', '自分の青葉城西のキャラ1人の数1つ+1。アタックなら1枚引く。このターン、この名前のイベントはもう使えない'),
    event('HV-D04-013', 4, 'さすがお前らしっかりしすぎて主将悲しい!!', '主将悲しい', ['receive'], 'captain', '自分の青葉城西のキャラ1人のレシーブ+1。山札の上を1枚まで公開し、青葉城西なら手札に加え、ほかは山札の下へ。公開した札がイベントなら1枚引く')
];

// 青葉城西のブースターの単品。既製デッキには入らず、「デッキを組む」で使う
const SEIJOH_BOOSTER = [
    chara('HV-P01-034', 0, '及川 徹', '及川', 3, 'S', [5, 0, 0, 1, 0], { area: 'serve', guts: 1, kind: 'refresh', paidSchool: '青葉城西', text: 'サーブに登場したとき、1ガッツを払える。払った札が青葉城西なら、相手は手札をすべて山札に戻して混ぜ、6枚引く' }),
    chara('HV-P01-036', 0, '金田一 勇太郎', '金田一', 1, 'MB', [3, 3, 2, 0, 3]),
    chara('HV-P01-037', 0, '松川 一静', '松川', 3, 'MB', [1, 3, 1, 0, 2], { area: 'block', guts: 1, kind: 'skip', opMin: 8, rally: 3, text: 'ブロックに登場したとき、相手のオフェンスポイントが8以上なら、1ガッツを払える。すぐにブロックを終えてドローへ進み、このターン、自分の青葉城西のレシーブキャラは登場するたびレシーブ+3' }),
    chara('HV-P01-038', 0, '花巻 貴大', '花巻', 3, 'WS', [1, 2, 5, 0, 2]),
    chara('HV-P01-039', 0, '渡 親治', '渡', 2, 'Li', [null, null, 5, 1, 0], { area: 'receive', discard: 1, discardSchool: '青葉城西', kind: 'boost', plus: 1, opMin: 6, drawIfAll: '青葉城西', text: 'レシーブに登場したとき、相手のオフェンスポイントが6以上なら、手札の青葉城西の札1枚をドロップできる。このキャラのレシーブ+1。自分のキャラがすべて青葉城西なら1枚引く' }),
    chara('HV-P01-042', 0, '京谷 賢太郎', '京谷', 2, 'WS', [5, 0, 4, 0, 3]),
    chara('HV-P02-058', 0, '国見 英', '国見', 1, 'WS', [1, 0, 5, 0, 0], { area: 'receive', guts: 2, kind: 'refill', upTo: 3, text: 'レシーブに登場したとき、手札が3枚未満なら、2ガッツを払って、手札が3枚になるまで引ける' }),
    { ...chara('HV-P03-006', 0, '金田一 勇太郎', '金田一', 1, 'MB', [2, 2, 2, 0, 2], { area: 'block', guts: 0, kind: 'skip', opMin: 4, minus: 2, text: 'ブロックに登場したとき、相手のオフェンスポイントが4以上なら、「ワンタッチ2」を使える（オフェンスポイント−2で、ドローとレシーブへ進む）' }), school: ['青葉城西', '疑似ユース'] },
    { ...chara('HV-P03-008', 0, '国見 英', '国見', 1, 'WS', [0, 0, 5, 1, 2]), school: ['青葉城西', '疑似ユース'] },
    chara('HV-P03-058', 0, '及川 徹', '及川', 3, 'S', [5, 2, 0, 2, 0]),
    chara('HV-P03-059', 0, '岩泉 一', '岩泉', 3, 'WS', [4, 3, 1, 0, 3]),
    event('HV-P01-086', 0, '"指揮者"が代われば "音"が変わる', '指揮者', ['draw', 'receive'], 'recover', '自分のドロップエリアの青葉城西のキャラ1枚を手札に加える'),
    event('HV-P01-087', 0, '俺も思った☆', '俺も思った', ['serve', 'toss'], 'thought', 'サーブキャラかトスキャラが及川のときだけ使える。1枚引き、及川のトス+1。次の相手のターン、相手は「引く」以外で手札を増やすたび、手札1枚をドロップする'),
    event('HV-P01-088', 0, 'お前達は 強いよ', '強いよ', ['receive'], 'strong', '1枚まで引き、自分の青葉城西のキャラ1人のレシーブ+1。手札が3枚以下なら、さらに+1')
];

// 烏野と音駒のブースターの単品。同じく、既製デッキには入らない
const KARASUNO_BOOSTER = [
    chara('HV-P01-003', 0, '日向 翔陽', '日向', 1, 'MB', [1, 2, 2, 0, 2], { area: 'attack', guts: 0, kind: 'boost', plus: 2, needToss: '影山 飛雄', handMax: 3, foeBlockLimit: 2, text: 'アタックに登場したとき、手札が3枚以下でトスキャラが影山なら、このキャラのアタック+2。次の相手の番は、相手のブロックが2人まで' }),
    chara('HV-P01-007', 0, '影山 飛雄', '影山', 1, 'S', [2, 2, 1, 2, 2]),
    chara('HV-P01-008', 0, '月島 蛍', '月島', 1, 'MB', [1, 2, 2, 0, 2], { area: 'block', guts: 2, kind: 'shut', op: 6, plus: 2, plusIf: '山口 忠', text: 'ブロックに登場したとき、2ガッツを払える。山口がコートにいればこのキャラのブロック+2。このターン、ブロック成功で「ドシャット6」' }),
    chara('HV-P01-009', 0, '月島 蛍', '月島', 1, 'MB', [2, 3, 3, 0, 3]),
    chara('HV-P01-010', 0, '山口 忠', '山口', 1, 'MB', [2, 2, 0, 0, 3], { area: 'serve', kind: 'scout', forced: true, text: 'サーブに登場したとき、山札の上を1枚公開する（必ず）。烏野なら、次の相手の番は相手のトスキャラが登場するたびトス−2。公開した札は山札の下へ' }),
    chara('HV-P01-011', 0, '西谷 夕', '西谷', 2, 'Li', [null, null, 6, 0, 0]),
    chara('HV-P01-012', 0, '田中 龍之介', '田中', 2, 'WS', [5, 2, 2, 0, 3]),
    chara('HV-P01-013', 0, '縁下 力', '縁下', 2, 'WS', [1, 0, 2, 0, 0], { area: 'receive', kind: 'hand', handPlus: 2, handSchool: '烏野', text: 'レシーブの段で、手札からこの札をドロップすると、自分の烏野のキャラ1人のレシーブ+2' }),
    chara('HV-P01-014', 0, '澤村 大地', '澤村', 3, 'WS', [1, 3, 5, 0, 0]),
    chara('HV-P01-015', 0, '菅原 孝支', '菅原', 3, 'S', [1, 0, 2, 1, 2], { area: 'toss', guts: 2, kind: 'boost', plus: 1, draw: 1, text: 'トスに登場したとき、2ガッツを払えば、1枚引き、このキャラのトス+1' }),
    chara('HV-P01-016', 0, '東峰 旭', '東峰', 3, 'WS', [3, 0, 1, 0, 3], { area: 'attack', guts: 4, kind: 'boost', plus: 2, needTossSchool: '烏野', needTossPosition: 'S', text: 'アタックに登場したとき、トスキャラが烏野のSなら、4ガッツを払える。このキャラのアタック+2' }),
    event('HV-P01-074', 0, '烏養 一繋', '烏養', ['attack'], 'coach', '1枚引き、自分のキャラ1人のアタック+1。自分のイベントエリアに、ドローかレシーブで使える札が合わせて5枚以上あれば、さらに+2'),
    event('HV-P01-075', 0, '清水 潔子', '清水', ['receive', 'attack'], 'manager', '自分の烏野のキャラ1人の数1つ+1。レシーブなら1枚引く'),
    event('HV-P01-077', 0, '前のめりで行くぜ', '前のめり', ['receive'], 'forward', '自分の烏野のレシーブキャラのレシーブ+2。西谷なら1枚引く。このターン、この名前のイベントはもう使えない')
];

const NEKOMA_BOOSTER = [
    chara('HV-P01-022', 0, '黒尾 鉄朗', '黒尾', 3, 'MB', [1, 1, 5, 0, 3]),
    chara('HV-P01-024', 0, '夜久 衛輔', '夜久', 3, 'Li', [null, null, 6, 0, 0]),
    chara('HV-P01-025', 0, '灰羽 リエーフ', '灰羽', 1, 'MB', [1, 3, 1, 0, 2], { area: 'attack', guts: 2, kind: 'center', centerDown: 3, text: 'アタックに登場したとき、2ガッツを払える。次の相手の番は、相手のセンターブロッカーが登場するたびブロック−3（孤爪のスキルで出たときのアタック+2は、その札がまだない）' }),
    chara('HV-P01-026', 0, '灰羽 リエーフ', '灰羽', 1, 'MB', [2, 3, 3, 0, 3]),
    chara('HV-P01-027', 0, '海 信行', '海', 3, 'WS', [1, 0, 4, 1, 3]),
    chara('HV-P01-029', 0, '福永 招平', '福永', 2, 'WS', [1, 1, 5, 1, 0]),
    chara('HV-P01-030', 0, '犬岡 走', '犬岡', 1, 'WS', [1, 3, 5, 0, 0]),
    chara('HV-P01-031', 0, '芝山 優生', '芝山', 1, 'Li', [null, null, 4, 0, 0], { area: 'receive', kind: 'hand', handPlus: 2, handSchool: '音駒', text: 'レシーブの段で、手札からこの札をドロップすると、自分の音駒のキャラ1人のレシーブ+2' }),
    chara('HV-P01-032', 0, '手白 球彦', '手白', 1, 'S', [3, 1, 1, 1, 0], { area: 'serve', kind: 'mute', forced: true, text: 'サーブに登場したとき、次の相手の番は、相手のレシーブキャラとトスキャラのスキルが使えない（必ず発動）' }),
    event('HV-P01-080', 0, '猫又 育史', '猫又', ['receive'], 'neko', '1枚引き、キャラ1人のレシーブ+1。自分のイベントエリアに、トスかアタックで使える札が合わせて5枚以上あれば、さらに+2'),
    event('HV-P01-082', 0, 'これが"繋ぐ"ということだ', '繋ぐ', ['receive'], 'connect', '1枚引き、音駒のキャラのレシーブ+1。そのレシーブが5以上なら、代わりに7にできる'),
    event('HV-P01-084', 0, '"助走"は 翔陽の翼だね', '助走', ['toss'], 'run', 'トスキャラが孤爪のときだけ使える。1枚引き、トス+1。次の相手の番、相手は手札からMBをアタックに登場させられない')
];

export const DECKS = {
    karasuno: { name: '烏野高校', short: '烏野', from: 0, size: KARASUNO.length },
    nekoma: { name: '音駒高校', short: '音駒', from: KARASUNO.length, size: NEKOMA.length },
    inarizaki: { name: '稲荷崎高校', short: '稲荷崎', from: KARASUNO.length + NEKOMA.length, size: INARIZAKI.length },
    seijoh: { name: '青葉城西高校', short: '青葉城西', from: KARASUNO.length + NEKOMA.length + INARIZAKI.length, size: SEIJOH.length }
};
export const DECK_KEYS = Object.keys(DECKS);

// team は既製デッキと絵のキー。school は効果が見る所属（team とは別に持つ）
const set = (list, team, school) => list.map(c => ({ ...c, team, school: c.school ?? [school] }));
export const CARDS = [...set(KARASUNO, 'karasuno', '烏野'), ...set(NEKOMA, 'nekoma', '音駒'), ...set(INARIZAKI, 'inarizaki', '稲荷崎'), ...set(SEIJOH, 'seijoh', '青葉城西'),
    ...set(SEIJOH_BOOSTER, 'seijoh', '青葉城西'),
    ...set(KARASUNO_BOOSTER, 'karasuno', '烏野'), ...set(NEKOMA_BOOSTER, 'nekoma', '音駒')]
    .map((c, code) => ({ ...c, code }));

export const codeOf = (no) => CARDS.findIndex(c => c.no === no);
export const schoolOf = (code, school) => CARDS[code].school.includes(school);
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
