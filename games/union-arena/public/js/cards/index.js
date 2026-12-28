/**
 * カードの表とデッキ（項目は README.md）。画面とサーバーで同じファイルを使う
 * 数値と効果は公式のカードページで確かめた（出典は README.md）。効果の説明の文は、部品から画面が組み立てる
 */
// 公式のカードページ（公式サイトは、ほかのサイトでの画像の表示を止めているので、絵はここで見てもらう）
const PAGES = 'https://www.unionarena-tcg.com/jp/cardlist/detail_iframe.php?card_no=';

/** 1作品分の表を作る。rows は [末尾, 枚数, 定義] の並び */
function build(prefix, work, color, rows) {
    const cards = {};
    const list = [];
    for (const [no, count, card] of rows) {
        const id = `${prefix}-${no}`;
        cards[id] = { work, color, ap: 1, page: PAGES + id, ...card };
        for (let i = 0; i < count; i++) list.push(id);
    }
    return { cards, list };
}

const chara = (name, need, bp, energy, extra = {}) => ({ type: 'character', name, need, bp, energy, traits: [], keywords: {}, ...extra });
const field = (name, need, energy, extra = {}) => ({ type: 'field', name, need, energy, ...extra });
const event = (name, need, effect, extra = {}) => ({ type: 'event', name, need, effect, ...extra });

// 2作品に共通の効果
const readyEnergy = [{ when: { self: 'active' }, energy: 1 }];
const burst = { rest: true, once: true, steps: [{ op: 'selfEnergy', n: 1 }, { op: 'retireSelfAtMainEnd' }] };
const swapBack = [{ op: 'returnAlly', maxNeed: 1, elseSelf: true }];

const GON = 'ゴン＝フリークス';
const hunter = build('UA03ST/HTR-1', 'hunter', 'green', [
    ['070', 4, chara('凶狸狐', 2, 2000, 1, { onPlay: [{ op: 'draw', n: 1 }] })],
    ['072', 4, chara('クラピカ', 3, 3000, 2, { aura: [{ when: { energyAtLeast: 6 }, bp: 1000 }] })],
    ['075', 4, chara(GON, 0, 1500, 1, { trigger: 'get' })],
    ['079', 4, chara('サトツ', 0, 1000, 1, { main: burst })],
    ['083', 2, chara('トンパ', 1, 2000, 1, { onPlay: [{ op: 'boost', bp: -1000, side: 'foe', area: 'any', minBp: 1500, upTo: true }] })],
    ['085', 2, chara('ネテロ', 2, 2500, 1, { aura: readyEnergy })],
    ['090', 2, chara('レオリオ', 1, 1500, 2, { onPlay: swapBack })],
    ['097', 2, event('釣り竿', 3, [{ op: 'bounce', maxBp: 'allyMax', orRetireIf: { ally: GON } }], { trigger: 'special' })],
    ['099', 2, event('ハンターライセンス', 3, [{ op: 'readyAp', n: 2 }], { trigger: 'final' })],
    ['101', 2, chara(GON, 3, 3000, 1, { aura: [{ when: { bpAtLeast: 4000 }, keywords: { impact: 1 } }], trigger: 'active' })],
    ['102', 2, chara(GON, 5, 4000, 1, { raid: { name: GON }, keywords: { impact: 1 }, onPlay: [{ op: 'boostAll', bp: 1000 }], trigger: 'raid' })],
    ['103', 4, chara('船長', 0, 2000, 1)],
    ['104', 4, chara('ミト', 0, 500, 1, { onPlay: [{ op: 'boost', bp: 1000, side: 'ally', area: 'any', other: true, upTo: true }], trigger: 'active' })],
    ['105', 4, chara('レオリオ', 3, 3000, 2, { trigger: 'active' })],
    ['106', 2, chara('キルア＝ゾルディック', 5, 4000, 1, { ap: 2, traits: ['ゾルディック家'], onPlay: [{ op: 'retire', maxBp: 'otherAllyMax', upTo: true }] })],
    ['107', 2, chara('ヒソカ', 6, 5000, 1, { ap: 2, traits: ['幻影旅団'], keywords: { impact: 1, damage: 2 }, trigger: 'get' })],
    ['108', 2, field('くじら島', 2, 1, { aura: [{ when: { ally: GON }, energy: 1 }], trigger: 'get' })],
    ['109', 2, event('ジンの写真', 2, [{ op: 'look', n: 5, take: { upTo: 1, type: 'character' }, rest: 'bottom', drawIfName: GON }], { trigger: 'draw' })]
]);

