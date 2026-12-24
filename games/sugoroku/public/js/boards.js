/**
 * 双六の盤（3つ）。DOM に依存しない（ゲームの進行・CPU・画面・テストがここを読む）
 * 絵・文言はすべて自作。東海道は宿場の名前だけを使う（宿場の名前は史実で、著作物ではない）
 *
 * マスの形：{ name, icon, fx? }。fx（マスの効果）は次のどれか
 *   { type: 'fwd', by: n }         n マス進む
 *   { type: 'back', by: -n }       n マス戻る
 *   { type: 'start', to: 0 }       ふりだしに戻る
 *   { type: 'warp', to: i }        i のマスへ飛ぶ（ワープ）
 *   { type: 'skip', skip: n }      n 回休み（休みの回数だけ、自分の手番を飛ばす）
 *   { type: 'again', again: true } もう1回振る
 *   { type: 'choice', options: [opt, opt] }  2つから選ぶ。opt は { label, by?, to?, skip?（休みの回数）, again? }（by も to もなければその場にとどまる）
 * 効果で動いた先のマスの効果は起きない（サイコロで止まったマスの効果だけが起きる）。進む効果は、ゴールの1つ手前までで止まる
 */

export const BOARD_IDS = ['tokaido', 'sweets', 'space'];
export const DEFAULT_BOARD = 'tokaido';

// マスの効果の作り方
const F = (n, say) => ({ type: 'fwd', by: n, say });
const B = (n, say) => ({ type: 'back', by: -n, say });
const S = (say) => ({ type: 'start', to: 0, say });
const W = (to, say) => ({ type: 'warp', to, say });
const K = (say, n = 1) => ({ type: 'skip', skip: n, say });
const A = (say) => ({ type: 'again', again: true, say });
const C = (say, a, b) => ({ type: 'choice', options: [a, b], say });
// 選ぶときの2つ目（何もしない）
const STAY = { label: 'ふつうに行く' };
const SHORT = (n, k) => ({ label: `近道を行く（${n}マス進んで${k}回休み）`, by: n, skip: k });
const AGAIN = { label: 'もう1回振る', again: true };
const FWD = (n) => ({ label: `${n}マス進む`, by: n });
const BACK_AGAIN = (n) => ({ label: `${n}マス戻って、もう1回振る`, by: -n, again: true });

const cell = (name, icon, fx = null) => (fx ? { name, icon, fx } : { name, icon });

// ---- 東海道五十三次風の道：日本橋から京都の三条大橋まで（宿場の名前は史実） ----
const TOKAIDO_NAMES = [
    '品川', '川崎', '神奈川', '保土ヶ谷', '戸塚', '藤沢', '平塚', '大磯', '小田原', '箱根',
    '三島', '沼津', '原', '吉原', '蒲原', '由比', '興津', '江尻', '府中', '鞠子',
    '岡部', '藤枝', '島田', '金谷', '日坂', '掛川', '袋井', '見附', '浜松', '舞坂',
    '新居', '白須賀', '二川', '吉田', '御油', '赤坂', '藤川', '岡崎', '池鯉鮒', '鳴海',
    '宮', '桑名', '四日市', '石薬師', '庄野', '亀山', '関', '坂下', '土山', '水口',
    '石部', '草津', '大津'
];
const TOKAIDO_ICONS = {
    9: 'mountain', 10: 'mountain', 25: 'mountain', 47: 'mountain', 48: 'mountain', 49: 'mountain',
    11: 'tea', 18: 'tea', 27: 'tea', 36: 'tea', 44: 'tea',
    12: 'wave', 14: 'wave', 15: 'wave', 16: 'wave', 17: 'wave', 23: 'wave', 24: 'wave',
    30: 'boat', 31: 'boat', 41: 'boat', 42: 'boat',
    29: 'castle', 38: 'castle', 40: 'castle',
    8: 'shrine', 20: 'shrine', 35: 'shrine', 52: 'shrine',
    5: 'pine', 13: 'pine', 21: 'pine', 28: 'pine', 34: 'pine', 45: 'pine'
};
const TOKAIDO_FX = {
    2: F(2, '追い風にのって'),
    3: A('茶屋で一服して'),
    5: K('道に迷って'),
    6: C('遊行寺の前で', SHORT(9, 3), STAY),
    7: F(3, 'かごに乗せてもらって'),
    9: C('箱根の山のふもとで', BACK_AGAIN(2), STAY),
    10: B(3, '箱根の山はけわしい'),
    12: F(4, '船に乗せてもらって'),
    13: C('原の宿で', AGAIN, FWD(1)),
    14: K('富士山に見とれて'),
    16: C('由比の浜で', BACK_AGAIN(1), STAY),
    18: B(2, '忘れ物を取りに戻って'),
    19: C('府中の宿で', BACK_AGAIN(1), STAY),
    20: S('とろろ汁を食べすぎて眠ってしまい'),
    22: C('藤枝の宿で', AGAIN, FWD(1)),
    23: K('大井川の川止めで'),
    24: F(3, '川越えの人足に背負われて'),
    26: C('掛川の茶屋で', AGAIN, FWD(2)),
    28: B(3, '道を間違えて'),
    30: W(34, '渡し舟に乗って'),
    31: C('新居の関所で', SHORT(6, 2), STAY),
    32: K('雨宿りして'),
    35: C('御油の松並木で', AGAIN, FWD(1)),
    36: B(2, '向かい風にあって'),
    38: C('城下町で', SHORT(7, 2), STAY),
    40: F(3, '飛脚の足に乗せてもらって'),
    41: W(45, '七里の渡しの船に乗って'),
    43: K('宿で寝坊して'),
    44: C('石薬師の宿で', SHORT(9, 3), STAY),
    46: C('亀山の分かれ道で', SHORT(7, 2), STAY),
    47: B(3, '鈴鹿の峠でころんで'),
    49: K('山の雨でぬかるみにはまって'),
    50: C('水口の宿で', SHORT(3, 1), STAY),
    51: B(2, '宿を通りすぎて'),
    52: C('草津の分かれ道で', AGAIN, FWD(1))
};

