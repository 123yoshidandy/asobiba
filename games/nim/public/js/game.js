/**
 * ニム（Nim）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（ランダム配置はシードから決まる）
 *
 * ルール
 * - 2人。石の山がいくつかあり、交互に、1つの山から好きな数（1個以上）の石を取る
 * - rule（勝ち方）
 *   - normal：最後の石を取った人の勝ち
 *   - misere（ミゼア）：最後の石を取った人の負け
 *   - odd（奇数で勝ち）：全部なくなったとき、取った数の合計が奇数の人の勝ち。石の総数は奇数にする
 *   - wythoff（ワイソフのゲーム）：山は2つ。1つの山から好きな数か、両方の山から同じ数を取る。最後の石を取った人の勝ち
 *   - kayles（ケイレス）：1列に並んだピンから、1本か隣り合う2本を倒す。最後のピンを倒した人の勝ち（倒せなくなった人の負け）。
 *     piles はピンの位置ごとの 1（立っている）・0（倒れた）。手は { pile: 左はしの位置, count: 1 か 2 }。山の数・石の数・上限の設定は使わない
 * - limit：1回に取れる数の上限（2〜4。0 は上限なし）
 * - 山の数（piles）は 3〜5。layout が standard なら、山の数ごとの決まった並び、random なら、各山が 1〜maxStones 個（シードから決まる）
 *
 * 決めたこと
 * - 標準の並びは、3山：3・4・5（先手が勝てる）、4山：1・3・5・7（昔からの並び。ふつうのニムでは後手が勝てる）、5山：1・2・3・4・5（先手が勝てる）
 * - 先手が勝てるかは、並びと規則で決まる。タイトルで先手・後手を選べる
 */

import { createRandom, createSeed } from './random.js';
import { applyMove, maxTake, totalStones, BOTH, kaylesApply } from './nim-math.js';
import { withClock } from './clock-kit.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 2;
export const MIN_PILES = 3;
export const MAX_PILES = 5;
export const DEFAULT_PILES = 3;
export const STONE_CHOICES = [5, 7, 9];        // ランダム配置で、1つの山に置く石の最大
export const DEFAULT_MAX_STONES = 7;
export const LIMIT_CHOICES = [0, 2, 3, 4];     // 1回に取れる数の上限（0 は上限なし）
export const RULES = { normal: '最後を取ると勝ち', misere: '最後を取ると負け（ミゼア）', odd: '取った数が奇数の人の勝ち', wythoff: '2山・両方から同じ数も取れる（ワイソフ）', kayles: '1列のピンを1本か隣り合う2本ずつ倒す（ケイレス）' };
export const KAYLES_PINS = 13;                 // ケイレスの標準の本数
export const KAYLES_RANDOM = [10, 16];         // ランダム配置の本数の幅（途中の1本が、初めから抜けている）
export const WYTHOFF_LAYOUT = [7, 12];         // ワイソフの標準の並び（先手が勝てる）
export const WYTHOFF_EXTRA = 5;                // ワイソフのランダム配置は、山が2つなので石を多めにする
export const LAYOUTS = { standard: '標準', random: 'ランダム' };
export const STANDARD_LAYOUTS = { 3: [3, 4, 5], 4: [1, 3, 5, 7], 5: [1, 2, 3, 4, 5] };
// 奇数で勝ちの標準の並び（総数が奇数になるように、偶数の並びは1個足す）
export const ODD_LAYOUTS = { 3: [3, 4, 6], 4: [1, 3, 5, 8], 5: [1, 2, 3, 4, 5] };
export const standardPiles = (piles, rule) => (rule === 'wythoff' ? WYTHOFF_LAYOUT : (rule === 'odd' ? ODD_LAYOUTS : STANDARD_LAYOUTS)[piles]);
const MAX_LOGS = 200;
const MAX_EVENTS = 200;

const clampInt = (value, min, max, fallback) => (Number.isInteger(value) && value >= min && value <= max ? value : fallback);

