/**
 * どうぶつダービーのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（ダイスの目と出る順はシードから決まる）
 *
 * ルール
 * - 2〜6人。5頭のどうぶつが、16マスの道を走る。16マスを越えた（ゴールした）どうぶつが出たら終わり。コインは3枚から
 * - 走り始めは、どの頭も 1〜3 のマス。同じマスに来たどうぶつは上に重なる。下の頭が動くと、上の頭も一緒に運ばれる
 * - 順位は、先にいるほど上。同じマスなら、上に乗っているほど上
 * - 手番では、次のどれか1つをする
 *   - ダイスを引く：この区間でまだ走っていない1頭が、1〜3 進む。引いた人は1コイン
 *   - 区間の札を取る：その頭の一番上の札（5・3・2）。区間の終わりに、その頭が1位なら札の数、2位なら1、ほかは −1
 *   - 最後の賭け：全体の1位か最下位に、頭を選んで伏せて置く（頭ごとの賭け札は1人1枚ずつ）。
 *     ゴールのあと、当てた人は置いた順に 8・5・3・2・1・1、外した人は −1
 *   - 仕掛け板を置く：どうぶつも板もないマス（板どうしは隣に置けない。1マス目には置けない）に、+1 か −1 の板。
 *     踏まれたら持ち主に1コイン。+1 はもう1マス進んで上に乗り、−1 は1マス戻って下にもぐる。板は1人1枚で、置き直せる
 * - 5頭とも走ったら区間の精算をして、札と板を戻す。コインは0より少なくならない
 */

import { createSeed, createRandom } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const ANIMALS = ['rabbit', 'turtle', 'pig', 'cat', 'frog'];
export const ANIMAL_NAMES = ['うさぎ', 'かめ', 'ぶた', 'ねこ', 'かえる'];
export const TRACK = 16;                    // マスは 1〜16。17 以上はゴール
export const START_COINS = 3;
export const TILE_VALUES = [5, 3, 2];
export const FINAL_PAYOUTS = [8, 5, 3, 2, 1, 1];
export const DIE_MAX = 3;
const MAX_LOGS = 200;
const MAX_EVENTS = 24;
export const COMMAND_FIELDS = { roll: [], bet: ['animal'], final: ['animal', 'kind'], trap: ['space', 'side'] };

export const emptyTrack = () => Array.from({ length: TRACK + DIE_MAX + 2 }, () => []);

// track（マスごとの、下から上への並び）の中で animal を steps 進める。traps は { [マス]: { owner, side } }
// 戻り値は { from, to, moved, trap }（moved は一緒に運ばれた頭。下から上の順）。track を書き換える
export function moveAnimal(track, traps, animal, steps) {
    const from = track.findIndex(stack => stack.includes(animal));
    const moved = track[from].splice(track[from].indexOf(animal));
    const landed = from + steps;
    const trap = traps[landed] ?? null;
    const to = trap ? landed + trap.side : landed;
    if (trap && trap.side < 0) track[to].unshift(...moved);
    else track[to].push(...moved);
    return { from, landed, to, moved, trap };
}

// 順位の順の頭の番号（先頭が1位）
export function ranking(track) {
    const order = [];
    for (let space = track.length - 1; space >= 0; space--) order.push(...[...track[space]].reverse());
    return order;
}