function buildTokaido() {
    const cells = [cell('日本橋', 'bridge')];
    TOKAIDO_NAMES.forEach((name, i) => {
        const index = i + 1;
        cells.push(cell(name, TOKAIDO_ICONS[index] ?? 'inn', TOKAIDO_FX[index]));
    });
    cells.push(cell('三条大橋', 'bridge'));
    return cells;
}

// ---- お菓子の国：入口からお菓子のお城まで ----
const SWEETS = [
    ['入口のゲート', 'star'], ['ビスケット畑', 'cookie'], ['あめ玉の丘', 'candy'], ['マシュマロ雲', 'cloud'], ['チョコの泉', 'choco'],
    ['ソーダの小川', 'jelly'], ['プリン山', 'pudding'], ['ドーナツ橋', 'donut'], ['いちごの森', 'cake'], ['キャラメル坂', 'choco'],
    ['ゼリーの池', 'jelly'], ['ワッフル通り', 'cookie'], ['わたあめ畑', 'cloud'], ['アイスの洞窟', 'icecream'], ['バニラ平原', 'icecream'],
    ['グミの森', 'candy'], ['ラムネの湖', 'jelly'], ['ようかん山', 'choco'], ['だんご茶屋', 'donut'], ['クリームの滝', 'cake'],
    ['ポップコーン広場', 'star'], ['パンケーキ島', 'cookie'], ['シロップの沼', 'pudding'], ['ミントの谷', 'jelly'], ['ぐるぐる飴の塔', 'lolli'],
    ['ケーキの町', 'cake'], ['カステラ街道', 'cookie'], ['ココアの海', 'choco'], ['クレープ橋', 'donut'], ['ミルクの河原', 'cloud'],
    ['アーモンド林', 'cookie'], ['ぶどう飴の庭', 'candy'], ['ジャムの小道', 'jelly'], ['パフェの丘', 'icecream'], ['チョコの城門', 'choco'],
    ['キャンドル広場', 'star'], ['ごほうびの橋', 'donut'], ['お菓子のお城', 'cake']
];
const SWEETS_FX = {
    2: F(2, 'あめ玉がころがって'),
    3: A('マシュマロでぽんと跳ねて'),
    4: C('チョコの泉で', SHORT(10, 3), STAY),
    5: K('ソーダの泡でぷかぷかして'),
    6: B(2, 'プリンですべって'),
    7: C('ドーナツ橋で', BACK_AGAIN(1), STAY),
    8: F(3, 'いちごのそりに乗って'),
    10: C('ゼリーの池で', AGAIN, FWD(1)),
    12: C('わたあめ畑で', BACK_AGAIN(1), STAY),
    13: B(3, 'アイスの洞窟で足がすべって'),
    15: C('グミの森で', SHORT(5, 2), STAY),
    17: K('ようかんを食べすぎて'),
    19: C('だんご茶屋で', BACK_AGAIN(1), STAY),
    20: S('クリームの滝に流されて'),
    22: B(3, 'シロップの沼にはまって'),
    23: C('ミントの谷で', AGAIN, FWD(1)),
    24: W(28, 'ぐるぐる飴で空へ'),
    26: C('カステラ街道で', SHORT(10, 3), STAY),
    27: K('カステラの上で昼寝して'),
    29: C('ミルクの河原で', SHORT(7, 2), STAY),
    30: B(2, 'ミルクで足がすべって'),
    31: C('ぶどう飴の庭で', AGAIN, FWD(2)),
    32: K('ジャムをなめすぎて'),
    33: C('パフェの丘で', AGAIN, FWD(1)),
    34: B(2, 'チョコの城門で道に迷って'),
    35: C('お城の手前で', AGAIN, FWD(1))
};

