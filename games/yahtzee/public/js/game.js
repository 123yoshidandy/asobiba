/**
 * ヤッツィー（Yahtzee）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・（のちの）オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（出目はシードから決まる）
 *
 * ルール（Hasbro の Yahtzee の公式ルール）
 * - 1〜4人（1人ならハイスコアを目指す）。サイコロは5個。全員が13回ずつ手番を行う
 * - 手番では、サイコロを3回まで振れる。2回目と3回目は、残したいサイコロを選んで、ほかを振り直す
 * - 振り終えたら（途中でもよい）、得点表の空いている欄を1つ選んで記入する。条件に合わなければ0点
 * - 上段（1〜6の目）：その目の合計。上段の合計が63点以上なら、ボーナス35点
 * - 下段
 *   - スリーカード：同じ目が3個以上で、5個の合計
 *   - フォーカード：同じ目が4個以上で、5個の合計
 *   - フルハウス：3個と2個の組で25点
 *   - S・ストレート：4つ続いた目で30点
 *   - L・ストレート：5つ続いた目で40点
 *   - ヤッツィー：5個とも同じ目で50点
 *   - チャンス：5個の合計
 * - ヤッツィーボーナス：ヤッツィーの欄に50点を書いたあと、またヤッツィーを出したら、記入のたびに100点
 * - ジョーカー：ヤッツィーの欄が埋まっている（50点でも0点でも）ときにヤッツィーを出したら
 *   - その目の上段が空いていれば、そこに書く
 *   - 上段が埋まっていれば、下段の空いている欄に書く。フルハウス・ストレートも満点になる
 *   - 下段も埋まっていれば、空いている上段に0点で書く
 * - 合計点が一番高い人の勝ち。同点なら、その全員で勝ちを分け合う
 *
 * 「3列」（triple）
 * - 得点表の列が3つ（1倍・2倍・3倍）。全員が39回ずつ手番を行い、記入する欄と列を選ぶ
 * - 列の点は（上段＋上段ボーナス＋下段）×倍率。上段ボーナス・ジョーカー・ヤッツィーボーナスの条件は、列ごとに見る
 * - ヤッツィーボーナス（100点）は、倍にしない
 *
 * 「上から順」（inOrder。3列とも組み合わせられる）
 * - 記入できるのは、得点表の上から見て最初の空いている欄だけ（3列は列ごと）。条件に合わなくても、その欄に0点で書く
 * - ジョーカーで書ける欄が広がることはない（ヤッツィーボーナスの100点は入る）
 *
 * 「もらい目」（handoff。2人以上のときだけ）
 * - 前の人が記入したときの5個の出目を、1局に1度だけ、自分の1投目の代わりにもらえる（もらうと、残りの振り直しは2回）
 *
 * 「マキシ」（maxi。マキシ・ヤッツィー。3列とは組み合わせない）
 * - サイコロは6個。欄は20（上段6・下段14）で、全員が20回ずつ手番を行う
 * - 振れるのは1手番に3回。使わなかった回数は、その人の手元にたまり、あとの手番で足して振れる
 * - 上段の合計が84点以上なら、ボーナス100点。ヤッツィーボーナスとジョーカーはない
 * - 下段：ワンペア・ツーペア・スリーペア（違う目の組）、3・4・5カード（そろった分の合計）、S（1〜5で15点）・L（2〜6で20点）・F（1〜6で21点）ストレート、
 *   フルハウス（3個＋2個の合計）、ビラ（3個＋3個）、タワー（4個＋2個）、チャンス（6個の合計）、マキシ・ヤッツィー（6個とも同じで100点）
 *
 * 公式ルールにないので、次のように決めた
 * - 手番は席の順（席0から）。人数が多くても、全員が同じ回数なので、順番による差はない
 */

import { createSeed, createRandom } from './random.js';

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 4;
export const DICE = 5;
export const ROLLS = 3;
export const UPPER_BONUS_AT = 63;
export const UPPER_BONUS = 35;
export const YAHTZEE_BONUS = 100;
export const MAXI_DICE = 6;
export const MAXI_UPPER_BONUS_AT = 84;
export const MAXI_UPPER_BONUS = 100;
export const MAXI_YATZY = 100;
const MAX_LOGS = 200;
const MAX_EVENTS = 200;

