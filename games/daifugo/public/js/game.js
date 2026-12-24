/**
 * 大富豪（大貧民）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋マーク」の2文字（例：'3S'・'TD'・'2H'）。T は10。マークは S♠・H♥・D♦・C♣。ジョーカーは 'JO'（1枚）
 * 席は時計回りに 0→1→2→…。
 *
 * ルール
 * - 3〜5人。ジョーカー1枚を入れた53枚を配りきる
 * - 強さは 3 < 4 < … < K < A < 2 < ジョーカー
 * - 出せる形：1枚、同じ数字の2枚以上、同じマークで数字が続く3枚以上（階段）。ジョーカーはどの札の代わりにもなる
 * - 場と同じ形・同じ枚数で、場より強い札を出す。出せない・出したくないときはパス（パスしても、番が回ればまた出せる）
 * - 階段は、場の階段のいちばん強い札より、出す階段のいちばん弱い札が強くなければならない
 * - ほかの全員がパスしたら場を流し、最後に出した人が好きな札から始める（その人があがっていたら、次の人から）
 * - 手札がなくなった順に、大富豪・富豪・（平民）・貧民・大貧民。順位の点（1位が 人数−1 点 … 最下位が 0 点）を足す
 * - 2ラウンド目からは、配ったあとに札を交換する：大貧民は強い2枚を大富豪へ、大富豪は好きな2枚を大貧民へ
 *   （4人以上は、貧民と富豪も1枚ずつ）。交換のあと、大貧民から始める。1ラウンド目は、ダイヤの3を持つ人から始める
 * - 決めたラウンド数（3 か 5）が終わったとき、点の合計が一番多い人の勝ち
 *
 * 切り替えられるルール（options.rules）
 * - stairs 階段：同じマークで数字が続く3枚以上をまとめて出せる
 * - revolution 革命：同じ数字を4枚以上出すと、強さが逆になる（ジョーカーはいちばん強いまま）。もう一度起きると戻る。ラウンドが終わると戻る
 * - eight 8切り：8を含む札を出すと、場を流して、出した人が続けて始める
 * - fall 都落ち：前のラウンドの大富豪が1位であがれなかったら、その場で大貧民になる
 * - bind 縛り：場と同じマークの札が続けて出たら、場が流れるまで、そのマークしか出せない
 * - spade3 スペ3返し：1枚のジョーカーには、スペードの3だけが勝てる（出すと場が流れる）
 * - jback 11バック：J を含む札を出すと、場が流れるまで強さが逆になる
 *
 * - give7 7渡し：7を出した枚数だけ、次の人へ好きな札を渡す（渡した札は、渡した人と受けた人だけに見える）
 * - throw10 10捨て：10を出した枚数だけ、好きな札を表にして捨てる
 * - skip5 5飛び：5を出した枚数だけ、次の人から順に飛ばす（自分に回ったら場を流す）
 * - rev9 9リバース：9を含む札を出すと、順番が逆回りになる（もう一度で戻る。ラウンドが終わると戻る）
 * - ban 禁止上がり：ジョーカー・8（8切りのとき）・いちばん強い数字（2。強さが逆なら3）を含む札で上がると、反則で最下位
 *
 * 細かい所で決めたこと
 * - 階段では革命は起きない。8切りと11バックは、階段に入っていても起きる（ジョーカーを8やJの代わりにしたときは起きない）
 * - あがりの札に制限はない（ジョーカーや8で上がってもよい）
 * - ジョーカーを端に足した階段は、今の強さでいちばん強くなる並びとして数える
 * - 都落ちした人の手札は、表にして捨てる
 * - 点の合計が一番多い人が複数いたら、その全員を勝ちとする
 *
 * 2人ずつのチーム戦（options.team。4人のときだけ）
 * - 向かい合う2人（席 0・2 と 1・3）が味方。順位・交換・都落ちは、個人戦と同じ
 * - 2人の順位の点の合計が多いチームの、2人とも勝ち（同点なら4人とも）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 5;
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A', '2'];
export const JOKER = 'JO';
export const JOKER_RANK = 13;
export const DECK = [...SUITS.flatMap(s => RANKS.map(r => r + s)), JOKER];
export const FIRST_CARD = '3D';   // 1ラウンド目は、これを持つ人から始める
export const SPADE3 = '3S';
export const REVOLUTION_COUNT = 4;
export const SEQUENCE_MIN = 3;
export const ROUND_CHOICES = [3, 5];
export const DEFAULT_ROUNDS = 3;
export const TEAM_PLAYERS = 4;    // チーム戦の人数
export const partnerOf = (seat) => (seat + 2) % TEAM_PLAYERS;
// チームの点の合計 [席0・2の組, 席1・3の組]。scores は席ごとの点
export const teamTotals = (scores) => [scores[0] + scores[2], scores[1] + scores[3]];
// 切り替えられるルール（名前と、既定で使うか）
export const RULES = {
    revolution: { label: '革命', default: true },
    eight: { label: '8切り', default: true },
    fall: { label: '都落ち', default: true },
    stairs: { label: '階段', default: true },
    bind: { label: '縛り', default: false },
    spade3: { label: 'スペ3返し', default: false },
    jback: { label: '11バック', default: false },
    give7: { label: '7渡し', default: false, added: true },
    throw10: { label: '10捨て', default: false, added: true },
    skip5: { label: '5飛び', default: false, added: true },
    rev9: { label: '9リバース', default: false, added: true },
    ban: { label: '禁止上がり', default: false, added: true }
};
// 名前つきの組（ルールをまとめて切り替える。個々のルールは、そのあとも変えられる）
const presetRules = (on) => Object.fromEntries(Object.keys(RULES).map(key => [key, on(key)]));
export const PRESETS = {
    beginner: { label: '入門', rules: presetRules(() => false) },
    standard: { label: 'ふつう', rules: presetRules(key => RULES[key].default) },
    full: { label: '全部入り', rules: presetRules(() => true) }
};
// 今のルールと同じ組の名前（どれでもなければ null）
export const presetOf = (rules) => Object.keys(PRESETS).find(name => Object.keys(RULES).every(key => PRESETS[name].rules[key] === rules[key])) ?? null;
const MAX_LOGS = 300;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目
// pick：7渡し・10捨てで選ぶ札
export const COMMAND_FIELDS = { give: ['cards'], play: ['cards'], pass: [], pick: ['cards'] };

// 札を出して選ぶことになる特殊札（実際の札だけを数える。ジョーカーが代わりをした分は数えない）
const PICKS = [{ type: 'give7', rank: '7' }, { type: 'throw10', rank: 'T' }];
const countRank = (cards, rank) => cards.filter(c => c !== JOKER && c[0] === rank).length;
export const picksOf = (cards, rules) => PICKS.filter(p => rules[p.type]).map(p => ({ type: p.type, count: countRank(cards, p.rank) })).filter(p => p.count > 0);

// 禁止上がりの札を含むか。reversed：出すときの強さが逆か
export const isBannedFinish = (cards, rules, reversed) => Boolean(rules.ban) && cards.some(c => c === JOKER
    || (rules.eight && c[0] === '8') || c[0] === (reversed ? '3' : '2'));

const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };

export const isJoker = (card) => card === JOKER;
export const suitOf = (card) => (card === JOKER ? null : card[1]);
export const rankOf = (card) => (card === JOKER ? JOKER_RANK : RANKS.indexOf(card[0])); // 0（3）〜12（2）、ジョーカーは13
export const rankLabel = (card) => (card === JOKER ? 'ジョーカー' : card[0] === 'T' ? '10' : card[0]);
export const cardText = (card) => (card === JOKER ? 'ジョーカー' : `${SUIT_MARKS[card[1]]}${rankLabel(card)}`);
const isCard = (card) => typeof card === 'string' && DECK.includes(card);

// 手札の並び（弱い順。同じ数字はマークの順。ジョーカーは最後）
export const sortCards = (cards) => [...cards].sort((a, b) => rankOf(a) - rankOf(b) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)));

export function normalizeRules(rules = {}) {
    const result = {};
    for (const [key, { default: fallback }] of Object.entries(RULES)) {
        const value = rules?.[key];
        result[key] = value === true || value === 'on' ? true : value === false || value === 'off' ? false : fallback;
    }
    return result;
}

// 対局の記録には、あとから足したルールは使うときだけ入れる（前の記録と同じ形にする）
const recordedRules = (rules) => Object.fromEntries(Object.entries(rules).filter(([key, on]) => on || !RULES[key].added));

export const normalizeRounds = (rounds) => (ROUND_CHOICES.includes(Number(rounds)) ? Number(rounds) : DEFAULT_ROUNDS);

// 順位ごとの呼び名
export function titlesFor(count) {
    if (count <= 3) return ['大富豪', '平民', '大貧民'];
    if (count === 4) return ['大富豪', '富豪', '貧民', '大貧民'];
    return ['大富豪', '富豪', '平民', '貧民', '大貧民'];
}

// 順位の点（1位が 人数−1 点、最下位が 0 点）
export const pointsFor = (place, count) => count - 1 - place;

// 交換の組（前のラウンドの順位から）。[もらう人, 渡す人, 枚数]
export function exchangePairs(ranking) {
    const n = ranking.length;
    const pairs = [{ rich: ranking[0], poor: ranking[n - 1], count: 2 }];
    if (n >= 4) pairs.push({ rich: ranking[1], poor: ranking[n - 2], count: 1 });
    return pairs;
}

// a が b より強いか（reversed：革命や11バックで逆になっている）
const stronger = (a, b, reversed) => (reversed ? a < b : a > b);

/**
 * 札の組が、出せる形かを調べる。形でなければ null
 * 返す値：{ type: 'single'・'group'・'seq', count, rank（single・group）, low・high（seq）, suits（ジョーカー以外のマーク）, joker, cards }
 */