const LELOUCH = 'ルルーシュ・ランペルージ';
const KALLEN = '紅月 カレン';
const KNIGHTS = '黒の騎士団';
const KMF = 'KMF';
const knight = (name, need, bp, energy, extra) => chara(name, need, bp, energy, { traits: [KNIGHTS], ...extra });
const geass = build('UA01ST/CGH-1', 'geass', 'purple', [
    ['001', 2, knight('扇 要', 2, 2500, 1, { aura: readyEnergy })],
    ['002', 4, knight(KALLEN, 0, 1500, 1, { trigger: 'get' })],
    ['005', 4, knight('C.C.', 0, 1000, 1, { main: burst })],
    ['008', 2, knight('皇 神楽耶', 1, 1500, 2, { onPlay: swapBack })],
    ['011', 4, knight('ディートハルト・リート', 0, 2000, 1, { onPlay: [{ op: 'peek' }] })],
    ['015', 4, knight(LELOUCH, 3, 3000, 2, { onPlay: [{ op: 'boost', bp: 0, side: 'ally', area: 'any', upTo: true, unblockableBelow: 2000 }], trigger: 'active' })],
    ['029', 2, event('合衆国日本', 3, [{ op: 'readyAp', n: 2 }], { trigger: 'final' })],
    ['030', 2, event('絶対遵守のギアス', 4, [{ op: 'retire', maxBp: 5000 }, { op: 'readyAp', n: 1, if: { ally: LELOUCH } }], { ap: 2, trigger: 'special' })],
    ['033', 2, event('チェックメイト', 2, [{ op: 'boost', bp: 2000, side: 'ally', area: 'front' }, { op: 'boost', bp: 0, same: true, impactPlus: 1, if: { ally: LELOUCH } }], { trigger: 'active' })],
    ['101', 4, knight(KALLEN, 3, 3000, 2, { trigger: 'active' })],
    ['102', 2, knight('C.C.', 4, 4000, 1, { ap: 2, onPlay: [{ op: 'recover', color: 'purple', type: 'character', upTo: 1 }], trigger: 'active' })],
    ['103', 2, knight(LELOUCH, 4, 3000, 2, { ap: 2, onPlay: [{ op: 'boost', bp: -3000, side: 'foe', area: 'front', upTo: true }], trigger: 'draw' })],
    ['104', 4, knight('玉城 真一郎', 0, 2000, 1)],
    ['105', 4, knight('ラクシャータ・チャウラー', 1, 2000, 1, { onPlay: [{ op: 'look', n: 4, take: { upTo: 1, trait: KMF }, rest: 'bottom', discardIfTaken: 1 }] })],
    ['106', 2, knight('無頼', 3, 3500, 1, { traits: [KNIGHTS, KMF], raid: { trait: KNIGHTS }, onPlay: [{ op: 'draw', n: 1 }], trigger: 'get' })],
    ['107', 2, knight('紅蓮弐式', 5, 4000, 1, { traits: [KNIGHTS, KMF], raid: { name: KALLEN }, onPlay: [{ op: 'retire', maxBp: 3000, upTo: true }, { op: 'gain', keywords: { impact: 1 } }], trigger: 'raid' })],
    ['108', 2, field('トレーラー', 2, 1, { enterActive: true, main: { rest: true, steps: [{ op: 'boostAll', bp: 500, trait: KNIGHTS }] }, trigger: 'get' })],
    ['109', 2, event(KNIGHTS, 1, [{ op: 'look', n: 3, take: { upTo: 2, trait: KNIGHTS }, rest: 'bottom' }], { trigger: 'draw' })]
]);

export const CARDS = { ...hunter.cards, ...geass.cards };
export const DECKS = [
    { id: 'hunter', name: 'HUNTER×HUNTER', cards: hunter.list },
    { id: 'geass', name: 'コードギアス 反逆のルルーシュ', cards: geass.list }
];