export const isFinished = (track) => track.slice(TRACK + 1).some(stack => stack.length > 0);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            coins: START_COINS,
            tiles: [],              // この区間で取った札 { animal, value }
            used: []                // 最後の賭けに使った頭
        }));
        this.track = emptyTrack();
        const waiting = ANIMALS.map((_, i) => i);
        while (waiting.length > 0) {
            const animal = waiting.splice(Math.floor(this.random() * waiting.length), 1)[0];
            this.track[1 + Math.floor(this.random() * DIE_MAX)].push(animal);
        }
        this.traps = {};
        this.rolled = [];           // この区間で引いたダイス { animal, value }
        this.taken = ANIMALS.map(() => 0); // 頭ごとの、取られた区間の札の数
        this.finals = { win: [], lose: [] }; // 最後の賭け { seat, animal }（頭は本人のほかに見せない）
        this.leg = 1;
        this.phase = 'turn';        // turn：手番 / end：終わり
        this.turn = Math.floor(this.random() * players.length);
        this.history = [];          // 区間の精算の内訳
        this.tally = this.newTally();
        this.finalResults = null;
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.log(`${this.players[this.turn].name}から始めます`);
    }

    newTally() {
        return this.players.map(p => ({ seat: p.id, roll: 0, trap: 0, tiles: [], change: 0 }));
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.phase === 'turn' ? [this.turn] : [];
    }

    // その頭の、次に取れる区間の札の数（なければ null）
    nextTile(animal) {
        return TILE_VALUES[this.taken[animal]] ?? null;
    }

    // seat が仕掛け板を置けるマス
    trapSpaces(seat) {
        const others = Object.entries(this.traps).filter(([, t]) => t.owner !== seat).map(([s]) => Number(s));
        const spaces = [];
        for (let space = 2; space <= TRACK; space++) {
            if (this.track[space].length === 0 && others.every(s => Math.abs(s - space) > 1)) spaces.push(space);
        }
        return spaces;
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        const problem = this.problem(playerId, command);
        if (problem) return this.fail(problem);
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        this.commands.push({ playerId, command: recorded });
        this[command.type](playerId, recorded);
        return true;
    }

    // 断る理由（打てるなら null）。状態は変えない
    problem(seat, command) {
        const animalOk = Number.isInteger(command.animal) && command.animal >= 0 && command.animal < ANIMALS.length;
        switch (command.type) {
        case 'bet':
            if (!animalOk) return '頭が正しくありません';
            return this.nextTile(command.animal) === null ? 'その頭の札はもうありません' : null;
        case 'final':
            if (!animalOk || !['win', 'lose'].includes(command.kind)) return '賭けが正しくありません';
            return this.players[seat].used.includes(command.animal) ? 'その頭の賭け札はもう使いました' : null;
        case 'trap': {
            if (![1, -1].includes(command.side)) return '板の向きが正しくありません';
            if (!this.trapSpaces(seat).includes(command.space)) return 'そのマスには置けません';
            const same = this.traps[command.space];
            return same && same.side === command.side ? 'もうそこに置いています' : null;
        }
        default:
            return null;
        }
    }

    // ---- 手番の操作 ----

    roll(seat) {
        const waiting = ANIMALS.map((_, i) => i).filter(i => !this.rolled.some(r => r.animal === i));
        const animal = waiting[Math.floor(this.random() * waiting.length)];
        const value = 1 + Math.floor(this.random() * DIE_MAX);
        const player = this.players[seat];
        player.coins += 1;
        this.tally[seat].roll += 1;
        this.rolled.push({ animal, value });
        const move = moveAnimal(this.track, this.traps, animal, value);
        if (move.trap) {
            this.players[move.trap.owner].coins += 1;
            this.tally[move.trap.owner].trap += 1;
        }
        this.log(`${player.name}がダイスを引き、${ANIMAL_NAMES[animal]}が${value}進みました`);
        if (move.trap) this.log(`${this.players[move.trap.owner].name}の板（${move.trap.side > 0 ? '+1' : '−1'}）を踏みました`);
        this.emit({ type: 'roll', seat, animal, value, from: move.from, to: move.to, moved: move.moved, trap: move.trap ? { ...move.trap } : null });
        if (isFinished(this.track)) return this.endGame();
        if (this.rolled.length === ANIMALS.length) this.endLeg();
        this.advance();
    }

    bet(seat, { animal }) {
        const value = this.nextTile(animal);
        this.taken[animal]++;
        this.players[seat].tiles.push({ animal, value });
        this.log(`${this.players[seat].name}が${ANIMAL_NAMES[animal]}の札（${value}）を取りました`);
        this.emit({ type: 'bet', seat, animal, value });
        this.advance();
    }

    final(seat, { animal, kind }) {
        this.players[seat].used.push(animal);
        this.finals[kind].push({ seat, animal });
        this.log(`${this.players[seat].name}が全体の${kind === 'win' ? '1位' : '最下位'}に賭けました`);
        this.emit({ type: 'final', seat, kind });
        this.advance();
    }

    trap(seat, { space, side }) {
        Object.keys(this.traps).forEach(s => { if (this.traps[s].owner === seat) delete this.traps[s]; });
        this.traps[space] = { owner: seat, side };
        this.log(`${this.players[seat].name}が${space}マス目に板（${side > 0 ? '+1' : '−1'}）を置きました`);
        this.emit({ type: 'trap', seat, space, side });
        this.advance();
    }

    // ---- 進行と精算 ----

    advance() {
        this.turn = (this.turn + 1) % this.players.length;
    }

    pay(seat, amount) {
        const player = this.players[seat];
        const before = player.coins;
        player.coins = Math.max(0, before + amount);
        return player.coins - before;
    }

    endLeg() {
        const order = ranking(this.track);
        this.players.forEach(p => {
            const row = this.tally[p.id];
            row.tiles = p.tiles.map(t => ({ ...t, gain: t.animal === order[0] ? t.value : t.animal === order[1] ? 1 : -1 }));
            const moved = this.pay(p.id, row.tiles.reduce((s, t) => s + t.gain, 0));
            row.change = row.roll + row.trap + moved;
            row.coins = p.coins;
            p.tiles = [];
        });
        const entry = { leg: this.leg, order, players: this.tally };
        this.history.push(entry);
        this.log(`区間${this.leg}の精算。1位は${ANIMAL_NAMES[order[0]]}、2位は${ANIMAL_NAMES[order[1]]}`);
        this.rolled = [];
        this.taken = ANIMALS.map(() => 0);
        this.traps = {};
        this.tally = this.newTally();
        this.leg++;
        this.emit({ type: 'legEnd', entry: structuredClone(entry) });
    }

    endGame() {
        this.endLeg();
        const order = ranking(this.track);
        const settle = (kind, target) => {
            let hit = 0;
            return this.finals[kind].map(bet => {
                const gain = bet.animal === target ? FINAL_PAYOUTS[hit++] : -1;
                return { ...bet, kind, gain, moved: this.pay(bet.seat, gain) };
            });
        };
        this.finalResults = { winner: order[0], loser: order.at(-1), bets: [...settle('win', order[0]), ...settle('lose', order.at(-1))] };
        this.phase = 'end';
        const best = Math.max(...this.players.map(p => p.coins));
        this.winners = this.players.filter(p => p.coins === best).map(p => p.id);
        this.log(`${ANIMAL_NAMES[order[0]]}が1位、${ANIMAL_NAMES[order.at(-1)]}が最下位でゴール。${this.winners.map(id => this.players[id].name).join('・')}の勝ちです`);
        this.emit({ type: 'end', winners: [...this.winners] });
    }

    results() {
        return this.players.map(p => ({ seat: p.id, score: p.coins }));
    }

    // ---- 道具 ----

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState() });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    // 全員に見せてよい状態。最後の賭けは「誰が置いたか」だけ（終わったら finalResults で明かす）
    publicState() {
        return {
            phase: this.phase,
            leg: this.leg,
            turn: this.phase === 'turn' ? this.turn : null,
            track: this.track.map(stack => [...stack]),
            traps: structuredClone(this.traps),
            rolled: this.rolled.map(r => ({ ...r })),
            taken: [...this.taken],
            finals: { win: this.finals.win.map(b => b.seat), lose: this.finals.lose.map(b => b.seat) },
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, coins: p.coins, tiles: p.tiles.map(t => ({ ...t })) }))
        };
    }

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

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: { ...this.options },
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
