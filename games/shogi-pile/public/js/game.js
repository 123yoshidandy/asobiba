/**
 * 駒の山崩しの進行（DOM に依存しない。ブラウザ・テスト・オンライン対戦のサーバーで共通）
 * 番の人は、駒を1枚、指で引く。ほかの駒を崩さずに盤の外へ出せたら自分の物になり、続けて引ける
 * 崩れたか、盤の外へ出る前に指を離したら、次の人の番。全部取り終えたら、点の多い人の勝ち
 * 受け付けた操作（引いた道すじ）を commands に記録し、Game.replay で同じゲームを再現できる
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { BOARD, runDrag, applyDrag, decodePath } from './physics.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const PLAYER_COMMANDS = ['drag'];
export const MAX_PATH = 300;   // 1回の引きの刻みの数（12秒）
export const MAX_TURNS = 300;   // 指の位置だけ少し動かすような番が続いても、終わるようにする

export const KINDS = {
    ou: { name: '王', point: 10, count: 1 }, gyoku: { name: '玉', point: 10, count: 1 },
    hi: { name: '飛', point: 5, count: 2 }, kaku: { name: '角', point: 5, count: 2 },
    kin: { name: '金', point: 4, count: 4 }, gin: { name: '銀', point: 3, count: 4 },
    kei: { name: '桂', point: 2, count: 4 }, kyo: { name: '香', point: 2, count: 4 },
    fu: { name: '歩', point: 1, count: 8 }
};

const PILE_RADIUS = 78;

// 駒を1枚ずつ、中央のあたりへ落とす（z は落とした順）
export function makePile(random) {
    const kinds = shuffle(Object.entries(KINDS).flatMap(([kind, k]) => Array(k.count).fill(kind)), random);
    return kinds.map((kind, id) => {
        let x;
        let y;
        do {
            x = Math.floor(random() * (PILE_RADIUS * 2 + 1)) - PILE_RADIUS;
            y = Math.floor(random() * (PILE_RADIUS * 2 + 1)) - PILE_RADIUS;
        } while (x * x + y * y > PILE_RADIUS * PILE_RADIUS);
        return { id, kind, x: BOARD / 2 + x, y: BOARD / 2 + y, z: id, turn: Math.floor(random() * 41) - 20, out: false };
    });
}

const validPath = (path) => Array.isArray(path) && path.length >= 2 && path.length % 2 === 0 && path.length <= MAX_PATH * 2
    && path.every(Number.isInteger) && decodePath(path).every(p => p.every(v => v >= -80 && v <= BOARD + 80));

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.pieces = makePile(createRandom(seed));
        this.scores = this.players.map(() => 0);
        this.turn = 0;
        this.turns = 0;
        this.phase = 'play';
        this.winner = null;   // 席か 'draw'
        this.last = null;     // 直前の手 { seat, piece, path, status, shaken, before }
        this.commands = [];
        this.logs = [];
        this.lastError = null;
        this.log(`${this.players[0].name}の番から`);
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || command.type !== 'drag') return this.fail('今はその操作はできません');
        if (seat !== this.turn) return this.fail('今はあなたの番ではありません');
        const { piece: id, path } = command;
        const piece = this.pieces.find(p => p.id === id);
        if (!piece || piece.out) return this.fail('その駒は引けません');
        if (!validPath(path)) return this.fail('引き方が正しくありません');
        const recorded = { type: 'drag', piece: id, path: [...path] };
        const before = this.pieces.map(p => [p.x, p.y, p.out]);
        const drag = runDrag(this.pieces, id, recorded.path);
        this.pieces = applyDrag(this.pieces, drag);
        this.turns++;
        const kind = KINDS[piece.kind];
        const status = drag.status === 'moving' ? 'stop' : drag.status;
        this.last = { seat, piece: id, path: recorded.path, status, shaken: [...new Set(drag.shaken)], before };
        const name = this.players[seat].name;
        if (status === 'taken') {
            this.scores[seat] += kind.point;
            this.log(`${name}：${kind.name}を取った（+${kind.point}点）`);
        } else {
            this.log(status === 'fail' ? `${name}：山が崩れた` : `${name}：指を離した`);
            this.turn = (seat + 1) % this.players.length;
        }
        if (this.pieces.every(p => p.out) || this.turns >= MAX_TURNS) this.finish();
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    finish() {
        const best = Math.max(...this.scores);
        const leaders = this.players.map(p => p.id).filter(seat => this.scores[seat] === best);
        this.winner = leaders.length === 1 ? leaders[0] : 'draw';
        this.phase = 'end';
        this.log(this.winner === 'draw' ? '引き分けです' : `${this.players[this.winner].name}の勝ち`);
    }

    log(text) {
        this.logs.push(text);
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
            if (!game.applyCommand(playerId, command)) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
        });
        return game;
    }
}