export const UPPER = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes'];
export const LOWER = ['threeKind', 'fourKind', 'fullHouse', 'smallStraight', 'largeStraight', 'yahtzee', 'chance'];
export const CATEGORIES = [...UPPER, ...LOWER];
export const ROUNDS = CATEGORIES.length; // 13
export const MAXI_LOWER = ['onePair', 'twoPairs', 'threePairs', 'threeKind', 'fourKind', 'fiveKind', 'smallStraight', 'largeStraight', 'fullStraight', 'fullHouse', 'villa', 'tower', 'chance', 'yahtzee'];
export const MAXI_CATEGORIES = [...UPPER, ...MAXI_LOWER];
// 得点表がマキシのものか（欄で分かる）
export const isMaxiSheet = (scores) => Object.hasOwn(scores, 'tower');
export const bonusAtOf = (maxi) => (maxi ? MAXI_UPPER_BONUS_AT : UPPER_BONUS_AT);
export const upperBonusOf = (maxi) => (maxi ? MAXI_UPPER_BONUS : UPPER_BONUS);
export const TRIPLE_COLUMNS = 3;
export const CATEGORY_NAMES = {
    ones: '1の目', twos: '2の目', threes: '3の目', fours: '4の目', fives: '5の目', sixes: '6の目',
    threeKind: 'スリーカード', fourKind: 'フォーカード', fullHouse: 'フルハウス',
    smallStraight: 'S・ストレート', largeStraight: 'L・ストレート', yahtzee: 'ヤッツィー', chance: 'チャンス',
    onePair: 'ワンペア', twoPairs: 'ツーペア', threePairs: 'スリーペア', fiveKind: 'ファイブカード',
    fullStraight: 'F・ストレート', villa: 'ビラ（3・3）', tower: 'タワー（4・2）'
};
// 欄の名前。マキシの6個そろいは「マキシ・ヤッツィー」
export const nameOf = (category, maxi = false) => (maxi && category === 'yahtzee' ? 'マキシ・ヤッツィー' : CATEGORY_NAMES[category]);
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { roll: ['keep'], take: [], score: ['category'] }; // 3列のときは、score に column（0〜2）も記録する

// 得点表の列の並び。1列のときは scores だけ、3列のときは sheets（倍率は列の番号＋1）
export const sheetsOf = (player) => player.sheets ?? [player.scores];

// 上段の欄の目（ones → 1）
export const faceOf = (category) => UPPER.indexOf(category) + 1;

// 目ごとの個数（counts[1]〜counts[6]）
export function countsOf(dice) {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    dice.forEach(d => { counts[d]++; });
    return counts;
}

const sum = (dice) => dice.reduce((s, d) => s + d, 0);

export const isYahtzee = (dice) => dice.length === DICE && dice.every(d => d === dice[0]);

// 続いた目の一番長い長さ
function longestRun(counts) {
    let best = 0;
    let run = 0;
    for (let face = 1; face <= 6; face++) {
        run = counts[face] > 0 ? run + 1 : 0;
        best = Math.max(best, run);
    }
    return best;
}

// その欄に書いたときの点数（ヤッツィーボーナスは含まない）。joker：ジョーカーとして書く（フルハウス・ストレートを満点にする）
export function scoreFor(dice, category, joker = false) {
    if (dice.length === MAXI_DICE) return maxiScoreFor(dice, category);
    const counts = countsOf(dice);
    const most = Math.max(...counts);
    switch (category) {
        case 'threeKind': return most >= 3 ? sum(dice) : 0;
        case 'fourKind': return most >= 4 ? sum(dice) : 0;
        case 'fullHouse': return joker || (counts.includes(3) && counts.includes(2)) ? 25 : 0;
        case 'smallStraight': return joker || longestRun(counts) >= 4 ? 30 : 0;
        case 'largeStraight': return joker || longestRun(counts) >= 5 ? 40 : 0;
        case 'yahtzee': return most === 5 ? 50 : 0;
        case 'chance': return sum(dice);
        default: {
            const face = faceOf(category);
            if (face < 1) throw new Error(`知らない欄です: ${category}`);
            return counts[face] * face;
        }
    }
}