export function analyzePlay(cards, reversed = false) {
    if (!Array.isArray(cards) || cards.length === 0 || !cards.every(isCard) || new Set(cards).size !== cards.length) return null;
    const real = cards.filter(c => c !== JOKER);
    const joker = real.length !== cards.length;
    const count = cards.length;
    const base = { count, joker, suits: real.map(suitOf).sort(), cards: sortCards(cards) };
    if (count === 1) return { ...base, type: 'single', rank: rankOf(cards[0]) };
    const ranks = real.map(rankOf).sort((a, b) => a - b);
    if (ranks.every(r => r === ranks[0])) return { ...base, type: 'group', rank: ranks[0] };
    if (count < SEQUENCE_MIN || new Set(base.suits).size !== 1 || new Set(ranks).size !== ranks.length) return null;
    const low = ranks[0];
    const high = ranks.at(-1);
    const span = high - low + 1;
    // ジョーカーなしで続いている。または、ジョーカーが間の1枚を埋める
    if (span === count) return { ...base, type: 'seq', low, high };
    // ジョーカーを端に足す。今の強さで強くなる側に足す（足せなければ反対側）
    if (joker && span === count - 1) {
        const top = RANKS.length - 1;
        if (reversed) return low > 0 ? { ...base, type: 'seq', low: low - 1, high } : { ...base, type: 'seq', low, high: high + 1 };
        return high < top ? { ...base, type: 'seq', low, high: high + 1 } : { ...base, type: 'seq', low: low - 1, high };
    }
    return null;
}

