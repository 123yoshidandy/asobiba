/**
 * 17歩（配牌34枚から13枚を選ぶ2人の勝負）。進行とビュー
 * 操作の名前と保存の形（{ players, options, commands }）は game.js と同じ。options.seventeen が目印
 *
 * 局の流れ
 * - select：2人がそれぞれ34枚から13枚のテンパイを選ぶ（順番はない）
 * - discard：親から交互に、残り21枚から1枚ずつ捨てる（1人17枚まで）。相手の当たり牌で、満貫以上ならその場でロン
 * - result：局の結果。2人が「次へ」を送ったら、次の局か終局へ
 * 役の扱い：2人ともリーチをしたとみなす。一発（相手の1枚目）・河底（最後の1枚）・ドラ・裏ドラ・赤を数える。
 * 自分の捨て牌に待ちがあればフリテンでロンできない。満貫未満の当たり牌は流れる
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { kindOf, toCounts, TILE_COUNT } from './tiles.js';
import { waitsOf } from './shanten.js';
import { evaluateWin, payments } from './scoring.js';

export const SEVENTEEN_PLAYERS = 2;
export const POOL_SIZE = 34;
export const HAND_SIZE = 13;
export const DISCARD_LIMIT = 17;
export const MANGAN_BASE = 2000;
const START = 25000;
const HANDS = { east: 4, south: 8 };
const MAX_LOGS = 300;
const MAX_EVENTS = 200;
const FIELDS = { select: ['tiles'], discard: ['tile'], next: [] };
const normalizeLevel = createNormalizeLevel();

// 13枚の待ち（自分で4枚使っている種類は待ちにならない）
export const handWaits = (tiles) => waitsOf(toCounts(tiles));

// 待ちの種類 kind でロンしたときの評価（状況は ctx で足す）。役がなければ null
export function valueOf(tiles, kind, ctx) {
    const winTile = [0, 1, 2, 3].map(i => kind * 4 + i).find(id => !tiles.includes(id)) ?? kind * 4 + 1;
    // 和了牌が赤にならないように、赤でない番号を先に使う
    const plain = [1, 2, 3, 0].map(i => kind * 4 + i).find(id => !tiles.includes(id)) ?? winTile;
    return evaluateWin({ hand: [...tiles, plain], melds: [], winTile: plain, tsumo: false, riichi: 1, ...ctx });
}

export default class Seventeen {
    constructor(players, options = {}) {
        if (players.length !== SEVENTEEN_PLAYERS) throw new Error('17歩は2人で遊びます');
        const seed = (options.seed ?? createSeed()) >>> 0;
        const length = HANDS[options.length] ? options.length : 'east';
        this.seventeen = true;
        this.seats = SEVENTEEN_PLAYERS;
        this.options = { seed, length, level: normalizeLevel(options.level), seventeen: true };
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, score: START }));
        this.firstDealer = Math.floor(this.random() * this.seats);
        this.totalHands = HANDS[length];
        this.handNo = 0;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.result = null;
        this.final = null;
        this.startHand();
    }

    get dealer() {
        return (this.firstDealer + this.handNo - 1) % this.seats;
    }

    get roundWind() {
        return this.handNo > 4 ? 28 : 27;
    }

    get roundName() {
        return `${this.handNo > 4 ? '南' : '東'}${(this.handNo - 1) % 4 + 1}局`;
    }

    seatWind(seat) {
        return seat === this.dealer ? 27 : 28;
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        if (this.phase === 'select') return this.players.map(p => p.id).filter(s => !this.h.chosen[s]);
        if (this.phase === 'discard') return [this.h.turn];
        if (this.phase === 'result') return this.players.map(p => p.id).filter(s => !this.acks.has(s));
        return [];
    }

    startHand() {
        this.handNo++;
        const tiles = shuffle(Array.from({ length: TILE_COUNT }, (_, i) => i), this.random);
        const hands = [0, 1].map(() => tiles.splice(0, POOL_SIZE).sort((a, b) => a - b));
        // 対子が6組そろわない配牌は配り直す（どちらにも、必ず七対子のテンパイが作れるようにする）
        if (hands.some(hand => toCounts(hand).filter(n => n >= 2).length < 6)) {
            this.handNo--;
            return this.startHand();
        }
        this.h = {
            hands,                  // 手元の牌（選ぶ前は34枚、選んだあとは残りの21枚から捨てる）
            chosen: [null, null],   // 選んだ13枚
            discards: [[], []],
            dora: tiles[0],
            ura: tiles[1],
            turn: this.dealer,
            drawn: null
        };
        this.result = null;
        this.phase = 'select';
        this.log(this.roundName);
        this.emit({ type: 'start', dealer: this.dealer });
    }

    optionsFor(seat) {
        if (this.phase === 'select' && !this.h.chosen[seat]) return { type: 'select' };
        if (this.phase === 'discard' && this.h.turn === seat) return { type: 'discard', discards: [...this.h.hands[seat]] };
        if (this.phase === 'result' && !this.acks.has(seat)) return { type: 'next' };
        return null;
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('対局は終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(FIELDS, command.type)) return this.fail('今はその操作はできません');
        const recorded = { type: command.type };
        FIELDS[command.type].forEach(key => {
            if (command[key] !== undefined) recorded[key] = structuredClone(command[key]);
        });
        const h = this.h;
        if (command.type === 'select') {
            if (this.phase !== 'select' || h.chosen[playerId]) return this.fail('今はその操作はできません');
            const tiles = recorded.tiles;
            const pool = h.hands[playerId];
            if (!Array.isArray(tiles) || tiles.length !== HAND_SIZE || new Set(tiles).size !== HAND_SIZE || !tiles.every(id => pool.includes(id))) {
                return this.fail('13枚を選んでください');
            }
            if (handWaits(tiles).length === 0) return this.fail('テンパイしていないので決められません');
            recorded.tiles = [...tiles].sort((a, b) => a - b);
            this.commands.push({ playerId, command: recorded });
            h.chosen[playerId] = [...recorded.tiles];
            h.hands[playerId] = pool.filter(id => !tiles.includes(id));
            this.log(`${this.players[playerId].name}：手を決めた`);
            if (h.chosen.every(Boolean)) this.phase = 'discard';
            return true;
        }
        if (command.type === 'discard') {
            if (this.phase !== 'discard') return this.fail('今はその操作はできません');
            if (playerId !== h.turn) return this.fail('あなたの番ではありません');
            if (!h.hands[playerId].includes(recorded.tile)) return this.fail('その牌は捨てられません');
            this.commands.push({ playerId, command: recorded });
            this.discard(playerId, recorded.tile);
            return true;
        }
        if (this.phase !== 'result' || this.acks.has(playerId)) return this.fail('今はその操作はできません');
        this.commands.push({ playerId, command: recorded });
        this.acks.add(playerId);
        if (this.acks.size === this.seats) this.advance();
        return true;
    }

    discard(seat, tile) {
        const h = this.h;
        h.hands[seat].splice(h.hands[seat].indexOf(tile), 1);
        h.discards[seat].push(tile);
        this.emit({ type: 'discard', seat, tile });
        const other = 1 - seat;
        const last = h.discards.every(list => list.length >= DISCARD_LIMIT);
        const win = this.ronValue(other, tile, { ippatsu: h.discards[seat].length === 1, houtei: last });
        if (win) return this.settle(other, seat, tile, win);
        if (last) return this.settle(null);
        h.turn = h.discards[other].length < DISCARD_LIMIT ? other : seat;
    }

    isFuriten(seat) {
        const thrown = new Set(this.h.discards[seat].map(kindOf));
        return handWaits(this.h.chosen[seat]).some(k => thrown.has(k));
    }

    // seat が tile でロンできるならその評価（満貫以上だけ）
    ronValue(seat, tile, { ippatsu, houtei }) {
        const h = this.h;
        const hand = h.chosen[seat];
        if (!handWaits(hand).includes(kindOf(tile)) || this.isFuriten(seat)) return null;
        const r = evaluateWin({
            hand: [...hand, tile], melds: [], winTile: tile, tsumo: false, riichi: 1, ippatsu, houtei,
            seatWind: this.seatWind(seat), roundWind: this.roundWind, dealer: seat === this.dealer,
            doraIndicators: [h.dora], uraIndicators: [h.ura]
        });
        return r && r.base >= MANGAN_BASE ? r : null;
    }

    settle(winner, from = null, tile = null, r = null) {
        const deltas = [0, 0];
        let win = null;
        if (winner !== null) {
            const points = payments(r.base, { dealer: winner === this.dealer, tsumo: false }).ron;
            deltas[winner] = points;
            deltas[from] = -points;
            win = { seat: winner, from, tile, han: r.han, fu: r.fu, yakuman: r.yakuman, yaku: r.yaku, limit: r.limit, points };
            this.log(`${this.players[winner].name}：ロン（${this.players[from].name}から） ${r.limit} ${points}点`);
        } else {
            this.log('流局');
        }
        deltas.forEach((d, i) => { this.players[i].score += d; });
        this.result = {
            type: winner === null ? 'draw' : 'win', win, deltas,
            hands: this.h.chosen.map(hand => [...hand]),
            dealer: this.dealer, roundName: this.roundName,
            doraIndicators: [this.h.dora], uraIndicators: [this.h.ura],
            scores: this.players.map(p => p.score)
        };
        this.phase = 'result';
        this.acks = new Set();
        this.emit({ type: 'result' });
    }

    advance() {
        if (this.handNo < this.totalHands && this.players.every(p => p.score >= 0)) return this.startHand();
        const order = (seat) => (seat - this.firstDealer + this.seats) % this.seats;
        const ranking = [...this.players].sort((a, b) => b.score - a.score || order(a.id) - order(b.id));
        this.phase = 'end';
        this.final = ranking.map((p, i) => ({ seat: p.id, rank: i + 1, score: p.score }));
        this.log(`終局：${ranking[0].name}がトップ`);
        this.emit({ type: 'end' });
    }

    // seat（null は観戦者）から見てよいものだけ。相手の34枚・選んだ手・待ちは、局が終わるまで入れない
    viewFor(seat, { since = 0, events = true } = {}) {
        const h = this.h;
        const me = seat ?? null;
        return {
            you: me,
            seventeen: true,
            phase: this.phase,
            length: this.options.length,
            handNo: this.handNo,
            totalHands: this.totalHands,
            roundName: this.roundName,
            dealer: this.dealer,
            turn: this.phase === 'discard' ? h.turn : null,
            doraIndicators: [h.dora],
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, score: p.score,
                seatWind: this.seatWind(p.id),
                ready: !!h.chosen[p.id],
                discards: [...h.discards[p.id]],
                hand: p.id === me && h.chosen[p.id] ? [...h.chosen[p.id]] : null,
                pool: p.id === me ? [...h.hands[p.id]] : null
            })),
            options: me !== null ? this.optionsFor(me) : null,
            waiting: this.actors().filter(s => s !== me),
            me: me !== null && h.chosen[me] ? this.waitInfo(me) : null,
            result: this.result ? structuredClone(this.result) : null,
            final: this.final ? structuredClone(this.final) : null,
            logs: this.logs.slice(Math.max(0, since - this.logDropped)),
            logCount: this.logTotal,
            events: events ? this.events.map(event => ({ ...event })) : []
        };
    }

    // 本人の待ち。mangan は、一発と裏ドラがなくても満貫に届くか
    waitInfo(seat) {
        const hand = this.h.chosen[seat];
        const ctx = { seatWind: this.seatWind(seat), roundWind: this.roundWind, dealer: seat === this.dealer, doraIndicators: [this.h.dora] };
        const waits = handWaits(hand).map(kind => ({ kind, mangan: (valueOf(hand, kind, ctx)?.base ?? 0) >= MANGAN_BASE }));
        return { waits, furiten: this.isFuriten(seat) };
    }

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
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
}