// マキシ：同じ目が need 個以上ある目を、大きい順に
const facesWith = (counts, need) => [6, 5, 4, 3, 2, 1].filter(face => counts[face] >= need);

// 3個＋2個のように、違う目で sizes の個数がそろう組の、一番高い合計（そろわなければ 0）
function bestSets(counts, [first, second]) {
    for (const a of facesWith(counts, first)) {
        const b = facesWith(counts, second).find(face => face !== a);
        if (b !== undefined) return a * first + b * second;
    }
    return 0;
}

function maxiScoreFor(dice, category) {
    const counts = countsOf(dice);
    const kind = (need) => (facesWith(counts, need)[0] ?? 0) * need;
    const pairs = (need) => {
        const faces = facesWith(counts, 2);
        return faces.length >= need ? faces.slice(0, need).reduce((s, face) => s + face * 2, 0) : 0;
    };
    const has = (faces) => faces.every(face => counts[face] > 0);
    switch (category) {
        case 'onePair': return pairs(1);
        case 'twoPairs': return pairs(2);
        case 'threePairs': return pairs(3);
        case 'threeKind': return kind(3);
        case 'fourKind': return kind(4);
        case 'fiveKind': return kind(5);
        case 'smallStraight': return has([1, 2, 3, 4, 5]) ? 15 : 0;
        case 'largeStraight': return has([2, 3, 4, 5, 6]) ? 20 : 0;
        case 'fullStraight': return has([1, 2, 3, 4, 5, 6]) ? 21 : 0;
        case 'fullHouse': return bestSets(counts, [3, 2]);
        case 'villa': return bestSets(counts, [3, 3]);
        case 'tower': return bestSets(counts, [4, 2]);
        case 'yahtzee': return Math.max(...counts) === MAXI_DICE ? MAXI_YATZY : 0;
        case 'chance': return sum(dice);
        default: {
            const face = faceOf(category);
            if (face < 1) throw new Error(`知らない欄です: ${category}`);
            return counts[face] * face;
        }
    }
}

// 「上から順」で次に埋める欄（全部埋まっていれば null）
export const nextInOrder = (scores) => Object.keys(scores).find(c => scores[c] === null) ?? null;

// その出目で記入できる欄（ジョーカーのときは絞られる）。scores：その人の得点表。inOrder：上から順なら、次の1つだけ
export function legalCategories(scores, dice, inOrder = false) {
    if (inOrder) return Object.keys(scores).filter(c => c === nextInOrder(scores));
    const open = Object.keys(scores).filter(c => scores[c] === null);
    if (!isJoker(scores, dice)) return open;
    const upper = UPPER[dice[0] - 1];
    if (scores[upper] === null) return [upper];
    const lower = open.filter(c => LOWER.includes(c));
    return lower.length > 0 ? lower : open;
}

// ヤッツィーの欄が埋まっていて、ヤッツィーを出した
export const isJoker = (scores, dice) => !isMaxiSheet(scores) && isYahtzee(dice) && scores.yahtzee !== null;

// 記入したら何点になるか。{ points, bonus }（bonus はヤッツィーボーナス）
export function pointsFor(scores, dice, category) {
    const joker = isJoker(scores, dice);
    return {
        points: scoreFor(dice, category, joker),
        bonus: !isMaxiSheet(scores) && isYahtzee(dice) && scores.yahtzee === 50 ? YAHTZEE_BONUS : 0
    };
}

