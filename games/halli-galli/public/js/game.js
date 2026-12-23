/**
 * ハリガリのルールと状態（DOM に依存しない。ブラウザ・サーバー・テストで同じものを使う）
 *
 * カードは 56 枚。果物（いちご・バナナ・ライム・プラム）ごとに 14 枚で、果物の数は 1 が5枚・2 が3枚・3 が3枚・4 が2枚・5 が1枚
 * 全員で共通の山札から、時間でひとりでに1枚ずつ表にして、場の 6 つの配置に順番に重ねていく（めくる間隔は速さの設定。ベルのあとは少し待つ）
 * 配置は人数によらず全部で6つで、誰のものでもない。6 つの配置の一番上のカードを見て、どれかの果物がちょうど5つなら、
 * ベルを先に鳴らした人が、場にある札をすべてもらう（もらった枚数がそのまま持ち札）
 * 5つでないのに鳴らしたら、札は配らず、ほかの全員（鳴らしていない人）に +1 点（ボーナス点）が入る
 * 山札がなくなり、最後のカードのあとの間（めくる間隔）が過ぎたら終わり。もらった枚数 + ボーナス点（合計）が多い人の勝ち（場に残った札は誰のものでもない）
 * 抜ける人はいない（持ち札がなくなっても続ける）
 *
 * 早さを競うゲームなので、操作には時刻 t（対戦の始まりからのミリ秒）が付く。時刻は記録に入り、記録から同じ展開を再現できる
 * ロジックは時計を見ない。t は操作を送る側（ローカルの時計・サーバーの時計）が決める
 * 断る操作は状態を変えない（判定をすべて済ませてから変える）
 */