// small が big から1枚除いたものか、同じか（マークの並びを比べる）
function suitsFit(small, big) {
    const rest = [...big];
    for (const suit of small) {
        const i = rest.indexOf(suit);
        if (i < 0) return false;
        rest.splice(i, 1);
    }
    return true;
}

// 縛りのマーク。場の札 prev に続けて play を出したとき、同じマークなら、そのマークの並びを返す（ジョーカーはどのマークにもなる）
export function lockFrom(prev, play) {
    if (!prev || prev.type !== play.type || prev.count !== play.count) return null;
    if (prev.suits.length === 0 || play.suits.length === 0) return null; // ジョーカー1枚では縛らない
    if (!prev.joker && !play.joker) return prev.suits.join() === play.suits.join() ? [...prev.suits] : null;
    const [full, part] = prev.joker ? [play, prev] : [prev, play];
    if (full.joker) return null;
    return suitsFit(part.suits, full.suits) ? [...full.suits] : null;
}

// 縛りのマークに合っているか
export const fitsLock = (play, lock) => (play.joker ? suitsFit(play.suits, lock) : play.suits.join() === lock.join());

// ctx：{ field: 場の札（なければ null）, reversed: 強さが逆か, lock: 縛りのマーク（なければ null）, rules }
// 出せない理由を返す（出せるなら null）
export function whyNot(play, ctx) {
    if (!play) return 'その組み合わせは出せません';
    const { field, reversed, lock, rules } = ctx;
    if (play.type === 'seq' && rules.stairs === false) return '階段はなしのルールです';
    if (!field) return null;
    if (play.type !== field.type || play.count !== field.count) return `場と同じ形（${shapeText(field)}）で出します`;
    if (field.type === 'single' && field.rank === JOKER_RANK) {
        return rules.spade3 && play.cards[0] === SPADE3 ? null : 'ジョーカーより強い札はありません';
    }
    if (lock && !fitsLock(play, lock)) return `縛りです。${lock.map(s => SUIT_MARKS[s]).join('')} だけ出せます`;
    if (play.type === 'single' && play.rank === JOKER_RANK) return null;
    const wins = play.type === 'seq'
        ? (reversed ? play.high < field.low : play.low > field.high)
        : stronger(play.rank, field.rank, reversed);
    return wins ? null : '場より強い札を出します';
}

