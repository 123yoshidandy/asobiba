/**
 * ハイ&ロー（トランプの予想ゲーム）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（山札の並びはシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'TD'・'QH'）。T は10。強さは 2 が最弱、A が最強（スートは関係ない）。ジョーカーなし
 * 席は 0 から。人数は 1〜4 人。1人のときは「1人用」、2人以上は「交代制」
 *
 * ルール
 * - 52枚を切って、1枚を表にして場に置く。次の札が、場の札より高い（ハイ）か低い（ロー）かを予想して、山札の次の1枚をめくる
 * - 当たったら、めくった札が新しい場の札になり、同じ人がまた予想する（連続で当てた数が「連続」）
 * - 同じ強さ（スートは関係ない）なら引き分け：当たりでも外れでもなく、連続はそのまま。めくった札が新しい場の札になり、続ける
 * - 1人用：ライフ 3。外れるとライフが1つ減り、連続が 0 に戻る。ライフがなくなるか、山札がなくなったら終わり
 *   当たりは 10 点 × 倍率（連続 0〜2 で ×1、3〜5 で ×2 … 最大 ×5。連続は当てる前の数）。得点を競う
 * - 交代制：外れたら番が次の人に移る。全員が TURNS 回ずつ番を終えたら終わり。山札がなくなったら、そこで終わり
 *   競うのは、1回の番で連続して当てた最高の数（同じなら、当たった回数の合計。それも同じなら引き分け）
 *
 * 細かい所は、次のように決めた
 * - 山札の中身（残りの札のランクごとの枚数）は、めくった札を数えれば分かる情報なので、ビューに入れる（並びは入れない）
 * - 場の札が 2 のときの「ロー」、A のときの「ハイ」は、選べる（同じ強さなら引き分け、そうでなければ外れ）
 * - 勝ち（winners）は、1人用では本人（得点で競う相手はいない）、交代制では上の決め方での1位（引き分けは複数）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 4;
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const GUESSES = { high: 'ハイ', low: 'ロー' };
export const LIVES = 3;          // 1人用のライフ
export const TURNS = 3;          // 交代制で、1人が番を終える回数
export const BASE_POINTS = 10;   // 当たりの点（倍率をかける前）
export const STREAK_STEP = 3;    // 連続がこれだけ増えるごとに、倍率が 1 上がる
export const MAX_MULTIPLIER = 5;
const MAX_LOGS = 400;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { guess: ['choice'] };

export const rankOf = (card) => card[0];
export const suitOf = (card) => card[1];
// 強さ（2 が 0、A が 12）
export const strengthOf = (card) => RANKS.indexOf(card[0]);
// ログに出す数字（10 は T と書かない）
export const rankText = (card) => (rankOf(card) === 'T' ? '10' : rankOf(card));
// 連続が streak のときに当てたら、かかる倍率（streak は当てる前の連続）
export const multiplierFor = (streak) => Math.min(MAX_MULTIPLIER, 1 + Math.floor(streak / STREAK_STEP));

// 山札の残り（ランクごとの枚数）。ビューにも入れる
export const countRanks = (cards) => {
    const counts = Object.fromEntries(RANKS.map(r => [r, 0]));
    cards.forEach(card => { counts[rankOf(card)]++; });
    return counts;
};

// 場の札 field に対して、残りの札（ランクごとの枚数 counts）の中で、高い札・低い札・同じ強さの札の枚数
export function oddsOf(counts, field) {
    const s = strengthOf(field);
    let high = 0;
    let low = 0;
    let same = 0;
    RANKS.forEach((r, i) => {
        if (i > s) high += counts[r];
        else if (i < s) low += counts[r];
        else same += counts[r];
    });
    return { high, low, same };
}

export default class Game {
    // players: [{ name, isCPU }]（1〜4人）、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.solo = players.length === 1;
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            streak: 0,          // 今の連続
            best: 0,            // 1回の番での、連続の最高
            correct: 0,         // 当たった回数
            misses: 0,          // 外れた回数
            ties: 0,            // 引き分けの回数
            score: 0,
            lives: this.solo ? LIVES : null,
            turns: 0            // 終えた番の数
        }));
        this.phase = 'play';            // play：予想する / end：終わり
        this.turn = 0;                  // 今予想する席
        this.deck = [];                 // 山札（めくるのは末尾から）
        this.field = null;              // 場の札
        this.guesses = 0;               // 予想した回数
        this.last = null;               // 最後の予想 { n, seat, from, card, choice, result, gained, multiplier }。result は hit・miss・tie
        this.reason = null;             // 終わった理由：lives（ライフがなくなった）・deck（山札がなくなった）・turns（全員が番を終えた）
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.lastError = null;
        this.deal();
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今、予想する必要がある人
    actors() {
        return this.phase === 'play' ? [this.turn] : [];
    }

    // 今の番が何ラウンド目か（交代制。0 から）
    round() {
        return Math.min(TURNS - 1, Math.floor(this.players.reduce((sum, p) => sum + p.turns, 0) / this.players.length));
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        if (!Object.hasOwn(GUESSES, command.choice)) return this.fail('ハイかローを選んでください');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        this.commands.push({ playerId, command: recorded });
        this.guess(playerId, command.choice);
        return true;
    }

    // ---- 進行 ----

    deal() {
        this.deck = shuffle([...DECK], this.random);
        this.field = this.deck.pop();
        this.log(this.solo ? `${this.players[0].name}：ライフ${LIVES}で始めます` : `${this.players.length}人で始めます（1人${TURNS}回の番）`);
    }

    // seat が choice（high か low）と予想して、山札の次の1枚をめくる
    guess(seat, choice) {
        const p = this.players[seat];
        const from = this.field;
        const card = this.deck.pop();
        const diff = strengthOf(card) - strengthOf(from);
        const hit = diff !== 0 && (choice === 'high') === (diff > 0);
        const multiplier = multiplierFor(p.streak);
        let result = 'tie';
        let gained = 0;
        if (diff !== 0) result = hit ? 'hit' : 'miss';
        this.guesses++;
        this.field = card;
        if (result === 'hit') {
            gained = BASE_POINTS * multiplier;
            p.streak++;
            p.correct++;
            p.score += gained;
            p.best = Math.max(p.best, p.streak);
        } else if (result === 'miss') {
            p.misses++;
            if (this.solo) p.lives--;
        } else {
            p.ties++;
        }
        this.last = { n: this.guesses, seat, from, card, choice, result, gained, multiplier: result === 'hit' ? multiplier : 1, streak: p.streak };
        this.log(this.logText(p, this.last));
        if (result === 'miss') {
            p.streak = 0;
            if (!this.solo) this.endTurn(seat);
        }
        this.judge();
    }

    logText(p, last) {
        const shown = `${rankText(last.from)} → ${rankText(last.card)}`;
        const choice = GUESSES[last.choice];
        const head = `${last.n}枚目：${this.solo ? '' : `${p.name}　`}${shown}（${choice}）`;
        if (last.result === 'hit') return `${head}　当たり +${last.gained}${last.multiplier > 1 ? `（×${last.multiplier}）` : ''}　${last.streak}連続`;
        if (last.result === 'miss') return `${head}　外れ${this.solo ? `（ライフ ${p.lives}）` : ''}`;
        return `${head}　同じ強さ、引き分け`;
    }

    // 交代制：seat の番が終わって、次の人へ
    endTurn(seat) {
        this.players[seat].turns++;
        this.turn = (seat + 1) % this.players.length;
    }

    // 終わりかどうかを調べる
    judge() {
        if (this.solo && this.players[0].lives <= 0) return this.endGame('lives');
        if (!this.solo && this.players.every(p => p.turns >= TURNS)) return this.endGame('turns');
        if (this.deck.length === 0) return this.endGame('deck');
    }

    endGame(reason) {
        this.phase = 'end';
        this.reason = reason;
        if (this.solo) {
            this.winners = [0];
            this.log(`${reason === 'lives' ? 'ライフがなくなりました' : '山札を使い切りました'}。得点 ${this.players[0].score}・最高 ${this.players[0].best}連続`);
        } else {
            const key = (p) => [p.best, p.correct];
            const top = this.players.map(key).reduce((a, b) => (compareKeys(a, b) >= 0 ? a : b));
            this.winners = this.players.filter(p => compareKeys(key(p), top) === 0).map(p => p.id);
            const names = this.winners.map(id => this.players[id].name).join('・');
            this.log(`${reason === 'deck' ? '山札を使い切りました。' : ''}${this.winners.length > 1 ? (this.winners.length === this.players.length ? `引き分け（${names}）` : `${names}が同点で1位`) : `${names}の勝ち`}`);
        }
    }

    // ---- 道具 ----

    // 順位（交代制）：最高の連続、当たった回数の順。同じなら同じ順位
    ranking() {
        const keyOf = (p) => [p.best, p.correct];
        const order = [...this.players].sort((a, b) => compareKeys(keyOf(b), keyOf(a)) || a.id - b.id);
        const places = [];
        order.forEach((p, i) => {
            const same = i > 0 && compareKeys(keyOf(order[i - 1]), keyOf(p)) === 0;
            places.push({ id: p.id, place: same ? places[i - 1].place : i + 1 });
        });
        return places;
    }

    // 全員に見せてよい状態（山札の並びは含めない。残りの札のランクごとの枚数は、めくった札を数えれば分かる）
    publicState() {
        return {
            phase: this.phase,
            solo: this.solo,
            turn: this.turn,
            round: this.round(),
            rounds: TURNS,
            field: this.field,
            deckCount: this.deck.length,
            remaining: countRanks(this.deck),
            guesses: this.guesses,
            last: this.last ? { ...this.last } : null,
            reason: this.reason,
            winners: [...this.winners],
            places: this.phase === 'end' && !this.solo ? this.ranking() : [],
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, streak: p.streak, best: p.best, correct: p.correct,
                misses: p.misses, ties: p.ties, score: p.score, lives: p.lives, turns: p.turns
            }))
        };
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

// [最高の連続, 当たった回数] を比べる（大きいほうが先）。同じなら 0
function compareKeys(a, b) {
    return a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1];
}