export const normalizePiles = (value) => clampInt(value, MIN_PILES, MAX_PILES, DEFAULT_PILES);
export const normalizeMaxStones = (value) => (STONE_CHOICES.includes(value) ? value : DEFAULT_MAX_STONES);
export const normalizeLimit = (value) => (LIMIT_CHOICES.includes(value) ? value : 0);
export const normalizeRule = (value) => (Object.hasOwn(RULES, value) ? value : 'normal');
export const normalizeLayout = (value) => (Object.hasOwn(LAYOUTS, value) ? value : 'standard');

// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { take: ['pile', 'count'] };

// 設定の値を、決まった形にそろえる（古い・不明な値は既定にする）。seed は呼ぶ側で決める
export function normalizeOptions(options = {}) {
    return {
        piles: normalizePiles(options.piles),
        layout: normalizeLayout(options.layout),
        maxStones: normalizeMaxStones(options.maxStones),
        rule: normalizeRule(options.rule),
        // ワイソフとケイレスに、取れる数の上限の設定はない
        limit: options.rule === 'wythoff' || options.rule === 'kayles' ? 0 : normalizeLimit(options.limit)
    };
}

// 最初の山の並び
export function initialPiles({ piles, layout, maxStones, rule }, seed) {
    if (rule === 'kayles') return initialPins(layout, seed);
    if (layout === 'standard') return [...standardPiles(piles, rule)];
    const random = createRandom(seed);
    const two = rule === 'wythoff';
    const list = Array.from({ length: two ? 2 : piles }, () => 1 + Math.floor(random() * (two ? maxStones + WYTHOFF_EXTRA : maxStones))).sort((a, b) => a - b);
    // 奇数で勝ちは総数を奇数にする：最大に届かない山に1個足す（全部が最大なら1個減らす）
    if (rule === 'odd' && totalStones(list) % 2 === 0) {
        const i = list.findIndex(n => n < maxStones);
        if (i >= 0) list[i]++;
        else list[0]--;
        list.sort((a, b) => a - b);
    }
    return list;
}

// ケイレスの最初の並び
function initialPins(layout, seed) {
    if (layout === 'standard') return Array(KAYLES_PINS).fill(1);
    const random = createRandom(seed);
    const [min, max] = KAYLES_RANDOM;
    const pins = Array(min + Math.floor(random() * (max - min + 1))).fill(1);
    pins[1 + Math.floor(random() * (pins.length - 2))] = 0;
    return pins;
}

