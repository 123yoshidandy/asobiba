/**
 * まわり将棋のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（出目はシードから決まる）
 *
 * ルール（地方で違うので、次の形に決めた。README を参照）
 * - 2〜4人。駒は歩から始め、自分の陣地の角に置く。順に金将4枚を振り、出た点の数だけ盤の外周を進む
 * - 陣地を通るか着くと、1周ごとに駒が出世する。いちばん上の駒で1周すると上がり（そこで終わる）
 * - 振り駒：裏0・表1・横5・立ち10・逆さ20。4枚とも裏は8。重なる・落ちると進めない
 * - 追い越し（rules.sleep）：追い越した相手が自分と同じ位か下なら、寝かせる（次の番は1回休み）。寝た駒は、別の駒が通っても起きる。角の駒は寝ない
 * - 角で飛ぶ（rules.corner）：自分の陣地でない角にぴったり止まると、次の角へ飛ぶ（飛び越した駒は起こせるが寝かせられない）
 * - 裏なしでもう一度（rules.again）：裏の駒がなければ続けて振る（2回まで）
 * - 巡の上限（通し150・短め90）まで終わらなければ、先に進んでいる人の勝ち
 */

import { createSeed, createRandom } from './random.js';
import {
    LAP, COURSES, RULE_IDS, MAX_AGAIN, normalizeCourse, normalizeRule, homeOf, isCorner, throwPieces
} from './course.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
const MAX_LOGS = 200;
const MAX_EVENTS = 200;

