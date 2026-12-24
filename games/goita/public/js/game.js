/**
 * ごいたのゲームの進行。DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * 駒は1文字：K 王（玉）・H 飛・B 角・G 金・S 銀・N 馬・L 香・P し。席は 0→1→2→3 の順に番が回り、0と2、1と3が組
 * 操作：{ type:'lead', hide, attack }（手番を取った人が、1枚を伏せて攻める）・{ type:'receive', piece, attack }（受けて攻め返す）
 *       ・{ type:'pass' }（なし）・{ type:'shi', redeal }（し5枚の配り直しを選ぶ）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const PLAYERS = 4;
export const HAND_SIZE = 8;
export const TYPES = ['K', 'H', 'B', 'G', 'S', 'N', 'L', 'P'];
export const COUNTS = { K: 2, H: 2, B: 2, G: 4, S: 4, N: 4, L: 4, P: 10 };
export const POINTS = { K: 50, H: 40, B: 40, G: 30, S: 30, N: 20, L: 20, P: 10 };
export const NAMES = { K: '王', H: '飛', B: '角', G: '金', S: '銀', N: '馬', L: '香', P: 'し' };
export const TARGETS = [100, 150, 200];
export const DEFAULT_TARGET = 150;
export const COMMAND_FIELDS = { lead: ['hide', 'attack'], receive: ['piece', 'attack'], pass: [], shi: ['redeal'] };
const MAX_LOGS = 200;

export const normalizeTarget = (value) => (TARGETS.includes(Number(value)) ? Number(value) : DEFAULT_TARGET);
export const teamOf = (seat) => seat % 2;
export const partnerOf = (seat) => (seat + 2) % PLAYERS;
export const DECK = TYPES.flatMap((t) => Array(COUNTS[t]).fill(t));
export const sortPieces = (pieces) => [...pieces].sort((a, b) => TYPES.indexOf(a) - TYPES.indexOf(b));

// 受けられるか。同じ駒か、王（香と し は王で受けられない）
export const canReceive = (attack, piece) => piece === attack || (piece === 'K' && attack !== 'L' && attack !== 'P');

const without = (hand, piece) => {
    const rest = [...hand];
    rest.splice(rest.indexOf(piece), 1);
    return rest;
};

// first（伏せる駒か受ける駒）を出したあとに、攻めに使える駒の種類
// 王で攻められるのは、もう1枚の王が表で出ている（か自分が伏せた）とき・2枚とも持っていたとき・最後の1枚のとき
export function legalAttacks(hand, first, kingSeen) {
    if (!hand.includes(first)) return [];
    const rest = without(hand, first);
    const kingOk = rest.length === 1 || kingSeen || first === 'K' || rest.filter((p) => p === 'K').length === 2;
    return TYPES.filter((t) => rest.includes(t) && (t !== 'K' || kingOk));
}

// 配られた手の役。し6枚以上は、その場で点になる
export function handBonus(hand) {
    const shi = hand.filter((p) => p === 'P').length;
    if (shi < 6) return 0;
    const rest = hand.filter((p) => p !== 'P').map((p) => POINTS[p]);
    if (shi === 8) return 100;
    if (shi === 7) return rest[0] * 2;
    const [a, b] = hand.filter((p) => p !== 'P');
    return a === b ? POINTS[a] * 2 : Math.max(...rest);
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, target, cpuLevel }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error(`人数は${PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, target: normalizeTarget(options.target) };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [] }));
        this.scores = [0, 0];
        this.round = 0;
        this.dealer = Math.floor(this.random() * PLAYERS);
        this.phase = 'lead';      // shi・lead・answer・end
        this.turn = null;
        this.attacker = null;
        this.attack = null;
        this.table = [[], [], [], []]; // 席ごとに出した駒 { piece, kind: 'hide'|'receive'|'attack', open? }
        this.passed = [];
        this.asking = [];          // し5枚で、配り直しを選ぶ人
        this.history = [];
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.deal();
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    // 王が表で出ているか、席 seat が自分で伏せた
    kingSeen(seat) {
        return this.table.some((row, id) => row.some((t) => t.piece === 'K' && (t.kind !== 'hide' || id === seat)));
    }

    // 打てる操作の一覧（手番の人にだけ）
    legalFor(seat) {
        if (this.phase === 'end' || seat !== this.turn) return [];
        if (this.phase === 'shi') return [{ type: 'shi', redeal: false }, { type: 'shi', redeal: true }];
        const hand = this.players[seat].hand;
        const seen = this.kingSeen(seat);
        const kinds = TYPES.filter((t) => hand.includes(t));
        if (this.phase === 'lead') {
            return kinds.flatMap((hide) => legalAttacks(hand, hide, seen).map((attack) => ({ type: 'lead', hide, attack })));
        }
        const receives = kinds.filter((p) => canReceive(this.attack, p))
            .flatMap((piece) => legalAttacks(hand, piece, seen).map((attack) => ({ type: 'receive', piece, attack })));
        return [...receives, { type: 'pass' }];
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        const ok = this[command.type](playerId, command);
        if (!ok) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach((key) => { recorded[key] = command[key]; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    lead(seat, { hide, attack }) {
        if (this.phase !== 'lead') return this.fail('今は伏せて攻められません');
        const hand = this.players[seat].hand;
        if (!hand.includes(hide)) return this.fail('持っていない駒です');
        if (!legalAttacks(hand, hide, this.kingSeen(seat)).includes(attack)) return this.fail('その駒では攻められません');
        this.place(seat, hide, 'hide');
        this.place(seat, attack, 'attack');
        this.log(`${this.name(seat)}：1枚伏せて「${NAMES[attack]}」で攻め`);
        return this.afterAttack(seat, attack, hide);
    }

    receive(seat, { piece, attack }) {
        if (this.phase !== 'answer') return this.fail('今は受けられません');
        const hand = this.players[seat].hand;
        if (!hand.includes(piece)) return this.fail('持っていない駒です');
        if (!canReceive(this.attack, piece)) return this.fail(`「${NAMES[this.attack]}」はその駒で受けられません`);
        if (!legalAttacks(hand, piece, this.kingSeen(seat)).includes(attack)) return this.fail('その駒では攻められません');
        this.place(seat, piece, 'receive');
        this.place(seat, attack, 'attack');
        this.log(`${this.name(seat)}：「${NAMES[piece]}」で受けて「${NAMES[attack]}」で攻め`);
        return this.afterAttack(seat, attack, null);
    }

    pass(seat) {
        if (this.phase !== 'answer') return this.fail('今は「なし」を言えません');
        this.passed.push(seat);
        this.log(`${this.name(seat)}：なし`);
        const next = (seat + 1) % PLAYERS;
        if (next === this.attacker) {
            this.phase = 'lead';
            this.turn = this.attacker;
            this.attack = null;
        } else this.turn = next;
        return true;
    }

    shi(seat, { redeal }) {
        if (this.phase !== 'shi') return this.fail('今は選べません');
        if (typeof redeal !== 'boolean') return this.fail('操作が正しくありません');
        if (!redeal) {
            this.log(`${this.name(seat)}の し5枚：そのまま始めます`);
            this.asking = [];
            this.start();
            return true;
        }
        this.asking = this.asking.filter((s) => s !== seat);
        if (this.asking.length > 0) {
            this.turn = this.asking[0];
            return true;
        }
        this.log('し5枚のため、配り直します');
        this.deal();
        return true;
    }

    // ---- 進行 ----

    name(seat) {
        return this.players[seat].name;
    }

    place(seat, piece, kind) {
        const hand = this.players[seat].hand;
        hand.splice(hand.indexOf(piece), 1);
        this.table[seat].push({ piece, kind });
    }

    afterAttack(seat, attack, hide) {
        this.attacker = seat;
        this.attack = attack;
        this.passed = [];
        if (this.players[seat].hand.length === 0) {
            this.finishRound(seat, attack, hide);
            return true;
        }
        this.phase = 'answer';
        this.turn = (seat + 1) % PLAYERS;
        return true;
    }

    // 上がり。伏せた駒と上がりの駒が同じなら点は2倍
    finishRound(seat, piece, hide) {
        const doubled = hide === piece;
        const points = POINTS[piece] * (doubled ? 2 : 1);
        // 2倍を確かめられるように、伏せた駒を開く
        if (doubled) this.table[seat][this.table[seat].length - 2].open = true;
        this.log(`${this.name(seat)}の上がり：「${NAMES[piece]}」${doubled ? '（伏せた駒と同じで2倍）' : ''} ${points}点`);
        this.award(seat, points, { kind: 'finish', piece, doubled });
    }

    // seat の組に点を入れる。届かなければ、seat を親にして次の局
    award(seat, points, detail) {
        const team = teamOf(seat);
        this.scores[team] += points;
        this.history.push({ round: this.round, seat, team, points, scores: [...this.scores], ...detail });
        this.dealer = seat;
        if (this.scores[team] >= this.options.target) return this.endGame(team);
        return this.deal();
    }

    deal() {
        for (let guard = 0; guard < 200; guard++) {
            this.round++;
            const deck = shuffle([...DECK], this.random);
            this.players.forEach((p, seat) => { p.hand = sortPieces(deck.slice(seat * HAND_SIZE, (seat + 1) * HAND_SIZE)); });
            this.table = [[], [], [], []];
            this.passed = [];
            this.asking = [];
            this.attacker = null;
            this.attack = null;
            const shi = this.players.map((p) => p.hand.filter((x) => x === 'P').length);
            const special = shi.findIndex((n) => n >= 6);
            if (special >= 0) {
                const points = handBonus(this.players[special].hand);
                this.log(`${this.name(special)}は し${shi[special]}枚：${points}点`);
                const team = teamOf(special);
                this.scores[team] += points;
                this.history.push({ round: this.round, seat: special, team, points, scores: [...this.scores], kind: 'shi', hands: [{ seat: special, hand: [...this.players[special].hand] }] });
                this.dealer = special;
                if (this.scores[team] >= this.options.target) return this.endGame(team);
                continue;
            }
            const fives = [0, 1, 2, 3].filter((s) => shi[s] === 5);
            if (fives.length === 2 && teamOf(fives[0]) === teamOf(fives[1])) {
                const team = teamOf(fives[0]);
                this.log(`${this.name(fives[0])}と${this.name(fives[1])}が し5枚ずつ：この組の勝ちです`);
                this.history.push({ round: this.round, seat: fives[0], team, points: 0, scores: [...this.scores], kind: 'both', hands: fives.map((s) => ({ seat: s, hand: [...this.players[s].hand] })) });
                return this.endGame(team);
            }
            this.log(`第${this.round}局：親は${this.name(this.dealer)}`);
            if (fives.length > 0) {
                this.phase = 'shi';
                // 親から順に選ぶ
                this.asking = fives.sort((a, b) => ((a - this.dealer + 4) % 4) - ((b - this.dealer + 4) % 4));
                this.turn = this.asking[0];
                return true;
            }
            this.start();
            return true;
        }
        return this.endGame(this.scores[0] >= this.scores[1] ? 0 : 1);
    }

    start() {
        this.phase = 'lead';
        this.turn = this.dealer;
    }

    endGame(team) {
        this.phase = 'end';
        this.turn = null;
        this.winners = [team, team + 2];
        this.log(`${this.winners.map((id) => this.name(id)).join('と')}の組の勝ちです`);
        return true;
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
            players: this.players.map((p) => ({ name: p.name, isCPU: p.isCPU })),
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