// 得点表の集計
export function totalsOf(player) {
    const columns = sheetsOf(player).map((scores, i) => {
        const maxi = isMaxiSheet(scores);
        const upper = UPPER.reduce((s, c) => s + (scores[c] ?? 0), 0);
        const lower = (maxi ? MAXI_LOWER : LOWER).reduce((s, c) => s + (scores[c] ?? 0), 0);
        const upperBonus = upper >= bonusAtOf(maxi) ? upperBonusOf(maxi) : 0;
        return { upper, upperBonus, lower, total: (upper + upperBonus + lower) * (i + 1) };
    });
    const add = (key) => columns.reduce((s, c) => s + c[key], 0);
    const yahtzeeBonus = player.yahtzeeBonus * YAHTZEE_BONUS;
    const totals = { upper: add('upper'), upperBonus: add('upperBonus'), lower: add('lower'), yahtzeeBonus, total: add('total') + yahtzeeBonus };
    return columns.length > 1 ? { ...totals, columns } : totals;
}

export const emptyScores = (maxi = false) => Object.fromEntries((maxi ? MAXI_CATEGORIES : CATEGORIES).map(c => [c, null]));

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, triple, inOrder, handoff, maxi }（ない古い保存は、1列・自由な順・もらい目なし・5個）
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const maxi = !!options.maxi;
        const triple = !!options.triple && !maxi;
        const inOrder = !!options.inOrder;
        const handoff = !!options.handoff && players.length > 1;
        this.options = { seed, ...(triple && { triple }), ...(inOrder && { inOrder }), ...(handoff && { handoff }), ...(maxi && { maxi }) };
        this.columns = triple ? TRIPLE_COLUMNS : 1;
        this.rounds = (maxi ? MAXI_CATEGORIES.length : ROUNDS) * this.columns;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => {
            const sheets = Array.from({ length: this.columns }, () => emptyScores(maxi));
            return {
                id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
                scores: sheets[0], yahtzeeBonus: 0, ...(triple && { sheets }), ...(handoff && { handoffUsed: false }), ...(maxi && { saved: 0 }) // scores は1列目。saved は取っておいた振り直し
            };
        });
        this.turn = 0;
        this.round = 1;              // 何回目の手番か（1〜13。3列は1〜39）
        this.dice = Array(maxi ? MAXI_DICE : DICE).fill(0); // 0 はまだ振っていない
        this.kept = this.dice.map(() => false); // 直前に振ったときに残したサイコロ
        this.rollsLeft = this.turnRolls();
        this.lastDice = null;        // もらい目：前の人が記入したときの出目
        this.phase = 'play';         // play：手番の人が振るか記入する / end：終わり
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.emit({ type: 'turn', seat: this.turn, round: this.round });
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'play' ? [this.turn] : [];
    }

    // この手番に振れる回数（マキシは、取っておいた回数を足す）
    turnRolls() {
        return ROLLS + (this.players[this.turn].saved ?? 0);
    }

    hasRolled() {
        return this.rollsLeft < this.turnRolls();
    }

    // 手番の人が、今、前の出目をもらえるか
    canTake() {
        return !!this.options.handoff && this.phase === 'play' && !this.hasRolled() && !!this.lastDice && !this.players[this.turn].handoffUsed;
    }

    // 手番の人が column の列で今記入できる欄（振る前は空）
    legal(column = 0) {
        return this.hasRolled() ? legalCategories(sheetsOf(this.players[this.turn])[column], this.dice, this.options.inOrder) : [];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handler = { roll: this.roll, take: this.take, score: this.score }[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        const recorded = handler.call(this, playerId, command);
        if (!recorded) return false;
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'roll', keep: [bool×5] }：残さないサイコロを振る。1回目は全部振る（keep は見ない）
    roll(seat, command) {
        if (this.rollsLeft <= 0) return this.fail('もう振れません。欄を選んで記入してください');
        let keep = this.dice.map(() => false);
        if (this.hasRolled()) {
            if (!Array.isArray(command.keep) || command.keep.length !== this.dice.length || !command.keep.every(k => typeof k === 'boolean')) {
                return this.fail('残すサイコロの指定が正しくありません');
            }
            if (command.keep.every(Boolean)) return this.fail('振るサイコロを1個以上選んでください');
            keep = [...command.keep];
        }
        this.dice = this.dice.map((d, i) => (keep[i] ? d : 1 + Math.floor(this.random() * 6)));
        this.kept = keep;
        this.rollsLeft--;
        this.emit({ type: 'roll', seat, dice: [...this.dice], keep: [...keep], rollsLeft: this.rollsLeft });
        return { type: 'roll', keep };
    }

    // { type: 'take' }：1投目の代わりに、前の人の出目をもらう
    take(seat) {
        if (!this.options.handoff) return this.fail('今はその操作はできません');
        if (this.hasRolled()) return this.fail('もらえるのは、1投目の代わりだけです');
        if (this.players[seat].handoffUsed) return this.fail('もらい目は1局に1度だけです');
        if (!this.lastDice) return this.fail('まだ、もらう出目がありません');
        this.players[seat].handoffUsed = true;
        this.dice = [...this.lastDice];
        this.rollsLeft = this.turnRolls() - 1;
        this.emit({ type: 'take', seat, dice: [...this.dice] });
        this.log(`${this.players[seat].name}：前の出目（${this.dice.join('・')}）をもらいました`);
        return { type: 'take' };
    }

    // { type: 'score', category }：空いている欄に記入し、次の人の番にする
    score(seat, command) {
        if (!this.hasRolled()) return this.fail('先にサイコロを振ってください');
        const category = command.category;
        const maxi = !!this.options.maxi;
        if (typeof category !== 'string' || !(maxi ? MAXI_CATEGORIES : CATEGORIES).includes(category)) return this.fail('知らない欄です');
        const player = this.players[seat];
        const multi = this.columns > 1;
        const column = multi ? command.column : 0;
        if (!Number.isInteger(column) || column < 0 || column >= this.columns) return this.fail('列を選んでください');
        const scores = sheetsOf(player)[column];
        if (scores[category] !== null) return this.fail('その欄はもう埋まっています');
        if (!this.legal(column).includes(category)) {
            return this.fail(this.options.inOrder
                ? `上から順に書きます。次は「${nameOf(nextInOrder(scores), maxi)}」です`
                : 'ジョーカーのため、その欄には書けません');
        }
        const { points, bonus } = pointsFor(scores, this.dice, category);
        const joker = !this.options.inOrder && isJoker(scores, this.dice);
        scores[category] = points;
        if (bonus > 0) player.yahtzeeBonus++;
        this.emit({ type: 'score', seat, category, ...(multi && { column }), points, bonus, joker, dice: [...this.dice] });
        const where = multi ? `（${column + 1}倍）` : '';
        // 使わなかった回数を、手元に取っておく
        if (maxi) player.saved = this.rollsLeft;
        this.log(`${player.name}：${nameOf(category, maxi)}${where}に${points}点${bonus > 0 ? `（ヤッツィーボーナス +${bonus}）` : ''}`);
        if (this.options.handoff) this.lastDice = [...this.dice];
        this.nextTurn();
        return { type: 'score', category, ...(multi && { column }) };
    }

    // ---- 進行 ----

    nextTurn() {
        this.dice = this.dice.map(() => 0);
        this.kept = this.dice.map(() => false);
        const next = (this.turn + 1) % this.players.length;
        if (next === 0) this.round++;
        if (this.round > this.rounds) {
            this.rollsLeft = ROLLS;
            this.endGame();
            return;
        }
        this.turn = next;
        this.rollsLeft = this.turnRolls();
        this.emit({ type: 'turn', seat: this.turn, round: this.round });
    }

    results() {
        return this.players.map(p => ({ seat: p.id, ...totalsOf(p) }));
    }

    endGame() {
        this.phase = 'end';
        this.round = this.rounds;
        const results = this.results();
        const best = Math.max(...results.map(r => r.total));
        this.winners = results.filter(r => r.total === best).map(r => r.seat);
        this.emit({ type: 'end', winners: [...this.winners], results });
        this.log(this.players.length === 1
            ? `${best}点で終わりました`
            : `${this.winners.map(id => this.players[id].name).join('と')}の勝ちです（${best}点）`);
    }

    // ---- 道具 ----

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event });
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
            options: { ...this.options },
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
