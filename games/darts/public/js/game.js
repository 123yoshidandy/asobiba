/**
 * ダーツの進行（1〜4人）
 * ゲームは5種類：
 *   シャンハイ：R 回目は数字 R だけが点。7 ラウンドの合計点。1回の番でシングル・ダブル・トリプルを当てたら（シャンハイ）、その場で勝ち
 *   01（301・501・701）：持ち点から引いて、ちょうど 0 にする。ダブルアウトは設定。ちょうどにならなければバースト（その番は無効）
 *   カウントアップ：8 ラウンドの合計点
 *   クリケット：15〜20 とブルを 3 回ずつ叩いて開き、開いたあとは、相手が閉じていない分だけ得点
 *   陣取り：15〜20 とブルを、先に 3 回叩いた人が自分のものにする（ほかの人はもう取れない）。取った数を競う
 * 1 回の番は 3 投。投げた位置は、狙い（x, y）・ばらつきの半径（spread）・乱数のシード（seed）から、ここで決める
 * 受け付けた操作は commands に記録し、Game.replay で同じゲームを再現できる
 */

import { createSeed, createRandom } from './random.js';
import { scoreAt, landing, isDouble, SPREAD_FLOOR, SPREAD_CEIL, WORLD } from './board.js';

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 4;
export const MODES = ['01', 'countup', 'cricket', 'territory', 'shanghai'];
export const SHANGHAI_ROUNDS = 7;
export const SHANGHAI_RINGS = ['single', 'double', 'triple'];
// 合計点を競うだけの遊び（上がりがない。ひとりは投げ切れば勝ち）
export const isScoreRace = (mode) => mode === 'countup' || mode === 'shanghai';
// 数字ごとの印を使う遊び
export const usesMarks = (mode) => mode === 'cricket' || mode === 'territory';
export const STARTS = [301, 501, 701];
export const DARTS_PER_TURN = 3;
export const CRICKET_TARGETS = [20, 19, 18, 17, 16, 15, 25]; // 25 はブル
export const COUNTUP_ROUNDS = 8;
// 終わらない試合を止める上限（ラウンド）
export const ROUND_LIMITS = { '01': 50, countup: COUNTUP_ROUNDS, cricket: 25, territory: 25, shanghai: SHANGHAI_ROUNDS };
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { throw: ['x', 'y', 'spread', 'seed'] };
const MAX_EVENTS = 60;

export const MODE_NAMES = { '01': '01', countup: 'カウントアップ', cricket: 'クリケット', territory: '陣取り', shanghai: 'シャンハイ' };

// その数字を取った席（まだなら null）
export const ownerOf = (marks, target) => {
    const seat = marks.findIndex(m => m[target] >= 3);
    return seat < 0 ? null : seat;
};

// 設定を読み替える（知らない値は既定にする）
export function normalizeOptions(options = {}) {
    const mode = MODES.includes(options.mode) ? options.mode : '01';
    const start = STARTS.includes(Number(options.start)) ? Number(options.start) : 501;
    return { mode, start, doubleOut: options.doubleOut === true };
}

export default class Game {
    // players: [{ name, isCPU }]（1〜4人）、options: { seed, mode, start, doubleOut }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error('1〜4人で遊びます');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, ...normalizeOptions(options) };
        const random = createRandom(seed);
        this.first = Math.floor(random() * players.length);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        const n = players.length;
        const { mode, start } = this.options;
        this.state = {
            current: this.first,
            turnCount: 0,                 // 終わった番の数
            scores: this.players.map(() => (mode === '01' ? start : 0)), // 01：残り、カウントアップ：合計、クリケット：得点、陣取り：取った数
            marks: this.players.map(() => Object.fromEntries(CRICKET_TARGETS.map(t => [t, 0]))),
            thrown: this.players.map(() => 0),   // 投げた数
            gained: this.players.map(() => 0),   // 得点した合計（バーストした投は数えない）
            turn: this.newTurn(this.first),
            previousTurn: null,
            result: null
        };
        this.commands = [];
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    newTurn(seat) {
        return { seat, throws: [], startScore: this.state ? this.state.scores[seat] : (this.options.mode === '01' ? this.options.start : 0), bust: false };
    }