function buildSweets() {
    return SWEETS.map(([name, icon], i) => cell(name, icon, SWEETS_FX[i]));
}

// ---- 宇宙旅行：地球から、はるかな星まで ----
const SPACE = [
    ['地球の港', 'planet'], ['月の基地', 'moon'], ['流れ星の道', 'comet'], ['人工衛星', 'sat'], ['宇宙ステーション', 'station'],
    ['小惑星の帯', 'meteor'], ['火星の丘', 'planet'], ['赤い砂漠', 'planet'], ['ロケット工場', 'rocket'], ['木星の渦', 'planet'],
    ['氷の衛星', 'moon'], ['光る星くず', 'star'], ['土星の輪', 'planet'], ['すいせいの尾', 'comet'], ['星の灯台', 'star'],
    ['宇宙クジラの海', 'ufo'], ['静かな月', 'moon'], ['天王星の湖', 'planet'], ['流星群', 'meteor'], ['銀河の駅', 'station'],
    ['ガスの雲', 'cloud'], ['海王星の風', 'planet'], ['ひみつの基地', 'sat'], ['星くずの市場', 'star'], ['ワープの門', 'hole'],
    ['青い星雲', 'cloud'], ['たそがれの星', 'planet'], ['UFOの港', 'ufo'], ['すいせい広場', 'comet'], ['ブラックホール', 'hole'],
    ['白い星の丘', 'star'], ['銀の隕石', 'meteor'], ['光の橋', 'station'], ['星の町', 'planet'], ['冷たい月', 'moon'],
    ['すずしい星雲', 'cloud'], ['金色のロケット', 'rocket'], ['遠くの灯り', 'star'], ['星の渡し場', 'ufo'], ['ねむる惑星', 'planet'],
    ['光の門', 'hole'], ['最後の星くず', 'star'], ['星の入口', 'sat'], ['はるかな星', 'planet']
];
const SPACE_FX = {
    2: F(2, 'ながれ星にのって'),
    3: A('衛星で電波を拾って'),
    4: C('宇宙ステーションで', SHORT(9, 3), STAY),
    5: B(3, '小惑星にぶつかって'),
    6: K('火星の砂あらしで'),
    8: C('ロケット工場で', BACK_AGAIN(1), STAY),
    9: F(4, '木星の渦に乗って'),
    11: C('星くずの中で', BACK_AGAIN(1), STAY),
    12: C('土星の輪で', AGAIN, FWD(1)),
    13: B(2, 'すいせいの尾に流されて'),
    15: C('宇宙クジラの海で', SHORT(5, 2), STAY),
    16: K('静けさに見とれて'),
    18: C('流星群の前で', SHORT(4, 2), STAY),
    19: S('銀河の駅で逆向きの列車に乗ってしまい'),
    21: B(3, '海王星の風に押し戻されて'),
    22: K('基地でお茶をのんで'),
    23: C('星くずの市場で', BACK_AGAIN(1), STAY),
    24: W(28, 'ワープの門をくぐって'),
    25: C('青い星雲で', AGAIN, FWD(1)),
    26: C('たそがれの星で', AGAIN, FWD(1)),
    27: F(3, 'UFOに乗せてもらって'),
    29: B(4, 'ブラックホールに引っぱられて'),
    31: C('銀の隕石の分かれ道で', BACK_AGAIN(1), STAY),
    32: K('光の橋でうっとりして'),
    34: C('冷たい月で', AGAIN, FWD(2)),
    36: F(2, '金色のロケットに追いついて'),
    37: B(2, '遠くの灯りに見とれて'),
    38: C('星の渡し場で', AGAIN, FWD(1))
};

function buildSpace() {
    return SPACE.map(([name, icon], i) => cell(name, icon, SPACE_FX[i]));
}

export const BOARDS = {
    tokaido: {
        id: 'tokaido', title: '東海道五十三次', short: '東海道', theme: 'tokaido', start: '日本橋', goal: '三条大橋',
        blurb: '日本橋から京都の三条大橋まで。宿場町をめぐる道',
        cells: buildTokaido()
    },
    sweets: {
        id: 'sweets', title: 'お菓子の国', short: 'お菓子', theme: 'sweets', start: '入口', goal: 'お城',
        blurb: 'あまい道をたどって、お菓子のお城へ',
        cells: buildSweets()
    },
    space: {
        id: 'space', title: '宇宙旅行', short: '宇宙', theme: 'space', start: '地球', goal: '星',
        blurb: '地球から、はるかな星までの旅',
        cells: buildSpace()
    }
};