import { createRandom, shuffle } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const FRUITS = ['strawberry', 'banana', 'lime', 'plum'];
export const FRUIT_NAMES = ['いちご', 'バナナ', 'ライム', 'プラム'];
export const COUNTS = [1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 5]; // 果物ごとの 14 枚の、果物の数
export const DECK_SIZE = FRUITS.length * COUNTS.length;
export const FIELD_PILES = 6;           // 場の表の山の数（人数によらず固定）
export const TARGET = 5;                // ちょうどこの数でベル
export const BELL_PAUSE_MS = 1500;      // ベルが当たったあと、次に自動でめくるまでの間
export const WRONG_LOCK_MS = 800;       // まちがえたあと、この間は鳴らせない（続けて押したときの空振りを防ぐ）
// 規則の版。2 から、5つが崩れた直後のベルは罰なしで断る。版のない記録（以前の保存・部屋）は 1 として再現する
export const RULES_VERSION = 2;
export const BROKE_GRACE_MS = 250;        // 5つがめくれて崩れてから、この間のベルはお手つきにしない
export const BROKE_GRACE_ONLINE_MS = 500; // オンラインは、時刻がサーバーに届いた時なので、通信の往復の分を足す
export const MODES = ['practice', 'cpu', 'online'];
export const LEVELS = ['easy', 'normal', 'strong'];
// 旧い強さの名前（hard など）を今の名前に読み替える（保存・部屋の設定・画面で読むときに通す）
const OLD_LEVELS = { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' };
export const normalizeLevel = createNormalizeLevel({ aliases: OLD_LEVELS });
// めくる間隔（前のカードをめくってから、次をめくるまで。ローカルでもオンラインでも同じ）
export const SPEEDS = { slow: 2000, normal: 1500, fast: 1000 };
const LOG_LIMIT = 200;

// 勝敗を決める合計（もらった枚数 + ボーナス点）
export const score = player => player.cards + player.points;

export const cardFruit = card => Math.floor(card / COUNTS.length);
export const cardCount = card => COUNTS[card % COUNTS.length];
export const cardLabel = card => `${FRUIT_NAMES[cardFruit(card)]} ${cardCount(card)}`;

// 見えているカード（null は表の山がない）の、果物ごとの数
export function fruitTotals(tops) {
    const totals = FRUITS.map(() => 0);
    for (const card of tops) if (card !== null && card !== undefined) totals[cardFruit(card)] += cardCount(card);
    return totals;
}

// ちょうど5つの果物（番号の一覧。なければ空）
export const fiveFruits = tops => fruitTotals(tops).flatMap((total, fruit) => (total === TARGET ? [fruit] : []));

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, mode, level, speed }
    constructor(players, { seed = 1, mode = 'cpu', level = 'normal', speed = 'normal', rules = RULES_VERSION } = {}) {
        if (!Array.isArray(players) || players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
            throw new Error('人数が正しくありません');
        }
        this.seed = seed >>> 0;
        this.mode = MODES.includes(mode) ? mode : 'cpu';
        this.level = normalizeLevel(level);
        this.speed = speed in SPEEDS ? speed : 'normal';
        this.rules = rules;
        this.players = players.map((player, seat) => ({
            seat,
            name: String(player.name ?? `P${seat + 1}`),
            isCPU: Boolean(player.isCPU),
            cards: 0,                     // もらった札の枚数（持ち札）
            points: 0,                    // ほかの人のお手つきで入ったボーナス点（1回につき +1）
            bells: 0,
            misses: 0,
            reactionSum: 0,               // そろってから当てるまでの時間の合計（ミリ秒。回数は bells）
            reactionBest: null,           // 一番速かった時間
            lockUntil: 0,
            rangVersion: -1               // 最後に鳴らしたときの場の版（CPU は同じ場で2回鳴らさない）
        }));
        // 場の 6 つの配置（誰のものでもない。末尾が一番上）。次に置く配置を順に使う
        this.piles = Array.from({ length: FIELD_PILES }, () => []);
        this.pileIndex = 0;
        // 全員で共通の山札（末尾が一番上）
        this.stock = shuffle(Array.from({ length: DECK_SIZE }, (_, i) => i), createRandom(this.seed));
        this.lastFlipAt = 0;              // 最後にめくった（か、ベルが当たった）時刻。次のめくりはここから間隔のあと
        this.pauseUntil = 0;
        this.tableVersion = 0;            // 見えているカードが変わるたびに増える
        this.bellVersion = -1;            // 最後にベルが当たったときの場の版（押し負けたベルを罰なしで断るため）
        this.changedAt = 0;               // 見えているカードが最後に変わった時刻
        this.fiveSince = FRUITS.map(() => null); // 果物ごとに、今の「5つ」が成り立ち始めた時刻
        this.lastT = 0;                   // 最後の操作の時刻（記録の時刻は減らない）
        this.brokeAt = -Infinity;         // 5つがカードがめくれて崩れた最後の時刻
        this.phase = 'play';
        this.endT = null;
        this.commands = [];
        this.logs = [];
        this.events = [];                 // 起きたこと（画面の演出と音が拾う）。{ id, type, seat?, t, ... }
        this.eventCount = 0;
        this.lastError = null;
        this.result = null;
    }

    static replay(players, options, commands) {
        const game = new Game(players, { ...options, rules: options?.rules ?? 1 });
        for (const entry of commands) {
            const { seat, ...command } = entry;
            if (!game.applyCommand(seat, command)) {
                throw new Error(`記録を再現できません（${game.commands.length + 1} 手目：${game.lastError}）`);
            }
        }
        return game;
    }

    get isOver() {
        return this.phase === 'end';
    }

    get interval() {
        return SPEEDS[this.speed];
    }

    // 見えているカード（6 つの配置の一番上。配置の順。配置が空なら null）
    tops() {
        return this.piles.map(pile => (pile.length ? pile[pile.length - 1] : null));
    }

    fives() {
        return fiveFruits(this.tops());
    }

    // 場にある札の枚数
    fieldCount() {
        return this.piles.reduce((sum, pile) => sum + pile.length, 0);
    }

    // 次に自動でめくる時刻（山札がなくなっていれば、終わる時刻）
    flipDue() {
        if (this.isOver) return Infinity;
        return Math.max(this.lastFlipAt + this.interval, this.pauseUntil, this.lastT);
    }

    // ===== 操作 =====

    // command: { type: 'flip', t } / { type: 'ring', t, version? }
    // flip は時間でひとりでに起きるもの（記録の席は 0）。オンラインでは端末からも、待たずに次をめくるために送れる
    applyCommand(seat, command) {
        this.lastError = null;
        const player = Number.isInteger(seat) ? this.players[seat] : null;
        if (!player) return this.fail('席が正しくありません');
        if (this.phase !== 'play') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object') return this.fail('今はその操作はできません');
        const rawT = command.t;
        if (typeof rawT !== 'number' || !Number.isFinite(rawT) || rawT < 0) return this.fail('時刻が正しくありません');
        const t = Math.max(Math.round(rawT), this.lastT);

        switch (command.type) {
            case 'flip': return this.flip(player, t);
            case 'ring': return this.ring(player, command.version, t);
            default: return this.fail('今はその操作はできません');
        }
    }

    // 山札の一番上を、次の配置へ置く。山札がなければ、これで終わり
    flip(player, t) {
        this.record(player.seat, { type: 'flip', t });
        if (this.stock.length === 0) {
            this.log('山札がなくなった');
            this.finish(t, 'deck');
            return true;
        }
        const hadFive = this.fives().length > 0;
        const card = this.stock.pop();
        const pile = this.pileIndex;
        this.piles[pile].push(card);
        this.pileIndex = (pile + 1) % FIELD_PILES;
        this.lastFlipAt = t;
        this.tableChanged(t);
        if (hadFive && this.fives().length === 0) this.brokeAt = t;
        this.emit({ type: 'flip', pile, card, t });
        return true;
    }

    // version：鳴らした人が見ていた場の版。見ていた場から変わっていて、今は5つでなければ、罰なしで断る
    // ベルが当たった直後の間も同じ：画面は切り替わっていても（カードが飛ぶ演出の途中でも）、取られた5つへ
    // 押し負けて鳴らしただけなら罰なしで断る。当たったときの版より新しい場を見て鳴らした場合は通常のお手つき
    ring(player, version, t) {
        if (t < player.lockUntil) return this.fail('少し待ってから鳴らせます');
        const fives = this.fives();
        const stale = Number.isInteger(version) && version !== this.tableVersion;
        if (stale && fives.length === 0) return this.fail('間に合いませんでした');
        // 版のないベル（CPU）は、今の場を見て決め直されるので対象にしない
        const justLost = fives.length === 0 && t < this.pauseUntil
            && Number.isInteger(version) && version <= this.bellVersion;
        if (justLost) return this.fail('間に合いませんでした');
        // 5つが崩れた直後は、崩れる前の場を見て押したとみなす（画面がもう新しい場でも、指は止まらない）
        const grace = this.mode === 'online' ? BROKE_GRACE_ONLINE_MS : BROKE_GRACE_MS;
        if (this.rules >= 2 && fives.length === 0 && Number.isInteger(version) && t - this.brokeAt < grace) {
            return this.fail('間に合いませんでした');
        }
        this.record(player.seat, Number.isInteger(version) ? { type: 'ring', version, t } : { type: 'ring', t });
        player.rangVersion = this.tableVersion;
        if (fives.length > 0) {
            // 画面で「どの札で5つだったか」を見せるため、取る前の表の札を控える
            const shown = this.tops().filter(card => card !== null && fives.includes(cardFruit(card)));
            const reaction = t - Math.min(...fives.map(fruit => this.fiveSince[fruit] ?? this.changedAt));
            player.reactionSum += reaction;
            player.reactionBest = Math.min(reaction, player.reactionBest ?? reaction);
            let gained = 0;
            for (const pile of this.piles) {
                gained += pile.length;
                pile.length = 0;
            }
            player.cards += gained;
            player.bells += 1;
            this.log(`${player.name}：ベル！ ${fives.map(fruit => FRUIT_NAMES[fruit]).join('と')}が5つ。${gained}枚をもらう`);
            this.emit({ type: 'ring', seat: player.seat, ok: true, fruits: fives, cards: shown, gained, reaction, t });
            this.tableChanged(t);
            this.bellVersion = this.tableVersion;
            this.lastFlipAt = t;
            this.pauseUntil = t + BELL_PAUSE_MS;
            return true;
        }

        // まちがい：札は配らず、ほかの全員（鳴らしていない人）に +1 点。鳴らした人の点は減らない
        player.misses += 1;
        player.lockUntil = t + WRONG_LOCK_MS;
        let given = 0;
        for (const other of this.players) {
            if (other.seat === player.seat) continue;
            other.points += 1;
            given += 1;
        }
        this.log(`${player.name}：まちがえてベル。ほかの人に +1 点`);
        this.emit({ type: 'ring', seat: player.seat, ok: false, given, totals: fruitTotals(this.tops()), t });
        return true;
    }

    // ===== 進行 =====

    tableChanged(t) {
        this.tableVersion += 1;
        this.changedAt = t;
        const totals = fruitTotals(this.tops());
        this.fiveSince = this.fiveSince.map((since, fruit) => (totals[fruit] === TARGET ? since ?? t : null));
    }

    // 順位：合計（もらった枚数 + ボーナス点）の多い順（同じ合計は同じ順位）
    finish(t, reason) {
        this.phase = 'end';
        this.endT = t;
        const order = [...this.players].sort((a, b) => score(b) - score(a) || a.seat - b.seat);
        const standings = order.map(player => ({
            seat: player.seat,
            cards: player.cards,
            points: player.points,
            score: score(player),
            bells: player.bells,
            misses: player.misses,
            rank: 0
        }));
        standings.forEach((entry, i) => {
            const previous = standings[i - 1];
            entry.rank = previous && previous.score === entry.score ? previous.rank : i + 1;
        });
        this.result = {
            time: t,
            reason,
            standings,
            winners: standings.filter(entry => entry.rank === 1).map(entry => entry.seat)
        };
        this.log('終わり（山札がなくなった）');
        this.emit({ type: 'end', reason, t });
    }

    // ===== 記録 =====

    record(seat, command) {
        this.commands.push({ seat, ...command });
        this.lastT = command.t;
    }

    emit(event) {
        this.eventCount += 1;
        this.events.push({ id: this.eventCount, ...event });
        if (this.events.length > 30) this.events.shift();
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > LOG_LIMIT) this.logs.shift();
    }

    fail(message) {
        this.lastError = message;
        return false;
    }
}