    get mode() { return this.options.mode; }
    get current() { return this.state.result ? null : this.state.current; }
    get round() { return Math.floor(this.state.turnCount / this.players.length) + 1; }
    get roundLimit() { return ROUND_LIMITS[this.options.mode]; }
    isOver() { return !!this.state.result; }
    get winners() { return this.state.result ? this.state.result.winners : []; }
    // 結果の記録に使う勝者（1人なら、その席。引き分けや勝者なしは null）
    get winner() { return this.state.result?.winners.length === 1 ? this.state.result.winners[0] : null; }
    get dartsLeft() { return DARTS_PER_TURN - this.state.turn.throws.length; }

    // 今、操作できる席
    actors() {
        return this.isOver() ? [] : [this.state.current];
    }

    // 操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false（状態は変えない）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!Number.isInteger(playerId) || playerId < 0 || playerId >= this.players.length) return this.fail('席が正しくありません');
        if (!command || typeof command !== 'object' || command.type !== 'throw') return this.fail('操作が正しくありません');
        if (playerId !== this.state.current) return this.fail('あなたの番ではありません');
        const { x, y, spread, seed } = command;
        if (![x, y, spread, seed].every(v => typeof v === 'number' && Number.isFinite(v))) return this.fail('投げ方が正しくありません');
        // 記録に残す形にそろえる（狙いは 0.1mm、ばらつきは 0.1mm、シードは 32 ビットの整数）
        const clean = {
            type: 'throw',
            x: clamp(Math.round(x * 10) / 10, -WORLD, WORLD),
            y: clamp(Math.round(y * 10) / 10, -WORLD, WORLD),
            spread: clamp(Math.round(spread * 10) / 10, SPREAD_FLOOR, SPREAD_CEIL),
            seed: seed >>> 0
        };
        this.throwDart(playerId, clean);
        this.commands.push({ playerId, command: clean });
        return true;
    }

    throwDart(seat, command) {
        const s = this.state;
        const { mode } = this.options;
        const pos = landing(command.x, command.y, command.spread, command.seed);
        const info = scoreAt(pos.x, pos.y);
        const dart = s.turn.throws.length;
        const record = {
            dart, aim: { x: command.x, y: command.y }, spread: command.spread, x: pos.x, y: pos.y,
            ring: info.ring, number: info.number, mult: info.mult, points: info.points, label: info.label, name: info.name,
            scored: 0, bust: false, marks: 0
        };
        let finished = false;
        if (mode === '01') {
            const left = s.scores[seat] - info.points;
            const bust = left < 0 || (this.options.doubleOut && (left === 1 || (left === 0 && !isDouble(info))));
            if (bust) {
                record.bust = true;
                record.bustReason = left < 0 ? 'over' : left === 1 ? 'one' : 'double';
                s.scores[seat] = s.turn.startScore;
                s.turn.bust = true;
            } else {
                s.scores[seat] = left;
                record.scored = info.points;
                finished = left === 0;
            }
        } else if (mode === 'countup') {
            s.scores[seat] += info.points;
            record.scored = info.points;
        } else if (mode === 'shanghai') {
            const target = this.round;
            record.scored = info.number === target ? info.points : 0;
            s.scores[seat] += record.scored;
            const rings = new Set([...s.turn.throws, record].filter(t => t.number === target).map(t => t.ring));
            finished = SHANGHAI_RINGS.every(ring => rings.has(ring));
        } else if (mode === 'territory') {
            record.marks = this.territoryHit(seat, info);
            record.claimed = record.marks > 0 && this.state.marks[seat][info.number] >= 3 ? info.number : null;
            if (record.claimed !== null) s.scores[seat]++;
            const leader = this.territoryWinner();
            if (leader !== null) {
                s.thrown[seat]++;
                s.turn.throws.push(record);
                this.emit({ type: 'throw', seat, ...record });
                this.finish(leader, 'closed');
                this.endTurn(false);
                return;
            }
        } else {
            const r = this.cricketHit(seat, info);
            record.scored = r.points;
            record.marks = r.marks;
            s.scores[seat] += r.points;
            finished = this.cricketWinner(seat);
        }
        s.thrown[seat]++;
        s.gained[seat] += record.scored;
        s.turn.throws.push(record);
        this.emit({ type: 'throw', seat, ...record, remaining: mode === '01' ? s.scores[seat] : undefined });

        if (finished) {
            this.finish([seat], mode === 'cricket' ? 'closed' : mode === 'shanghai' ? 'shanghai' : 'zero');
            this.endTurn(false);
            return;
        }
        if (s.turn.throws.length >= DARTS_PER_TURN || s.turn.bust) this.endTurn(true);
    }

    // クリケット：当たったところの印と得点。印は 1 つずつ数え、3 つ目までは開く、それ以上は相手が閉じていない間だけ得点
    cricketHit(seat, info) {
        const target = info.number;
        if (!CRICKET_TARGETS.includes(target) || info.mult === 0) return { points: 0, marks: 0 };
        const marks = this.state.marks[seat];
        let points = 0;
        let added = 0;
        for (let i = 0; i < info.mult; i++) {
            if (marks[target] < 3) {
                marks[target]++;
                added++;
            } else if (this.players.some((_, other) => other !== seat && this.state.marks[other][target] < 3)) {
                points += target;
            }
        }
        return { points, marks: added };
    }

    // 陣取り：だれも取っていない数字にだけ、3 つまで印が付く
    territoryHit(seat, info) {
        const target = info.number;
        if (!CRICKET_TARGETS.includes(target) || info.mult === 0 || ownerOf(this.state.marks, target) !== null) return 0;
        const marks = this.state.marks[seat];
        const added = Math.min(info.mult, 3 - marks[target]);
        marks[target] += added;
        return added;
    }

    // 残りを全部取られても追いつかれない人が出るか、全部取り終えたら、勝った席の一覧（まだなら null）
    territoryWinner() {
        const { scores, marks } = this.state;
        const free = CRICKET_TARGETS.filter(t => ownerOf(marks, t) === null).length;
        const best = Math.max(...scores);
        const leaders = this.players.map((_, i) => i).filter(i => scores[i] === best);
        if (free === 0) return leaders;
        if (this.players.length === 1 || leaders.length !== 1) return null;
        return scores.every((n, i) => i === leaders[0] || n + free < best) ? leaders : null;
    }

    // 全部閉じて、得点が（ほかの全員と）同じかそれ以上なら勝ち
    cricketWinner(seat) {
        const s = this.state;
        if (!CRICKET_TARGETS.every(t => s.marks[seat][t] >= 3)) return false;
        return this.players.every((_, other) => other === seat || s.scores[other] <= s.scores[seat]);
    }

    endTurn(advance) {
        const s = this.state;
        s.previousTurn = s.turn;
        s.turnCount++;
        if (!advance) return; // 上がったので、次の番はない
        const limit = this.roundLimit;
        if (s.turnCount >= limit * this.players.length) {
            this.finishByLimit();
            return;
        }
        // 次の席（先手から順に回る）
        s.current = (s.current + 1) % this.players.length;
        s.turn = this.newTurn(s.current);
        this.emit({ type: 'turn', seat: s.current, round: this.round });
    }

    // ラウンドの上限で終わる：01 は残りが少ない人、ほかは得点（陣取りは取った数）が多い人（同じなら引き分け）
    finishByLimit() {
        const s = this.state;
        const { mode } = this.options;
        if (this.players.length === 1) {
            // 1人用：カウントアップは得点を競うだけなので、終わりまで投げたら勝ち。ほかは上がれなかったので勝者なし
            this.finish(isScoreRace(mode) ? [0] : [], 'limit');
            return;
        }
        let best;
        if (mode === '01') best = Math.min(...s.scores);
        else best = Math.max(...s.scores);
        const winners = this.players.map((_, i) => i).filter(i => s.scores[i] === best);
        this.finish(winners, 'limit');
    }

    finish(winners, reason) {
        this.state.result = { winners, reason };
        this.emit({ type: 'end', winners, reason });
    }

    // 1 投あたりの平均（バーストの投は 0 点）と、1 ラウンド（3 投）あたりの平均
    average(seat) {
        const t = this.state.thrown[seat];
        return t === 0 ? 0 : this.state.gained[seat] / t * DARTS_PER_TURN;
    }

    // ---- 道具 ----

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: structuredClone(this.options),
            commands: structuredClone(this.commands)
        };
    }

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

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// バーストした理由の文（理由がない出来事は「バースト」だけ）
export const BUST_TEXT = { over: '超えてバースト', one: '残り1でバースト', double: 'ダブルでなくバースト' };
export const bustText = (event) => BUST_TEXT[event.bustReason] ?? 'バースト';

// 結果の文（履歴・結果画面で使う）
export function resultText(game) {
    const r = game.state.result;
    if (!r) return '';
    if (r.winners.length === 0) return '上がれませんでした';
    if (r.winners.length > 1) {
        const names = r.winners.map(i => game.players[i].name).join('・');
        return r.winners.length === game.players.length ? `引き分け（${names}）` : `${names}が同点で1位`;
    }
    return `${game.players[r.winners[0]].name}の勝ち`;
}