export const shapeText = (play) => (play.type === 'single' ? '1枚' : play.type === 'group' ? `同じ数字の${play.count}枚` : `${play.count}枚の階段`);

// 手札から作れる形をすべて挙げる（札の組の配列）
export function enumeratePlays(hand) {
    const joker = hand.includes(JOKER);
    const real = hand.filter(c => c !== JOKER);
    const sets = new Map();
    const add = (cards) => {
        const sorted = sortCards(cards);
        sets.set(sorted.join(' '), sorted);
    };
    hand.forEach(card => add([card]));
    // 同じ数字
    RANKS.forEach((_, rank) => {
        const same = real.filter(c => rankOf(c) === rank);
        for (let mask = 1; mask < 1 << same.length; mask++) {
            const picked = same.filter((_, i) => mask & (1 << i));
            if (picked.length >= 2) add(picked);
            if (joker) add([...picked, JOKER]);
        }
    });
    // 階段
    SUITS.forEach(suit => {
        const has = RANKS.map(r => real.includes(r + suit));
        for (let start = 0; start + SEQUENCE_MIN <= RANKS.length; start++) {
            let missing = 0;
            for (let end = start; end < RANKS.length; end++) {
                if (!has[end]) missing++;
                if (missing > (joker ? 1 : 0)) break;
                if (end - start + 1 < SEQUENCE_MIN) continue;
                const cards = [];
                for (let r = start; r <= end; r++) if (has[r]) cards.push(RANKS[r] + suit);
                if (missing === 1) cards.push(JOKER);
                add(cards);
            }
        }
    });
    return [...sets.values()];
}