export const normalizeBoard = (id) => (Object.hasOwn(BOARDS, id) ? id : DEFAULT_BOARD);
export const boardOf = (id) => BOARDS[normalizeBoard(id)];
export const goalIndex = (board) => board.cells.length - 1;

// ---- ゴールの決まり ----
export const GOAL_RULES = ['bounce', 'exact'];
export const GOAL_RULE_LABELS = { bounce: '余った分は戻る', exact: 'ちょうどの目で着く' };
export const normalizeGoalRule = (id) => (GOAL_RULES.includes(id) ? id : 'bounce');

// サイコロの目 value で pos から進むと、どこに着くか
// 返す値：{ to, path（通るマス。1マスずつ）, kind: 'walk' | 'goal' | 'bounce' | 'blocked' }
//   bounce：ゴールを越えた分だけ戻る / exact：ちょうどでなければ動かない
export function landing(board, pos, value, rule) {
    const goal = goalIndex(board);
    const target = pos + value;
    if (target <= goal) {
        const path = [];
        for (let i = pos + 1; i <= target; i++) path.push(i);
        return { to: target, path, kind: target === goal ? 'goal' : 'walk' };
    }
    if (rule === 'exact') return { to: pos, path: [], kind: 'blocked' };
    const path = [];
    for (let i = pos + 1; i <= goal; i++) path.push(i);
    const back = goal - (target - goal);
    for (let i = goal - 1; i >= back; i--) path.push(i);
    return { to: back, path, kind: 'bounce' };
}

// 効果（または選んだ項目）の結果：{ to, skip, again }。進む効果はゴールの1つ手前まで、戻る効果はふりだしまで
export function outcomeOf(board, pos, opt) {
    const goal = goalIndex(board);
    let to = pos;
    if (Number.isInteger(opt?.to)) to = opt.to;
    else if (Number.isInteger(opt?.by)) to = Math.max(0, Math.min(goal - 1, pos + opt.by));
    return { to, skip: Number(opt?.skip) || 0, again: Boolean(opt?.again) };
}

// 効果を短く言う（マスの下・バナー・ログに使う）
export function describeOption(opt) {
    const parts = [];
    if (Number.isInteger(opt?.to)) parts.push(opt.to === 0 ? 'ふりだしに戻る' : 'ワープ');
    else if (opt?.by > 0) parts.push(`${opt.by}マス進む`);
    else if (opt?.by < 0) parts.push(`${-opt.by}マス戻る`);
    if (opt?.skip) parts.push(`${opt.skip === true ? 1 : opt.skip}回休み`);
    if (opt?.again) parts.push('もう1回振る');
    return parts.join('・') || 'そのまま';
}

export function describeFx(fx) {
    if (!fx) return '';
    return fx.type === 'choice' ? '2つから選ぶ' : describeOption(fx);
}

// マスの短い表示（4字ほど）
export function shortFx(fx) {
    if (!fx) return '';
    switch (fx.type) {
        case 'fwd': return `+${fx.by}`;
        case 'back': return `${fx.by}`;
        case 'start': return '最初へ';
        case 'warp': return 'ワープ';
        case 'skip': return '休み';
        case 'again': return 'もう1回';
        case 'choice': return 'えらぶ';
        default: return '';
    }
}

// 盤の整合性（テストと起動時の確かめ用）。問題の一覧を返す（空ならよい）
export function validateBoard(board) {
    const problems = [];
    const goal = goalIndex(board);
    if (board.cells.length < 20) problems.push('マスが少なすぎる');
    board.cells.forEach((c, i) => {
        if (!c.name || !c.icon) problems.push(`${i}：名前か絵がない`);
        const fx = c.fx;
        if (!fx) return;
        if (i === 0 || i === goal) problems.push(`${i}：ふりだしとゴールに効果は置けない`);
        const opts = fx.type === 'choice' ? fx.options : [fx];
        if (fx.type === 'choice' && opts.length !== 2) problems.push(`${i}：選ぶ効果は2つ`);
        opts.forEach(opt => {
            if (Number.isInteger(opt.to) && (opt.to < 0 || opt.to >= goal)) problems.push(`${i}：行き先が盤の外`);
            if (opt.by > 0 && i + 6 >= goal && fx.type === 'fwd') problems.push(`${i}：ゴールの近くに進む効果がある`);
        });
        if (!fx.say) problems.push(`${i}：ひとことがない`);
    });
    return problems;
}

// 進み方：さいころ（指定がなければこれ）か、1〜6の札を1枚ずつ使う
export const MOVE_RULES = ['dice', 'cards'];
export const MOVE_RULE_LABELS = { dice: 'さいころ', cards: '1〜6の札' };
export const normalizeMove = (value) => (value === 'cards' ? 'cards' : 'dice');
export const CARD_VALUES = [1, 2, 3, 4, 5, 6];