export const COMMAND_FIELDS = { roll: [] };

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, course, sleep, corner, again, firstSeat }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, course: normalizeCourse(options.course) };
        RULE_IDS.forEach(id => { this.options[id] = normalizeRule(id, options[id]); });
        this.ranks = COURSES[this.options.course].ranks;
        this.maxRounds = COURSES[this.options.course].maxRounds;
        this.goal = this.ranks.length * LAP;   // 上がりまでに進むマスの数
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            home: homeOf(id, players.length),
            progress: 0,      // 始めてから進んだマスの数
            asleep: false,    // 寝かされている（次の番は休み）
            turns: 0          // 振った回数
        }));
        this.firstSeat = Number.isInteger(options.firstSeat) && options.firstSeat > 0 && options.firstSeat < players.length ? options.firstSeat : 0;
        if (this.firstSeat) this.options.firstSeat = this.firstSeat;
        this.turn = this.firstSeat;
        this.round = 1;
        this.phase = 'roll';       // roll：振る / end：終わり
        this.againCount = 0;       // 続けて振った回数
        this.lastThrow = null;     // 直前の振り駒 { seat, faces, spill, value }
        this.winners = [];
        this.capped = false;       // 巡の上限で終わった
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.emit({ type: 'turn', seat: this.turn, round: 1 });
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    // いるマス（0〜31）
    posOf(player) {
        return (player.home + player.progress) % LAP;
    }

    // いまの位の番号（0 が歩）。上がったあとは、いちばん上のまま
    rankOf(player) {
        return Math.min(this.ranks.length - 1, Math.floor(player.progress / LAP));
    }

    // 断る操作は状態を変えない
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object' || command.type !== 'roll') return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        this.roll(playerId);
        this.commands.push({ playerId, command: { type: 'roll' } });
        return true;
    }

    roll(seat) {
        const player = this.players[seat];
        const thrown = throwPieces(this.random);
        player.turns += 1;
        this.lastThrow = { seat, ...thrown };
        this.emit({ type: 'roll', seat, faces: [...thrown.faces], spill: thrown.spill, value: thrown.value });
        if (thrown.spill) this.log(`${player.name}：駒が重なって、進めない`);
        else if (thrown.value === 0) this.log(`${player.name}：0で、進めない`);
        else {
            this.log(`${player.name}：${thrown.value}進む`);
            this.advance(seat, thrown.value);
            if (this.phase === 'end') return;
        }
        const again = this.options.again && !thrown.spill && !thrown.faces.includes('back') && this.againCount < MAX_AGAIN;
        if (again) {
            this.againCount += 1;
            this.emit({ type: 'turn', seat, round: this.round, again: true });
            this.log(`${player.name}：裏がないので、もう一度`);
            return;
        }
        this.endTurn();
    }

    // 駒を value マス進める。追い越し・出世・角の飛びまで
    advance(seat, value) {
        const player = this.players[seat];
        this.walk(seat, value, true);
        if (this.phase === 'end') return;
        const pos = this.posOf(player);
        if (this.options.corner && isCorner(pos) && pos !== player.home) {
            const to = (pos + LAP / 4) % LAP;
            this.emit({ type: 'jump', seat, from: pos, to });
            this.log(`${player.name}：角に止まって、次の角へ飛ぶ`);
            this.walk(seat, LAP / 4, false);
        }
    }

    // steps マス進める。canSleep：追い越した相手を寝かせられるか（角の飛びでは寝かせない）
    walk(seat, steps, canSleep) {
        const player = this.players[seat];
        const start = player.progress;
        const rank = this.rankOf(player);
        // 上がりの分より先へは進まない
        const length = Math.min(steps, this.goal - start);
        const from = this.posOf(player);
        const passed = new Set();
        for (let i = 1; i < Math.min(length, LAP); i++) passed.add((from + i) % LAP);
        // 1周より多く進むときは、自分のいた場所にいる駒も追い越す
        if (length > LAP) passed.add(from);
        player.progress = start + length;
        if (canSleep) this.emit({ type: 'move', seat, from, to: this.posOf(player), steps: length });
        if (this.options.sleep) this.pass(seat, passed, rank, canSleep);
        const before = Math.floor(start / LAP);
        const after = Math.floor(player.progress / LAP);
        if (after > before) {
            if (player.progress >= this.goal) {
                this.endGame([seat]);
                return;
            }
            this.emit({ type: 'promote', seat, rank: this.rankOf(player) });
            this.log(`${player.name}：${this.ranks[this.rankOf(player)]}に出世`);
        }
    }

    // 追い越した駒：寝ている駒は起こし、同じ位か下の駒は寝かせる（角は安全）
    pass(seat, cells, rank, canSleep) {
        for (const other of this.players) {
            if (other.id === seat) continue;
            const pos = this.posOf(other);
            if (!cells.has(pos)) continue;
            if (other.asleep) {
                other.asleep = false;
                this.emit({ type: 'wake', seat: other.id, by: seat });
                this.log(`${other.name}：通ってもらって起きた`);
            } else if (canSleep && !isCorner(pos) && this.rankOf(other) <= rank) {
                other.asleep = true;
                this.emit({ type: 'sleep', seat: other.id, by: seat });
                this.log(`${other.name}：追い越されて、ひと休み`);
            }
        }
    }

    // 次の人へ。寝ている人は、起きるだけで1回休み
    endTurn() {
        this.againCount = 0;
        for (let i = 0; i <= this.players.length; i++) {
            this.turn = (this.turn + 1) % this.players.length;
            if (this.turn === this.firstSeat) {
                this.round++;
                if (this.round > this.maxRounds) return this.endByCap();
            }
            const next = this.players[this.turn];
            if (!next.asleep) break;
            next.asleep = false;
            this.emit({ type: 'rest', seat: this.turn });
            this.log(`${next.name}：1回休み`);
        }
        this.emit({ type: 'turn', seat: this.turn, round: this.round });
        return true;
    }

    endByCap() {
        this.round = this.maxRounds;
        const best = Math.max(...this.players.map(p => p.progress));
        this.capped = true;
        this.endGame(this.players.filter(p => p.progress === best).map(p => p.id));
    }

    // 順位：進んだ数の多い順（同じなら同順位）
    results() {
        const ranked = this.players
            .map(p => ({ seat: p.id, progress: p.progress, rank: this.rankOf(p), turns: p.turns }))
            .sort((a, b) => b.progress - a.progress);
        let place = 0;
        return ranked.map((r, i) => {
            if (i === 0 || r.progress !== ranked[i - 1].progress) place = i + 1;
            return { ...r, place };
        });
    }

    endGame(winners) {
        this.phase = 'end';
        this.winners = winners;
        this.emit({ type: 'end', winners: [...winners], capped: this.capped });
        const names = winners.map(w => this.players[w].name).join('・');
        this.log(this.capped ? `上限の巡になった。いちばん先の ${names} の勝ち` : `${names}の上がり！`);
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