// 今出せる形をすべて挙げる（analyzePlay の形の配列）
export function legalPlays(hand, ctx) {
    return enumeratePlays(hand).map(cards => analyzePlay(cards, ctx.reversed)).filter(play => play && whyNot(play, ctx) === null);
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, rules, rounds, cpuLevel, team }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, rules: recordedRules(normalizeRules(options.rules)), rounds: normalizeRounds(options.rounds) };
        // オンライン対戦の CPU の強さ（ルールには関わらない。保存して、読み込んだあとも同じ強さで続ける）
        if (typeof options.cpuLevel === "string") this.options.cpuLevel = options.cpuLevel;
        // チーム戦は4人のときだけ（個人戦の保存は、今までと同じ形にする）
        this.team = options.team === true && players.length === TEAM_PLAYERS;
        if (this.team) this.options.team = true;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            hand: [], score: 0, out: false, place: null
        }));
        this.round = 0;
        this.phase = 'play';         // exchange：交換の札を選ぶ / play：出す / end：終わり
        this.turn = null;
        this.field = null;           // 場の札（analyzePlay の形に seat を足したもの）
        this.revolution = false;     // 革命（ラウンドの終わりまで）
        this.jback = false;          // 11バック（場が流れるまで）
        this.lock = null;            // 縛りのマーク（場が流れるまで）
        this.passes = [];            // 場の札が出てからパスした席
        this.played = [];            // このラウンドで表になった札
        this.finished = [];          // あがった席（順）
        this.fallen = null;          // 都落ちした席
        this.dropped = [];           // 最下位に落ちた席（都落ち・反則上がり。落ちた順に下から並ぶ）
        this.fouled = [];            // 禁止上がりで反則になった席
        this.reverse = false;        // 9リバース（ラウンドの終わりまで）
        this.pending = null;         // 7渡し・10捨てで札を選んでいる間 { seat, queue, after, banned }
        this.ranking = null;         // 前のラウンドの順位（席の配列）
        this.tribute = [];           // 交換の組 [{ rich, poor, count, fromPoor, fromRich }]
        this.winners = [];
        this.history = [];          // 終わったラウンドの順位と点 [{ ranking, added }]（最後の結果に出す。記録の再現で作り直す）
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.deal();
    }

    isOver() {
        return this.phase === 'end';
    }

    get count() {
        return this.players.length;
    }

    // 今操作が必要な人
    actors() {
        if (this.phase === 'exchange') return this.tribute.filter(t => t.fromRich === null).map(t => t.rich);
        if (this.phase === 'play') return [this.turn];
        return [];
    }

    activeSeats() {
        return this.players.filter(p => !p.out).map(p => p.id);
    }

    nextActive(seat) {
        for (let i = 1; i <= this.count; i++) {
            const next = (seat + (this.reverse ? this.count - i : i)) % this.count;
            if (!this.players[next].out) return next;
        }
        return null;
    }

    // 出せるかを決める材料（画面と CPU も同じ形を使う）
    context() {
        return { field: this.field, reversed: this.revolution !== this.jback, lock: this.lock, rules: this.options.rules };
    }

    legalFor(seat) {
        if (this.phase !== 'play' || this.pending || seat !== this.turn) return [];
        return legalPlays(this.players[seat].hand, this.context());
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handler = { exchange: { give: this.give }, play: { play: this.play, pass: this.pass, pick: this.pick } }[this.phase]?.[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = Array.isArray(command[key]) ? [...command[key]] : command[key]; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'give', cards }：交換で渡す札を選ぶ（大富豪は2枚、富豪は1枚）。そろったら、まとめて渡す
    give(seat, { cards }) {
        const t = this.tribute.find(x => x.rich === seat);
        if (!t) return this.fail('渡す札を選ぶ番ではありません');
        if (t.fromRich !== null) return this.fail('もう選んでいます');
        const hand = this.players[seat].hand;
        if (!Array.isArray(cards) || cards.length !== t.count || new Set(cards).size !== t.count) return this.fail(`${t.count}枚を選んでください`);
        if (!cards.every(c => hand.includes(c))) return this.fail('持っていない札です');
        t.fromRich = sortCards(cards);
        this.emit({ type: 'giveReady', seat });
        if (this.tribute.every(x => x.fromRich !== null)) this.exchange();
        return true;
    }

    // { type: 'play', cards }：手番の人が札を出す
    play(seat, { cards }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.pending) return this.fail('渡す札か捨てる札を選んでください');
        const player = this.players[seat];
        if (!Array.isArray(cards) || cards.length === 0 || new Set(cards).size !== cards.length) return this.fail('出す札を選んでください');
        if (!cards.every(c => player.hand.includes(c))) return this.fail('持っていない札です');
        const ctx = this.context();
        const play = analyzePlay(cards, ctx.reversed);
        const why = whyNot(play, ctx);
        if (why) return this.fail(why);

        const { rules } = this.options;
        const prev = this.field;
        player.hand = player.hand.filter(c => !cards.includes(c));
        this.played.push(...play.cards);
        this.field = { seat, ...play };
        this.passes = [];
        const real = play.cards.filter(c => c !== JOKER);
        const fx = {};
        if (prev && prev.type === 'single' && prev.rank === JOKER_RANK) fx.spade3 = true;
        if (rules.revolution && play.type === 'group' && play.count >= REVOLUTION_COUNT) {
            this.revolution = !this.revolution;
            fx.revolution = this.revolution ? 'on' : 'off';
        }
        if (rules.jback && !this.jback && real.some(c => c[0] === 'J')) {
            this.jback = true;
            fx.jback = true;
        }
        if (rules.bind && !this.lock) {
            const lock = lockFrom(prev, play);
            if (lock) {
                this.lock = lock;
                fx.bind = true;
            }
        }
        if (rules.eight && real.some(c => c[0] === '8')) fx.eight = true;
        const skip = rules.skip5 ? countRank(play.cards, '5') : 0;
        if (skip) fx.skip5 = true;
        if (rules.rev9 && countRank(play.cards, '9')) {
            this.reverse = !this.reverse;
            fx.rev9 = true;
        }
        const banned = isBannedFinish(play.cards, rules, ctx.reversed);
        const out = player.hand.length === 0;
        this.emit({ type: 'play', seat, cards: [...play.cards], shape: play.type, fx, out });
        this.log(`${player.name}：${play.cards.map(cardText).join(' ')}${this.fxText(fx)}`);
        const after = { flush: fx.eight ? 'eight' : fx.spade3 ? 'spade3' : null, skip };
        if (out) {
            if (banned ? this.foul(seat) : this.finish(seat)) return true;
        } else {
            const queue = picksOf(play.cards, rules);
            if (queue.length) {
                this.pending = { seat, queue, after, banned };
                return true;
            }
        }
        this.advance(seat, after);
        return true;
    }

    // 札を出し終えたあとの番。after：{ flush: 場を流す理由, skip: 飛ばす人数 }
    advance(seat, { flush, skip }) {
        if (flush) return this.flush(flush);
        let next = this.nextActive(seat);
        for (let i = 0; i < skip; i++) next = this.nextActive(next);
        this.turn = next;
        if (skip && next === seat && !this.players[seat].out) this.flush('skip');
    }

    // { type: 'pick', cards }：7渡し・10捨ての札を選ぶ。枚数は、出した7（10）の数（手札が少なければ全部）
    pick(seat, { cards }) {
        const { pending } = this;
        if (!pending || pending.seat !== seat) return this.fail('札を選ぶ番ではありません');
        const player = this.players[seat];
        const { type, count } = pending.queue[0];
        const need = Math.min(count, player.hand.length);
        if (!Array.isArray(cards) || cards.length !== need || new Set(cards).size !== need) return this.fail(`${need}枚を選んでください`);
        if (!cards.every(c => player.hand.includes(c))) return this.fail('持っていない札です');
        const chosen = sortCards(cards);
        pending.queue.shift();
        if (type === 'give7') {
            const to = this.nextActive(seat);
            this.move(seat, to, chosen);
            // 中身はイベントにだけ入れ、ビューで渡した人と受けた人のほかには伏せる。記録の行には枚数だけ
            this.emit({ type: 'hand7', seat, moves: [{ from: seat, to, cards: chosen }], hands: this.hands() });
            this.log(`${player.name}：7渡しで${this.players[to].name}へ${need}枚`);
        } else {
            player.hand = player.hand.filter(c => !chosen.includes(c));
            this.played.push(...chosen);
            this.emit({ type: 'discard', seat, cards: chosen });
            this.log(`${player.name}：10捨てで${chosen.map(cardText).join(' ')}`);
        }
        const out = player.hand.length === 0;
        if (!out && pending.queue.length) return true;
        this.pending = null;
        if (out && (pending.banned ? this.foul(seat) : this.finish(seat))) return true;
        this.advance(seat, pending.after);
        return true;
    }

    fxText(fx) {
        const words = [];
        if (fx.revolution) words.push(fx.revolution === 'on' ? '革命' : '革命返し');
        if (fx.eight) words.push('8切り');
        if (fx.spade3) words.push('スペ3返し');
        if (fx.jback) words.push('11バック');
        if (fx.skip5) words.push('5飛び');
        if (fx.rev9) words.push('9リバース');
        if (fx.bind) words.push('縛り');
        return words.length > 0 ? `（${words.join('・')}）` : '';
    }

    // { type: 'pass' }：出さずに次の人へ。ほかの全員がパスしたら場を流す
    pass(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.pending) return this.fail('渡す札か捨てる札を選んでください');
        if (!this.field) return this.fail('場に札がないときは、パスできません');
        if (!this.passes.includes(seat)) this.passes.push(seat);
        this.emit({ type: 'pass', seat });
        const others = this.activeSeats().filter(s => s !== this.field.seat);
        if (others.every(s => this.passes.includes(s))) this.flush('pass');
        else this.turn = this.nextActive(seat);
        return true;
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        const deck = shuffle([...DECK], this.random);
        const start = Math.floor(this.random() * this.count);
        this.players.forEach(p => {
            p.hand = [];
            p.out = false;
            p.place = null;
        });
        deck.forEach((card, i) => this.players[(start + i) % this.count].hand.push(card));
        this.players.forEach(p => { p.hand = sortCards(p.hand); });
        this.field = null;
        this.revolution = false;
        this.jback = false;
        this.lock = null;
        this.passes = [];
        this.played = [];
        this.finished = [];
        this.fallen = null;
        this.dropped = [];
        this.fouled = [];
        this.reverse = false;
        this.pending = null;
        this.tribute = [];
        this.turn = null;
        this.log(`第${this.round}ラウンド`);
        if (!this.ranking) {
            this.phase = 'play';
            this.emit({ type: 'deal', round: this.round, hands: this.hands() });
            return this.startPlay(this.players.find(p => p.hand.includes(FIRST_CARD)).id);
        }
        // 2ラウンド目から：貧しい側は、強い札を先に渡す。富む側は、それを見てから渡す札を選ぶ
        this.phase = 'exchange';
        this.emit({ type: 'deal', round: this.round, hands: this.hands() });
        this.tribute = exchangePairs(this.ranking).map(({ rich, poor, count }) => {
            const fromPoor = sortCards(this.players[poor].hand).slice(-count);
            this.move(poor, rich, fromPoor);
            return { rich, poor, count, fromPoor, fromRich: null };
        });
        this.emit({ type: 'tribute', moves: this.tribute.map(t => ({ from: t.poor, to: t.rich, cards: [...t.fromPoor] })), hands: this.hands() });
    }

    move(from, to, cards) {
        this.players[from].hand = this.players[from].hand.filter(c => !cards.includes(c));
        this.players[to].hand = sortCards([...this.players[to].hand, ...cards]);
    }

    hands() {
        return this.players.map(p => [...p.hand]);
    }

    exchange() {
        this.tribute.forEach(t => this.move(t.rich, t.poor, t.fromRich));
        this.emit({ type: 'exchange', moves: this.tribute.map(t => ({ from: t.rich, to: t.poor, cards: [...t.fromRich] })), hands: this.hands() });
        this.log('札を交換しました');
        this.phase = 'play';
        this.startPlay(this.ranking.at(-1));
    }

    startPlay(leader) {
        this.turn = leader;
        this.emit({ type: 'lead', seat: leader });
    }

    // 場を流す。最後に出した人から始める（あがっていたら次の人）
    flush(reason) {
        const owner = this.field.seat;
        this.field = null;
        this.jback = false;
        this.lock = null;
        this.passes = [];
        this.turn = this.players[owner].out ? this.nextActive(owner) : owner;
        this.emit({ type: 'flush', reason, leader: this.turn });
    }

    // seat があがった。ラウンドが終わったら true
    finish(seat) {
        const player = this.players[seat];
        player.out = true;
        player.place = this.finished.length;
        this.finished.push(seat);
        this.emit({ type: 'out', seat, place: player.place });
        this.log(`${player.name}があがりました（${player.place + 1}位）`);
        // 都落ち：前のラウンドの大富豪が1位を取れなかったら、その場で最下位
        if (this.options.rules.fall && this.ranking && this.finished.length === 1) {
            const king = this.players[this.ranking[0]];
            if (king.id !== seat && !king.out) {
                this.fallen = king.id;
                this.drop(king.id);
                this.emit({ type: 'fall', seat: king.id });
                this.log(`${king.name}は都落ちです`);
            }
        }
        return this.closeRound();
    }

    // 最下位に落とす（残りの手札は表にして捨てる）
    drop(seat) {
        const player = this.players[seat];
        player.out = true;
        player.place = this.count - 1 - this.dropped.length;
        this.dropped.push(seat);
        this.played.push(...player.hand);
        player.hand = [];
    }

    // 禁止上がりの反則。ラウンドが終わったら true
    foul(seat) {
        this.fouled.push(seat);
        this.drop(seat);
        this.emit({ type: 'foul', seat });
        this.log(`${this.players[seat].name}は禁止上がりの反則で、最下位です`);
        return this.closeRound();
    }

    // 手札を持つ人が1人になったら、ラウンドを終える（終えたら true）
    closeRound() {
        const active = this.activeSeats();
        if (active.length > 1) return false;
        // 残った1人が、残りの順位に入る
        active.forEach(id => {
            const last = this.players[id];
            last.out = true;
            last.place = this.finished.length;
            this.finished.push(id);
            this.played.push(...last.hand);
            last.hand = [];
        });
        this.finishRound();
        return true;
    }

    finishRound() {
        const ranking = [...this.finished, ...[...this.dropped].reverse()];
        const added = this.players.map(p => pointsFor(ranking.indexOf(p.id), this.count));
        this.players.forEach(p => { p.score += added[p.id]; });
        this.field = null;
        this.jback = false;
        this.lock = null;
        this.passes = [];
        this.pending = null;
        this.turn = null;
        this.ranking = ranking;
        this.history.push({ ranking: [...ranking], added: [...added] });
        this.emit({ type: 'roundEnd', round: this.round, ranking: [...ranking], added, fallen: this.fallen, ...(this.fouled.length ? { fouled: [...this.fouled] } : {}), scores: this.players.map(p => p.score) });
        const titles = titlesFor(this.count);
        this.log(`第${this.round}ラウンドの結果：${ranking.map((id, i) => `${titles[i]} ${this.players[id].name}`).join('、')}`);
        if (this.round >= this.options.rounds) return this.endGame();
        this.deal();
    }

    endGame() {
        this.phase = 'end';
        let scores = this.players.map(p => p.score);
        if (this.team) {
            const totals = teamTotals(scores);
            scores = scores.map((_, seat) => totals[seat % 2]);
        }
        const best = Math.max(...scores);
        this.winners = this.players.filter(p => scores[p.id] === best).map(p => p.id);
        this.emit({ type: 'end', winners: [...this.winners], scores: this.players.map(p => p.score) });
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の勝ちです`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            ...(this.team ? { team: true } : {}),
            phase: this.phase,
            round: this.round,
            rounds: this.options.rounds,
            rules: { ...this.options.rules },
            turn: this.turn,
            field: this.field ? { ...this.field, cards: [...this.field.cards], suits: [...this.field.suits] } : null,
            revolution: this.revolution,
            jback: this.jback,
            lock: this.lock ? [...this.lock] : null,
            passes: [...this.passes],
            ...(this.reverse ? { reverse: true } : {}),
            ...(this.pending?.queue.length ? { pending: { seat: this.pending.seat, type: this.pending.queue[0].type, count: this.pending.queue[0].count, to: this.nextActive(this.pending.seat) } } : {}),
            ranking: this.ranking ? [...this.ranking] : null,
            waiting: this.phase === 'exchange' ? this.tribute.filter(t => t.fromRich === null).map(t => t.rich) : [],
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, out: p.out, place: p.place,
                fallen: this.fallen === p.id, ...(this.fouled.includes(p.id) ? { foul: true } : {}), title: this.ranking ? this.ranking.indexOf(p.id) : null, score: p.score
            }))
        };
    }

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState() });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    // これまでに記録した行の数（前を捨てても減らない。オンラインで新しい行だけを送る番号）
    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) this.logDropped += this.logs.splice(0, this.logs.length - MAX_LOGS).length;
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    // 保存する形（参加者・設定・操作の記録）。オンライン対戦のサーバーもこの形で保存する
    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: structuredClone(this.options),
            commands: structuredClone(this.commands)
        };
    }

    // 操作の記録から同じゲームを作り直す
    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) {
                throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            }
        });
        return game;
    }
}