class Game {
    // players: [{ name, isCPU }]（2人）、options: { seed, piles, layout, maxStones, rule, limit }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, ...normalizeOptions(options) };
        this.misere = this.options.rule === 'misere';
        this.odd = this.options.rule === 'odd';
        this.wythoff = this.options.rule === 'wythoff';
        this.kayles = this.options.rule === 'kayles';
        this.limit = this.options.limit;
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, taken: 0
        }));
        this.initial = initialPiles(this.options, seed);
        this.piles = [...this.initial];
        // 最初に動く席（options.firstSeat。既定は席0で、記録に入れない）。オンラインの部屋は対局ごとに引き直す
        this.firstSeat = Number.isInteger(options.firstSeat) && options.firstSeat > 0 && options.firstSeat < players.length ? options.firstSeat : 0;
        if (this.firstSeat) this.options.firstSeat = this.firstSeat;
        this.turn = this.firstSeat;
        this.round = 1;          // 何巡目か
        this.phase = 'play';     // play：石を取る / end：終わり
        this.winners = [];
        this.lastMove = null;    // 直前の { seat, pile, count }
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
        return this.phase === 'end' ? [] : [this.turn];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type !== 'take' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        const recorded = this.take(playerId, command.pile, command.count);
        if (!recorded) return false;
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'take', pile, count }：pile 番目の山（0 から）から count 個の石を取る
    take(seat, pile, count) {
        if (this.kayles) return this.knock(seat, pile, count);
        const both = this.wythoff && pile === BOTH;
        if (!both && (!Number.isInteger(pile) || pile < 0 || pile >= this.piles.length)) return this.fail('その山はありません');
        if (!Number.isInteger(count) || count < 1) return this.fail('1個以上取ってください');
        if (count > (both ? Math.min(...this.piles) : this.piles[pile])) return this.fail('その山には、そんなに石がありません');
        if (this.limit > 0 && count > this.limit) return this.fail(`1回に取れるのは${this.limit}個までです`);
        const player = this.players[seat];
        this.piles = applyMove(this.piles, { pile, count });
        player.taken += both ? count * this.piles.length : count;
        this.lastMove = { seat, pile, count };
        const left = both ? [...this.piles] : this.piles[pile];
        this.emit({ type: 'take', seat, pile, count, left });
        this.log(both
            ? `${player.name}：両方の山から${count}個ずつ取った（残り${left.join('と')}個）`
            : `${player.name}：山${pile + 1}から${count}個取った（${left === 0 ? 'その山はなくなった' : `その山は残り${left}個`}）`);
        if (totalStones(this.piles) === 0) {
            // 最後の石を取った人が勝ち（ミゼアは負け）
            this.endGame(this.odd ? [this.players.find(p => p.taken % 2 === 1).id] : this.misere ? [1 - seat] : [seat], seat);
        } else {
            this.endTurn();
        }
        return { type: 'take', pile, count };
    }

    // ケイレス：pile の位置から右へ count 本（1か2）のピンを倒す
    knock(seat, pile, count) {
        if (!Number.isInteger(pile) || pile < 0 || pile >= this.piles.length) return this.fail('そのピンはありません');
        if (count !== 1 && count !== 2) return this.fail('倒せるのは1本か、隣り合う2本です');
        if (pile + count > this.piles.length || !this.piles.slice(pile, pile + count).every(Boolean)) return this.fail('そこは、もう倒れています');
        const player = this.players[seat];
        this.piles = kaylesApply(this.piles, { pile, count });
        player.taken += count;
        this.lastMove = { seat, pile, count };
        const left = totalStones(this.piles);
        this.emit({ type: 'take', seat, pile, count, left });
        this.log(`${player.name}：左から${pile + 1}本目${count === 2 ? `と${pile + 2}本目` : ''}のピンを倒した（残り${left}本）`);
        if (left === 0) this.endGame([seat], seat);
        else this.endTurn();
        return { type: 'take', pile, count };
    }

    // ---- 進行 ----

    endTurn() {
        const next = (this.turn + 1) % this.players.length;
        if (next === this.firstSeat) this.round++;
        this.turn = next;
        this.emit({ type: 'turn', seat: this.turn, round: this.round });
    }

    // 取った石の数（結果の表に出す）
    results() {
        return this.players.map(p => ({ seat: p.id, total: p.taken }));
    }

    endGame(winners, lastSeat) {
        this.phase = 'end';
        this.winners = [...winners];
        const results = this.results();
        this.emit({ type: 'end', winners: [...this.winners], results, lastSeat });
        const last = this.players[lastSeat].name;
        this.log(this.kayles
            ? `${last}が最後のピンを倒した。${last}の勝ちです`
            : this.odd
            ? `全部なくなった。取った数が奇数の${this.players[this.winners[0]].name}の勝ちです`
            : this.misere
            ? `${last}が最後の石を取ったので負け。${this.players[this.winners[0]].name}の勝ちです`
            : `${last}が最後の石を取った。${last}の勝ちです`);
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

    // 1回に取れる最大（その山の石の数と、上限の小さいほう）
    maxTake(pile) {
        return maxTake(this.piles[pile] ?? 0, this.limit);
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

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game, {
    finish: (game, winner) => {
        game.phase = 'end';
        game.winners = [winner];
    },
    endEvent: (game, winner) => ({ winners: [winner], results: game.results(), lastSeat: 1 - winner })
});
