/**
 * 海戦ゲームの進行（2人）
 * ルールの中身は rules.js。ここでは、席と先手、操作の受け付けと記録、出来事の記録を受け持つ
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（先手はシードから決まる）
 * 艦の配置は「place」の操作として記録する（配置は両方が同時にでき、どちらが先でもよい）。両方が置けたら、先手から撃ち合う
 */

import { createSeed, createRandom } from './random.js';
import {
    createState, fleetProblem, normalizeFleet, placeFleet, fireProblem, fire, knowledge, cellOf, cellName,
    salvoSize, salvoProblem, fireSalvo, moveProblem, moveShip,
    FLEET, SIZE, NONE
} from './rules.js';

export const PLAYER_COUNT = 2;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { place: ['ships'], fire: ['x', 'y'], salvo: ['cells'], move: ['ship', 'dir'] };
const MAX_EVENTS = 60;

export default class Game {
    // players: [{ name, isCPU }]（2人）、options: { seed, chain, salvo, mobile }（salvo・mobile がない古い保存は、1発ずつ・動かない）
    constructor(players, options = {}) {
        if (players.length !== PLAYER_COUNT) throw new Error('2人で遊びます');
        const seed = (options.seed ?? createSeed()) >>> 0;
        const salvo = !!options.salvo;
        const mobile = !!options.mobile;
        this.options = { seed, chain: !!options.chain && !salvo, ...(salvo && { salvo }), ...(mobile && { mobile }) };
        const random = createRandom(seed);
        this.first = Math.floor(random() * PLAYER_COUNT);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.state = createState({ first: this.first, chain: this.options.chain, salvo, mobile });
        this.commands = [];
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    // 撃つ席（配置の途中は null）
    get current() {
        return this.state.phase === 'battle' ? this.state.current : null;
    }

    get phase() {
        return this.state.phase;
    }

    isOver() {
        return !!this.state.result;
    }

    get winner() {
        return this.state.result ? this.state.result.winner : null;
    }

    // 今、操作できる席（配置の途中は、まだ置いていない席すべて）
    actors() {
        if (this.isOver()) return [];
        if (this.state.phase === 'place') return [0, 1].filter(seat => !this.state.fleets[seat]);
        return [this.state.current];
    }

    // 撃てる手（相手の海の、まだ撃っていないマス）
    legalActions() {
        if (this.state.phase !== 'battle') return [];
        const incoming = this.state.incoming[1 - this.state.current];
        const list = [];
        for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (incoming[cellOf(x, y)] === NONE) list.push({ x, y });
        // 一斉射撃は組み合わせが多いので、先頭から必要な数を選んだ1つだけを返す
        if (this.state.salvo) return [{ type: 'salvo', cells: list.slice(0, salvoSize(this.state, this.state.current)) }];
        return list.map(c => ({ type: 'fire', ...c }));
    }

    // seat が相手の海について知っていること（rules.js の knowledge）
    knowledge(seat) {
        return knowledge(this.state, seat);
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false（状態は変えない）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (playerId !== 0 && playerId !== 1) return this.fail('席が正しくありません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        if (command.type === 'place') return this.place(playerId, command);
        if (command.type === 'move') return this.move(playerId, command);
        return command.type === 'salvo' ? this.salvo(playerId, command) : this.fire(playerId, command);
    }

    place(seat, command) {
        const s = this.state;
        if (s.phase !== 'place') return this.fail('配置はもう終わっています');
        if (s.fleets[seat]) return this.fail('もう配置しています');
        if (!Array.isArray(command.ships) || command.ships.some(ship => !ship || typeof ship !== 'object')) return this.fail('配置が正しくありません');
        const problem = fleetProblem(command.ships);
        if (problem) return this.fail(placeMessage(problem));
        const ships = normalizeFleet(command.ships);
        placeFleet(s, seat, ships);
        this.commands.push({ playerId: seat, command: { type: 'place', ships } });
        this.emit({ type: 'place', seat });
        if (s.phase === 'battle') this.emit({ type: 'start', first: s.first });
        return true;
    }

    move(seat, { ship, dir }) {
        const s = this.state;
        const problem = moveProblem(s, seat, ship, dir);
        if (problem) return this.fail(moveMessage(problem));
        moveShip(s, seat, ship, dir);
        this.commands.push({ playerId: seat, command: { type: 'move', ship, dir } });
        // どの艦がどこへ動いたかは、出来事に入れない（相手にも届くため）
        this.emit({ type: 'move', seat });
        return true;
    }

    fire(seat, command) {
        const s = this.state;
        if (s.salvo) return this.fail('一斉射撃では、まとめて撃ちます');
        const { x, y } = command;
        const problem = fireProblem(s, seat, x, y);
        if (problem) return this.fail(fireMessage(problem));
        const shot = fire(s, seat, x, y);
        this.commands.push({ playerId: seat, command: { type: 'fire', x, y } });
        this.emitShot(seat, { x, y, ...shot });
        if (s.result) this.emit({ type: 'end', winner: this.winner });
        return true;
    }

    salvo(seat, command) {
        const s = this.state;
        if (!s.salvo) return this.fail('1マスずつ撃ちます');
        const problem = salvoProblem(s, seat, command.cells);
        if (problem) return this.fail(fireMessage(problem));
        const cells = command.cells.map(({ x, y }) => ({ x, y }));
        const { shots } = fireSalvo(s, seat, cells);
        this.commands.push({ playerId: seat, command: { type: 'salvo', cells } });
        shots.forEach(shot => this.emitShot(seat, shot));
        if (s.result) this.emit({ type: 'end', winner: this.winner });
        return true;
    }

    // 撃った1発の出来事。沈めた艦は、名前と位置が相手に知らされる
    emitShot(seat, { x, y, result, ship }) {
        const event = { type: 'fire', seat, x, y, result };
        if (result === 'sunk') event.ship = { ...this.state.fleets[1 - seat][ship] };
        this.emit(event);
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

// 配置を断る理由の文（画面でも使う）
export function placeMessage(problem) {
    switch (problem?.code) {
        case 'range': return `${FLEET[problem.index]?.name ?? '艦'}が海からはみ出します`;
        case 'overlap': return `${FLEET[problem.index]?.name ?? '艦'}がほかの艦と重なります`;
        case 'count': return '艦が5隻そろっていません';
        default: return '配置が正しくありません';
    }
}

// 艦を動かせない理由の文
export function moveMessage(problem) {
    switch (problem?.code) {
        case 'mode': return '艦は動かせません';
        case 'moved': return '艦を動かせるのは、撃つ前の1回だけです';
        case 'damaged': return '当てられた艦は動かせません';
        case 'range': return '海からはみ出します';
        case 'overlap': return 'ほかの艦と重なります';
        case 'shot': return '撃たれたマスには入れません';
        case 'turn': return 'あなたの番ではありません';
        default: return 'そこへは動かせません';
    }
}

// 撃てない理由の文
export function fireMessage(problem) {
    switch (problem?.code) {
        case 'phase': return 'まだ配置の途中です';
        case 'turn': return 'あなたの番ではありません';
        case 'repeat': return 'そこはもう撃っています';
        case 'count': return `${problem.need}マス選んで撃ってください`;
        case 'over': return 'ゲームは終わっています';
        default: return 'そこは撃てません';
    }
}

// 撃った結果の文（履歴・知らせで使う）
export function resultText(event) {
    const name = cellName(event.x, event.y);
    if (event.result === 'sunk') return `${name}：命中、${FLEET[event.ship.index].name}を撃沈`;
    return event.result === 'hit' ? `${name}：命中` : `${name}：はずれ`;
}
