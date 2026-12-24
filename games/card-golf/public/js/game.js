/**
 * カードゴルフ（トランプのゴルフ）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方・山札の戻し方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'TD'・'KH'）。T は10。ジョーカーは使わない
 * 席は 0 から順に回る
 *
 * ルール
 * - 2〜4人。52枚を使う。各自の前に、伏せた札を6枚（2行×3列）並べる。残りを山札にして、1枚めくって捨て札にする
 * - 最初に、自分の札を2枚だけ表にする（どれを表にするかは自分で決める）
 * - 自分の番には、次のどちらかで札を手に入れる
 *   ・山札から1枚引く（引いた札は本人だけが見る）
 *   ・捨て札の一番上を取る
 * - 手に入れた札は、自分の6枚のどれかと入れ替える（入れ替えた札は表にして捨て札へ）。山札から引いたときだけ、入れ替えずに捨てて、
 *   伏せた札を1枚めくってもよい。捨て札から取ったときは、必ず入れ替える
 * - 6枚すべてが表になった人が出たら、ほかの人は最後に1手ずつ打つ。そのあとホール（局）が終わり、全員の札をすべて表にして点を数える
 * - 点（少ないほどよい）：A は1点、2は−2点、3〜10はその数、J・Q は10点、K は0点
 *   縦に同じ数字が並ぶ列（同じ列の上下が同じ数字）は、その列の2枚とも0点
 * - 3・6・9ホールのどれかを遊び、合計が最も少ない人の勝ち（同じなら同着）
 *
 * 細かい所は、次のように決めた
 * - 最初に始める人は、シードから決める。次のホールは、1つ隣の席から始める（最初に表にする札も、その人から順に決める）
 * - 山札がなくなったら、捨て札の一番上以外を切り直して山札にする（シードの乱数を使う）
 * - 全部表の人も、最後の1手では、入れ替えるか、捨てるだけ（めくる札がない）。引いた札を捨てるだけの手も打てる
 * - 手が終わらないまま続かないように、1つのホールの手数に上限を置く（1人あたり MAX_TURNS 手。普通の対戦では届かない）。
 *   上限に届いたら、そのホールは終わりとして点を数える
 *
 * だれが何を知っているか：その席から見える情報だけが、ビュー（game-view.js）に入る。CPU とヒントもビューだけで決める
 * - 伏せた札の中身は、自分のものも見えない（めくるか、ホールの終わりまで）
 * - 山札から引いた札は、決めるまで本人だけが見る。捨て札から取った札は全員が見える
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const SUITS = ['S', 'H', 'C', 'D'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const ROUND_CHOICES = [3, 6, 9];
export const GRID_SIZE = 6;
export const COLUMNS = 3;
export const MAX_TURNS = 40;
const MAX_LOGS = 300;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { reveal: ['pos'], draw: [], take: [], swap: ['pos'], discard: ['pos'] };

export const rankOf = (card) => card[0];
export const suitOf = (card) => card[1];
export const normalizeRounds = (value) => (ROUND_CHOICES.includes(Number(value)) ? Number(value) : 9);

// 1枚の点（列がそろったときの0点は、gridScore が決める）
export function pointsOf(card) {
    const rank = rankOf(card);
    if (rank === 'K') return 0;
    if (rank === 'A') return 1;
    if (rank === '2') return -2;
    if ('TJQ'.includes(rank)) return 10;
    return Number(rank);
}

// 列 c の上下の位置
export const columnOf = (pos) => pos % COLUMNS;
export const partnerOf = (pos) => (pos < COLUMNS ? pos + COLUMNS : pos - COLUMNS);

// 6枚の点。grid：カード（伏せていて分からない札は null）。伏せた札は数えない（見えている点）。
// 同じ列の上下が両方見えていて同じ数字なら、その列は0点
export function gridScore(grid) {
    let total = 0;
    for (let c = 0; c < COLUMNS; c++) {
        const top = grid[c];
        const bottom = grid[c + COLUMNS];
        if (top && bottom && rankOf(top) === rankOf(bottom)) continue;
        if (top) total += pointsOf(top);
        if (bottom) total += pointsOf(bottom);
    }
    return total;
}

// 同じ数字がそろっている列（0〜2）
export function matchedColumns(grid) {
    const list = [];
    for (let c = 0; c < COLUMNS; c++) {
        if (grid[c] && grid[c + COLUMNS] && rankOf(grid[c]) === rankOf(grid[c + COLUMNS])) list.push(c);
    }
    return list;
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, rounds }（rounds：ホールの数）
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, rounds: normalizeRounds(options.rounds) };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.rounds = this.options.rounds;
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, grid: [], up: []
        }));
        this.phase = 'play';          // play：遊んでいる / end：終わり
        this.step = 'setup';          // setup：最初の2枚を表にする / draw：札を手に入れる / place：手に入れた札の置き場所を決める
        this.round = 0;               // 今のホール（0 から）
        this.first = 0;
        this.starter = 0;             // 今のホールで最初に動く席
        this.turn = null;
        this.drawPile = [];
        this.discardPile = [];        // 一番上（最後）が捨て札の一番上
        this.held = null;             // 手に入れて、まだ置いていない札
        this.heldFrom = null;         // 'deck' か 'discard'
        this.ender = null;            // 6枚すべてを表にした席
        this.turnCount = 0;           // 今のホールで終わった手の数
        this.totals = this.players.map(() => 0);
        this.history = [];            // 終わったホール：{ ender, capped, points }
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.first = Math.floor(this.random() * this.players.length);
        this.startRound();
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'play' && this.turn !== null ? [this.turn] : [];
    }

    get top() {
        return this.discardPile.at(-1) ?? null;
    }

    // 山札から引ける（山札があるか、切り直せる札がある）
    drawable() {
        return this.drawPile.length > 0 || this.discardPile.length > 1;
    }

    // seat の席で、まだ伏せている位置
    downPositions(seat) {
        const { up } = this.players[seat];
        return up.map((flag, pos) => (flag ? -1 : pos)).filter(pos => pos >= 0);
    }

    // seat の席の、見えている札（伏せた札は null）
    visibleGrid(seat) {
        const p = this.players[seat];
        return p.grid.map((card, pos) => (p.up[pos] ? card : null));
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        const handler = { reveal: this.reveal, draw: this.draw, take: this.take, swap: this.swap, discard: this.discard }[command.type];
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'reveal', pos }：最初に表にする札を選ぶ
    reveal(seat, { pos }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.step !== 'setup') return this.fail('今はその操作はできません');
        if (!this.isDown(seat, pos)) return this.fail('伏せた札を選んでください');
        const me = this.players[seat];
        me.up[pos] = true;
        this.log(`${me.name}が札を1枚表にした`);
        this.emit({ type: 'reveal', seat, pos, card: me.grid[pos] });
        if (me.up.filter(Boolean).length >= 2) this.nextSetup(seat);
        return true;
    }

    // { type: 'draw' }：山札から1枚引く（引いた札は、本人だけが見る）
    draw(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.step !== 'draw') return this.fail('今はその操作はできません');
        if (!this.drawable()) return this.fail('山札がありません');
        if (this.drawPile.length === 0) this.reshuffle();
        this.held = this.drawPile.pop();
        this.heldFrom = 'deck';
        this.step = 'place';
        this.log(`${this.players[seat].name}が山札から1枚引いた`);
        this.emit({ type: 'draw', seat, card: this.held });
        return true;
    }

    // { type: 'take' }：捨て札の一番上を取る（取ったら、必ず自分の札と入れ替える）
    take(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.step !== 'draw') return this.fail('今はその操作はできません');
        if (this.discardPile.length === 0) return this.fail('捨て札がありません');
        this.held = this.discardPile.pop();
        this.heldFrom = 'discard';
        this.step = 'place';
        this.log(`${this.players[seat].name}が捨て札の${cardText(this.held)}を取った`);
        this.emit({ type: 'take', seat, card: this.held });
        return true;
    }

    // { type: 'swap', pos }：手に入れた札を pos の札と入れ替える（入れ替えた札は表にして捨て札へ）
    swap(seat, { pos }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.step !== 'place') return this.fail('今はその操作はできません');
        if (!this.isPos(pos)) return this.fail('札の位置が正しくありません');
        const me = this.players[seat];
        const card = this.held;
        const out = me.grid[pos];
        const wasUp = me.up[pos];
        me.grid[pos] = card;
        me.up[pos] = true;
        this.discardPile.push(out);
        this.held = null;
        this.log(`${me.name}が${cardText(card)}と、${wasUp ? '' : '伏せていた'}${cardText(out)}を入れ替えた`);
        this.emit({ type: 'swap', seat, pos, card, out, wasUp, from: this.heldFrom });
        this.heldFrom = null;
        this.finishTurn(seat);
        return true;
    }

    // { type: 'discard', pos }：山札から引いた札を捨てて、伏せた札の pos を表にする（伏せた札がないときは pos は null）
    discard(seat, { pos }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.step !== 'place') return this.fail('今はその操作はできません');
        if (this.heldFrom !== 'deck') return this.fail('捨て札から取った札は、捨てられません');
        const me = this.players[seat];
        const hasDown = this.downPositions(seat).length > 0;
        if (hasDown && !this.isDown(seat, pos)) return this.fail('めくる伏せた札を選んでください');
        if (!hasDown && pos !== null && pos !== undefined) return this.fail('めくる札がありません');
        const card = this.held;
        this.discardPile.push(card);
        this.held = null;
        const flipped = hasDown ? me.grid[pos] : null;
        if (hasDown) me.up[pos] = true;
        this.log(hasDown ? `${me.name}が${cardText(card)}を捨てて、伏せていた${cardText(flipped)}をめくった` : `${me.name}が${cardText(card)}を捨てた`);
        this.emit({ type: 'discard', seat, card, pos: hasDown ? pos : null, flipped });
        this.heldFrom = null;
        this.finishTurn(seat);
        return true;
    }

    isPos(pos) {
        return Number.isInteger(pos) && pos >= 0 && pos < GRID_SIZE;
    }

    isDown(seat, pos) {
        return this.isPos(pos) && !this.players[seat].up[pos];
    }

    // ---- 進行 ----

    // ホールを始める：配って、捨て札を1枚めくる。最初の2枚を表にするところから
    startRound() {
        const count = this.players.length;
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => {
            p.grid = deck.splice(0, GRID_SIZE);
            p.up = p.grid.map(() => false);
        });
        this.discardPile = [deck.pop()];
        this.drawPile = deck;
        this.held = null;
        this.heldFrom = null;
        this.ender = null;
        this.turnCount = 0;
        this.starter = (this.first + this.round) % count;
        this.turn = this.starter;
        this.step = 'setup';
        this.log(`第${this.round + 1}ホールを始めます`);
        this.emit({ type: 'deal', round: this.round });
    }

    // 最初の2枚を表にし終えた席の次へ。全員が終わったら、始める人から本番
    nextSetup(seat) {
        const next = (seat + 1) % this.players.length;
        if (next === this.starter) {
            this.step = 'draw';
            this.turn = this.starter;
            this.emit({ type: 'begin' });
            return;
        }
        this.turn = next;
    }

    // 1手が終わったあと：6枚すべて表になった人が出たら印を付ける。次の席へ。印の席に戻ってきたら、ホールを終える
    finishTurn(seat) {
        this.turnCount++;
        const me = this.players[seat];
        if (this.ender === null && me.up.every(Boolean)) {
            this.ender = seat;
            this.log(`${me.name}の6枚がすべて表になった。ほかの人は、最後に1手ずつ打つ`);
            this.emit({ type: 'final', seat });
        }
        const next = (seat + 1) % this.players.length;
        if (this.ender === next) return this.endRound(false);
        if (this.turnCount >= MAX_TURNS * this.players.length) return this.endRound(true);
        this.turn = next;
        this.step = 'draw';
        return undefined;
    }

    // 山札がなくなったとき：捨て札の一番上以外を切り直して山札にする
    reshuffle() {
        const top = this.discardPile.pop();
        this.drawPile = shuffle(this.discardPile, this.random);
        this.discardPile = [top];
        this.log('山札がなくなったので、捨て札を切り直した');
        this.emit({ type: 'reshuffle' });
    }

    // capped：手数の上限で終えた
    endRound(capped) {
        const grids = this.players.map(p => [...p.grid]);
        this.players.forEach(p => { p.up = p.up.map(() => true); });
        const points = this.players.map(p => gridScore(p.grid));
        const best = Math.min(...points);
        const roundWinners = this.players.filter(p => points[p.id] === best).map(p => p.id);
        points.forEach((value, seat) => { this.totals[seat] += value; });
        this.history.push({ ender: this.ender, capped, points });
        const ender = this.ender;
        this.turn = null;
        this.held = null;
        this.heldFrom = null;
        this.log(`第${this.round + 1}ホールが終わり。${roundWinners.map(id => this.players[id].name).join('・')}が最少（${best}点）。${this.players.map(p => `${p.name} ${points[p.id]}点`).join('・')}`);
        this.emit({ type: 'roundEnd', round: this.round, ender, capped, winners: roundWinners, points, grids });
        if (this.round + 1 >= this.rounds) return this.endGame();
        this.round++;
        this.startRound();
        return undefined;
    }

    endGame() {
        this.phase = 'end';
        this.turn = null;
        const best = Math.min(...this.totals);
        this.winners = this.players.filter(p => this.totals[p.id] === best).map(p => p.id);
        this.log(`終わり。${this.winners.map(id => this.players[id].name).join('・')}の勝ち`);
        this.emit({ type: 'end', winners: [...this.winners] });
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    // 山札から引いて手に持っている札は入れない（捨て札から取った札は、全員が知っている）
    publicState() {
        const holding = this.held === null ? null
            : { seat: this.turn, source: this.heldFrom, card: this.heldFrom === 'discard' ? this.held : null };
        return {
            phase: this.phase,
            step: this.step,
            round: this.round,
            rounds: this.rounds,
            turn: this.turn,
            starter: this.starter,
            ender: this.ender,
            holding,
            top: this.top,
            drawCount: this.drawPile.length,
            discardCount: this.discardPile.length,
            totals: [...this.totals],
            history: this.history.map(h => ({ ender: h.ender, capped: h.capped, points: [...h.points] })),
            players: this.players.map(p => {
                const grid = this.visibleGrid(p.id);
                return { id: p.id, name: p.name, isCPU: p.isCPU, grid, score: gridScore(grid), total: this.totals[p.id] };
            })
        };
    }

    // イベントには、引いた札（本人だけに見せる）を付けておき、ビューを作るときに隠す（game-view.js）
    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState() });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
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

export const SUIT_NAMES = { S: 'スペード', H: 'ハート', C: 'クラブ', D: 'ダイヤ' };

// ログに出す札（10 は T と書かない）
export function cardText(card) {
    return `${SUIT_NAMES[suitOf(card)]}の${rankOf(card) === 'T' ? '10' : rankOf(card)}`;
}
