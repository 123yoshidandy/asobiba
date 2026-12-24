/**
 * マンカラ（カラハ方式。2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール（カラハ。6穴・各4個・合計48個）
 * - 盤は向かい合う2段の6穴と、両端のストア。各穴に4個ずつ入れて始める。先手は部屋ごとに決まる（options.firstSeat、既定は席0）
 * - 自分の側の穴を1つ選び、種を全部取って、反時計回りに隣の穴から1つずつ蒔く。自分のストアには入れ、相手のストアは飛ばす
 * - 最後の1つがストアに入ったら、続けてもう一度蒔く
 * - 最後の1つが自分の側の空の穴に入り、向かいの穴に種があれば、向かいの種と最後の1つを自分のストアへ取る（向かいが空なら取らない）
 * - どちらかの側の穴がすべて空になったら終わり。残った種は、その側の持ち主のストアに入る。ストアの種が多い方の勝ち。同じなら引き分け
 *
 * ルールにない点・画面の都合で決めた点（README にも書く）
 * - 13個以上の穴は、1周して元の穴にも入れる。元の穴は空とみなす（最後がそこなら取る）
 * - 24個を超えたら勝ちは決まるが、終わりの決まりどおり最後まで進める
 */

import { initialBoard, legalMoves, applyMove, scoresOf, pitName, storeOf, PITS, SEEDS, PIT_CHOICES, SEED_CHOICES } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 60;

export const COMMAND_FIELDS = { move: ['pit'] };

// オプションを確かめる。穴の数（pits）と石の数（seeds）は、既定（6・4）なら記録に入れない
export function normalizeOptions(options = {}) {
    const { pits, seeds, ...rest } = options;
    if (pits !== undefined && !PIT_CHOICES.includes(pits)) throw new Error('穴の数が正しくありません');
    if (seeds !== undefined && !SEED_CHOICES.includes(seeds)) throw new Error('石の数が正しくありません');
    return { ...rest, ...(pits !== undefined && pits !== PITS ? { pits } : {}), ...(seeds !== undefined && seeds !== SEEDS ? { seeds } : {}) };
}

class Game {
    // players: [{ name, isCPU, cpuLevel }]（先手の席は options.firstSeat、既定は席0）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = normalizeOptions(options);
        this.pits = this.options.pits ?? PITS;
        this.seeds = this.options.seeds ?? SEEDS;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = initialBoard(this.pits, this.seeds);
        this.firstSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.firstSeat;
        this.ply = 0;
        this.phase = 'play';
        this.winner = null;      // 勝った席（引き分けは null）
        this.lastMove = null;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.isOver() ? [] : [this.current];
    }

    // 席が選べる穴の番号
    moves(seat = this.current) {
        return legalMoves(this.board, seat);
    }

    scores() {
        return scoresOf(this.board);
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object' || command.type !== 'move') return this.fail('操作が正しくありません');
        const { pit } = command;
        if (!Number.isInteger(pit) || pit < 0 || pit > this.pits * 2 || pit === storeOf(0, this.pits)) return this.fail('穴が正しくありません');
        if (!this.moves(playerId).includes(pit)) return this.fail('その穴は選べません');
        this.play(playerId, pit);
        this.commands.push({ playerId, command: { type: 'move', pit } });
        return true;
    }

    play(seat, pit) {
        const before = [...this.board];
        const result = applyMove(this.board, seat, pit);
        this.board = result.board;
        this.ply++;
        const { path, captured, extra, swept } = result;
        this.lastMove = { seat, pit, path: [...path], captured, extra };
        this.log(`${this.players[seat].name}：${pitName(pit, this.pits)}（${before[pit]}個）${extra ? '・もう一度' : ''}${captured ? `・${captured.count}個を取る` : ''}`);
        this.pushEvent({ type: 'move', seat, pit, before, path, captured, extra, swept });
        if (result.over) this.finish(swept);
        else this.current = extra ? seat : 1 - seat;
    }

    finish(swept) {
        const [a, b] = this.scores();
        this.phase = 'end';
        this.winner = a > b ? 0 : b > a ? 1 : null;
        if (swept) this.log(`残りの${swept.count}個は${this.players[swept.seat].name}のストアへ`);
        this.log(`終わり：${a} 対 ${b}。${this.winner === null ? '引き分け' : `${this.players[this.winner].name}の勝ち`}`);
        this.pushEvent({ type: 'end', winner: this.winner, scores: [a, b] });
    }

    // ---- 記録 ----

    // これまでに記録した行の数（前を捨てても減らない。オンラインで新しい行だけを送る番号）
    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) this.logDropped += this.logs.splice(0, this.logs.length - MAX_LOGS).length;
    }

    pushEvent(event) {
        this.events.push({ ...event, seq: ++this.eventSeq });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU, cpuLevel: p.cpuLevel })),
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

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game);
