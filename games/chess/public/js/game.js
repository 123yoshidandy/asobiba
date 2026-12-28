/**
 * チェス（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール（FIDE Laws of Chess）
 * - 白（先手）の席は options.whiteSeat（0か1。既定は席0で、記録に入れない）。オンラインの部屋は対局ごとに引き直す。駒落ちのときは席0が白のまま
 *   ゲームの中の席は参加者の順。色の順（0：白）に直すのはビュー（game-view.js）
 * - 指し手は rules.js が作る合法手だけを受け付ける（キャスリング・アンパッサン・昇格を含む）
 * - 昇格は、クイーン・ルーク・ビショップ・ナイトから必ず選ぶ（操作に promo がなければ断る）
 * - 終わり：チェックメイト（勝ち）、ステイルメイト（引き分け）、駒不足（引き分け）、投了、引き分けの合意
 * - 同じ局面の3回目と、50手（両者が50手ずつ、ポーンを動かさず駒も取らない）も引き分けにする
 *
 * ルールにない点・画面の都合で決めた点（README にも書く）
 * - 3回同一局面と 50手は、FIDE では申し立てで引き分けになる。画面では申し立てを待たず、その局面になったら自動で引き分けにする
 * - 引き分けの提案は、自分の番にだけできる（1手につき1回）。相手は受けるか断るかを答え、断られたら提案した人がそのまま指す
 * - 投了は、どちらの席もいつでもできる
 *
 * 遊び方（options.variant。ふつうは記録に入れない）
 * - chess960（チェス960）：1段目の駒の並びを options.startPos（0〜959）で決める（黒は白の鏡写し。ビショップは別の色のマス、キングは2つのルークの間）
 *   キャスリングのあと、キングとルークはふつうのチェスと同じマス（g・f 列か c・d 列）に来る。操作は「キングで自分のルークのマスへ」（to がルークのマス）
 *   キングの行き先が、ほかの手と紛れないときは、行き先のマスでも受ける（記録にはルークのマスで残す）
 *
 * - marseillais（2手指し）：1手番に2回指す。最初の手番（白の1手目）は1回だけ。1回目で王手をかけたら、そこで交代（rules.js の double）
 *   アンパッサンは、相手が直前の手番で2マス進めたポーンを、自分の手番の1回目にだけ取れる。2回目に指せる手がなければ引き分け（ステイルメイト）
 *   ふつうの勝ち方・霧なし・持ち駒なしだけ。履歴の turn は手番の番号（0 が白の最初）
 *
 * - racing（王の競走）：専用の並び（rules.js の RACING_FEN）。王手になる手は指せず、王を先に8段目へ運んだほうが勝ち。ふつうの勝ち方の平手だけ
 * - progressive（プログレッシブ）：手番ごとに指す数が1・2・3…と増える。王手をかけたら、そこで交代（残りの手はなくなる）。王手は1手目で逃れる
 *   アンパッサンは手番の1回目だけ。10手番続けて駒を取らずポーンも動かなければ引き分け（50手・同一局面の決まりの代わり）。ふつうの勝ち方・霧なし・持ち駒なしだけ
 * - horde（ポーンの大軍）：白はキングとポーン32個、黒はふつうの軍（rules.js の HORDE_FEN）。大軍を持つ人は白の席（options.whiteSeat）。ふつうの勝ち方の平手だけ
 *
 * - duck（ダックチェス）：駒を指したら、同じ手番でアヒルを別の空いた升へ動かす（操作の duck。王を取る手では要らない）。アヒルの升には進めず、通り抜けられない（ナイトは飛び越える）
 *   王手はなく王を取ったら勝ち。指せる手が1つもなくなった人は勝ち。キャスリングは攻撃されていてもできる（間にアヒルがあれば不可）。引き分けはキング同士・3回同一局面（アヒルの升も同じもの）・50手・合意
 *   一緒に選べるのは、勝ち方の「ふつう」「王を中央へ」と駒落ち
 *
 * 駒落ち（options.handicap と options.handicapSeat。平手は記録に入れない）
 * - handicapSeat の席（0：白、1：黒）の駒を1つ外して始める（rules.js の handicapFen）。先手は白のまま。チェス960 とも組み合わせられる
 *
 * 勝ち方（options.goal。ふつうは記録に入れない）
 * - threecheck：王手を3回かけたら勝ち。駒不足の引き分けは、キング同士だけ
 * - hill：王が中央の4マス（d4・e4・d5・e5）に着いたら勝ち。駒不足の引き分けはない
 * - atomic（アトミック）：駒を取ると、取った駒・取られた駒と、まわり8マスのポーン以外が消える。相手の王を消せば勝ち（チェックメイトでも勝ち）
 *   自分の王が消える手は指せない。引き分けの駒不足は、キング同士だけ。霧・持ち駒・大軍とは一緒にできない
 * - anti（負けたほうが勝ち）：取れる手があれば必ず取る。駒がなくなるか、指せる手がなくなった人の勝ち。王手・詰み・キャスリングはなく、王にも成れる
 *   引き分けは、同じ局面3回・50手・別の色の升のビショップどうし・合意。霧・持ち駒・駒落ちとは一緒にできない
 *
 * 霧（options.fog: true。ふつうは記録に入れない）
 * - 王手・詰みはなく、王を取ったら勝ち（王を取られる手も指せる）。threecheck とは一緒にできない
 * - 席ごとに「最後に見えた相手の駒」を覚える（memory。CPU が使う。指し手から作るので、保存しない）
 *
 * 取った駒を打てる（options.drops: true。ふつうは記録に入れない）
 * - 取った駒は持ち駒になり、手番に空いたマスへ打てる（操作 { type: 'drop', piece, to }）。ポーンは1段目と8段目に打てない。成った駒は取るとポーンに戻る
 * - 打って王手・詰みにしてよい。駒不足の引き分けはない。霧とは一緒にできない
 *
 * 持ち時間（options.clock。clock.js）
 * - 時計が進むのは、操作を待っている席（引き分けの提案中は答える側）。操作のたびに、その席にかかった時間（ミリ秒）を記録に残す
 *   フィッシャーの加算は指し手だけ（提案・答えには足さない）
 * - 時間切れは記録の { type: 'timeout' }（端末からは送れない）。相手にメイトできる駒がない（キングだけか、キングと小駒1つ）なら引き分け
 * - 時刻は持たない。手番が始まった時刻（turnStartedAt）は、コントローラーとサーバーが外から入れる
 */

import {
    Position, START_FEN, WHITE, chess960Fen, CHESS960_COUNT, findMove, toSan, moveToUci, moveFrom, moveTo, movePromo, moveFlag,
    FLAG_CASTLE, FLAG_EP, HANDICAPS, handicapFen, typeOf, colorOf, onBoard, LETTER, sqName, isSquareName, KNIGHT, BISHOP, KING,
    isDrop, dropType, DROP_TYPES, SMALL_BOARDS, HORDE_FEN, RACING_FEN, sqOf
} from './rules.js';
import { normalizeClock, createClockSides, limitOf, spend } from './clock.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = {
    move: ['from', 'to', 'promo', 'duck'],
    drop: ['piece', 'to'],
    resign: [],
    offerDraw: [],
    acceptDraw: [],
    declineDraw: []
};

export const REASONS = {
    checkmate: 'チェックメイト',
    stalemate: 'ステイルメイト',
    repetition: '同じ局面が3回',
    fifty: '50手ルール',
    material: '駒不足',
    resign: '投了',
    agreement: '合意',
    timeout: '時間切れ',
    timeoutDraw: '時間切れ（相手にメイトできる駒がない）',
    threecheck: '王手3回',
    hill: '王が中央に到着',
    kingCapture: '王を取った',
    fowled: '指せる手がなくなった',
    atomic: '王を爆発させた',
    antiNone: '駒がすべてなくなった',
    antiStuck: '動けなくなった',
    racing: '王が8段目に到着',
    racingDraw: '両方の王が8段目に到着',
    quietSeries: '10手番、駒を取らずポーンも動かなかった'
};

// 勝ち方（タイトル画面とロビー）
export const GOALS = {
    standard: { label: 'ふつう', name: 'ふつう', desc: '' },
    threecheck: { label: '王手3回', name: '王手3回', desc: '王手を3回かけても勝ち' },
    hill: { label: '王を中央へ', name: '王を中央へ', desc: '王が中央の4マスに着いても勝ち' },
    anti: { label: '負けが勝ち', name: '負けたほうが勝ち', desc: '取れる手は必ず取る。駒がなくなるか、動けなくなったら勝ち' },
    atomic: { label: '爆発', name: 'アトミック', desc: '駒を取ると、まわり8升のポーン以外も吹き飛ぶ。相手の王を爆発させても勝ち' }
};
export const CHECKS_TO_WIN = 3;

// 対局中の棋譜の行に出す決まりの名前。盤を見れば分かる遊び方（小さい盤・チェス960・ダック）と、ふつうは ''
export function ruleTag({ goal = 'standard', variant = 'standard' } = {}) {
    if (goal !== 'standard') return GOALS[goal].label;
    return ['horde', 'marseillais', 'racing', 'progressive'].includes(variant) ? VARIANTS[variant].label : '';
}

// 一緒に選べない組み合わせなら、その理由（選べるなら ''）
export function ruleConflict({ goal = 'standard', fog = false, drops = false, handicap = null, variant = 'standard' } = {}) {
    if (variant === 'horde' && (goal !== 'standard' || fog || drops || (handicap && handicap !== 'none'))) {
        return 'ポーンの大軍は、数の釣り合いを決めた「ふつうの勝ち方・霧なし・持ち駒なし・平手」だけで遊べます';
    }
    if (variant === 'racing' && (goal !== 'standard' || fog || drops || (handicap && handicap !== 'none'))) {
        return '王の競走は王手も詰みもない専用の決まりなので、「ふつうの勝ち方・霧なし・持ち駒なし・平手」だけで遊べます';
    }
    if (variant === 'marseillais' && (goal !== 'standard' || fog || drops)) return '2手指しは、「ふつうの勝ち方・霧なし・持ち駒なし」だけで遊べます';
    if (variant === 'progressive' && (goal !== 'standard' || fog || drops)) return 'プログレッシブは、「ふつうの勝ち方・霧なし・持ち駒なし」だけで遊べます';
    if (variant === 'duck' && ((goal !== 'standard' && goal !== 'hill') || fog || drops)) return 'ダックチェスは王手がなく王を取って勝つので、勝ち方は「ふつう」か「王を中央へ」で、霧・持ち駒なしだけです';
    if (goal === 'hill' && Object.hasOwn(SMALL_BOARDS, variant)) return '小さい盤には中央の4マスがないので、「王を中央へ」は一緒に選べません';
    if (goal === 'anti') {
        if (fog) return '王を取る霧と、王がふつうの駒になる「負けが勝ち」は一緒に選べません';
        if (drops) return '駒を減らす「負けが勝ち」と、持ち駒は一緒に選べません';
        if (handicap && handicap !== 'none') return '「負けが勝ち」では駒が少ないほど有利になるので、駒落ちは選べません';
    }
    if (goal === 'atomic') {
        if (fog) return '見えない升も吹き飛ぶと隠した駒が分かるので、霧と「爆発」は一緒に選べません';
        if (drops) return '爆発で消える駒の行き先を決められないので、持ち駒と「爆発」は一緒に選べません';
    }
    if (fog && goal === 'threecheck') return '霧では王手が分からないので、王手3回は選べません';
    if (fog && drops) return '打てる升から隠れた駒が分かるので、霧と持ち駒は一緒に選べません';
    return '';
}

// 持ち時間の選び方（タイトル画面とロビー。この順に並べる）。切れ負けと、フィッシャー（1手ごとに加算）
// 名前は数字だけにしない（数字だけの名前は、オブジェクトの中で先に並んでしまう）
export const CLOCK_PRESETS = {
    none: { label: 'なし', clock: null },
    '3m': { label: '3分', clock: { main: 180000 } },
    '5m': { label: '5分', clock: { main: 300000 } },
    '10m': { label: '10分', clock: { main: 600000 } },
    '3m+2s': { label: '3分+2秒', clock: { main: 180000, increment: 2000 } },
    '5m+5s': { label: '5分+5秒', clock: { main: 300000, increment: 5000 } }
};
// 遊び方（タイトル画面とロビー）。name は結果などに出す名前、desc はタイトルの1行の説明
export const VARIANTS = {
    standard: { label: 'ふつう', name: 'ふつう', desc: 'ふつうのチェス' },
    chess960: { label: 'チェス960', name: 'チェス960', desc: '1段目の駒の並びが、960通りからくじで決まる' },
    gardner: { label: '5×5', name: '5×5', desc: '5×5の小さい盤。ポーンの2マス進みとキャスリングはない' },
    losalamos: { label: '6×6', name: '6×6', desc: '6×6の小さい盤。ビショップがなく、ポーンの2マス進みとキャスリングもない' },
    horde: { label: '大軍', name: 'ポーンの大軍', desc: '白はキングとポーン32個の大軍、黒はふつうの軍。持つ側は「手番」で選ぶ' },
    marseillais: { label: '2手指し', name: '2手指し', desc: '1手番に2回指す。白の最初は1回だけで、1回目で王手をかけたら交代' },
    duck: { label: 'ダック', name: 'ダックチェス', desc: '指すたびにアヒルを空いた升へ動かして塞ぐ。王手はなく、王を取ったら勝ち' },
    racing: { label: '王の競走', name: '王の競走', desc: '王を先に8段目へ運んだら勝ち。王手になる手は指せない。ポーンはない' },
    progressive: { label: 'プログレッシブ', name: 'プログレッシブ', desc: '指す数が1手・2手・3手…と手番ごとに増える。王手をかけたら、そこで交代' }
};

// 遊び方を確かめてそろえる（ふつうは何も入れない）。チェス960 は並びの番号 startPos が要る
export function normalizeVariant(options = {}) {
    const variant = options.variant ?? 'standard';
    if (!Object.hasOwn(VARIANTS, variant)) throw new Error('遊び方が正しくありません');
    if (variant === 'standard') return {};
    if (variant !== 'chess960') return { variant };
    const startPos = options.startPos;
    if (!Number.isInteger(startPos) || startPos < 0 || startPos >= CHESS960_COUNT) throw new Error('チェス960の並びが正しくありません');
    return { variant, startPos };
}

export const clockOption = (key) => (Object.hasOwn(CLOCK_PRESETS, key) ? CLOCK_PRESETS[key].clock : null);

// 色 color の駒だけでメイトできるか（キングだけか、キングと小駒1つならできない）
function canMate(pos, color) {
    let minors = 0;
    for (let sq = 0; sq < 128; sq++) {
        if (!onBoard(sq)) {
            sq += 7;
            continue;
        }
        const p = pos.board[sq];
        if (!p || colorOf(p) !== color) continue;
        const type = typeOf(p);
        if (type === KING) continue;
        if (type === KNIGHT || type === BISHOP) minors++;
        else return true;
        if (minors > 1) return true;
    }
    return false;
}

export default class Game {
    // players: [{ name, isCPU, cpuLevel }]（席0：白、席1：黒）。options.fen で途中の局面から始められる（テスト用）
    // options.clock：持ち時間の設定（clock.js。なければ時計なし）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        const { clock, variant, startPos, handicap, handicapSeat, whiteSeat, goal, fog, drops, ...rest } = options;
        if (goal !== undefined && !Object.hasOwn(GOALS, goal)) throw new Error('勝ち方が正しくありません');
        this.goal = goal ?? 'standard';
        this.fog = fog === true;
        this.drops = drops === true;
        if (this.goal !== 'standard') rest.goal = this.goal;
        if (this.fog) rest.fog = true;
        if (this.drops) rest.drops = true;
        const play = normalizeVariant({ variant, startPos });
        // 駒落ち（なければ平手。古い保存にはこの項目がない）
        this.handicap = handicap && handicap !== 'none' ? handicap : null;
        if (this.handicap && (!Object.hasOwn(HANDICAPS, this.handicap) || (handicapSeat !== 0 && handicapSeat !== 1))) throw new Error('駒落ちの指定が正しくありません');
        this.handicapSeat = this.handicap ? handicapSeat : null;
        const conflict = ruleConflict({ goal: this.goal, fog: this.fog, drops: this.drops, handicap: this.handicap, variant: play.variant });
        if (conflict) throw new Error(conflict);
        if (this.handicap) Object.assign(rest, { handicap: this.handicap, handicapSeat });
        this.whiteSeat = !this.handicap && whiteSeat === 1 ? 1 : 0;
        if (this.whiteSeat) rest.whiteSeat = 1;
        this.clockConfig = normalizeClock(clock);
        this.options = { ...rest, ...play, ...(this.clockConfig ? { clock: { ...this.clockConfig } } : {}) };
        this.variant = play.variant ?? 'standard';
        this.clock = this.clockConfig ? createClockSides(this.clockConfig) : null;
        this.turnStartedAt = null;  // 手番が始まった時刻（コントローラーとサーバーが入れる。記録には入れない）
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        const initial = this.variant === 'chess960' ? chess960Fen(play.startPos) : SMALL_BOARDS[this.variant]?.fen ?? (this.variant === 'horde' ? HORDE_FEN : this.variant === 'racing' ? RACING_FEN : START_FEN);
        this.startFen = options.fen ?? (this.handicap ? handicapFen(initial, this.handicap, this.handicapSeat) : initial);
        this.progressive = this.variant === 'progressive';
        this.double = this.variant === 'marseillais' || this.progressive;
        this.quietTurns = 0;     // プログレッシブ：駒を取らずポーンも動かない手番が続いた数
        this.turnQuiet = true;
        this.ducks = this.variant === 'duck';
        this.racing = this.variant === 'racing';
        this.pos = new Position(this.startFen, { goal: this.goal === 'standard' ? null : this.goal, fog: this.fog, drops: this.drops, double: this.double, ducks: this.ducks, racing: this.racing, progressive: this.progressive });
        this.turnCount = 0;      // 終わった手番の数
        this.legal = this.pos.legalMoves();
        this.history = [];        // 指した手 { seat, san, uci, from, to, captured, promo }
        this.repetitions = new Map();
        this.countPosition();
        this.phase = 'play';
        this.result = null;       // { winner（引き分けは null）, reason }
        this.drawOffer = null;    // 引き分けを提案している席
        this.drawOfferPly = [-1, -1];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        // 霧：色ごとの、相手の駒を最後に見たマス（始めの並びは、どちらも知っている）
        this.memory = this.fog ? [0, 1].map(color => this.pos.toArray().map(code => (code && (code === code.toUpperCase() ? 0 : 1) !== color ? { code, ply: 0 } : null))) : null;
        this.updateMemory();
        // 途中の局面から始めて、もう終わっている場合
        this.checkEnd();
    }

    // 席の色（0：白）と、色の席。入れ替えは2通りなので、同じ式になる
    colorOfSeat(seat) {
        return seat ^ this.whiteSeat;
    }

    seatOfColor(color) {
        return color ^ this.whiteSeat;
    }

    // 手番の席
    get current() {
        return this.seatOfColor(this.pos.turn);
    }

    get ply() {
        return this.history.length;
    }

    isOver() {
        return this.phase === 'end';
    }

    get winner() {
        return this.result?.winner ?? null;
    }

    // 今、操作を待っている席（引き分けの提案中は、答える側）
    actors() {
        if (this.isOver()) return [];
        return [this.drawOffer === null ? this.current : 1 - this.drawOffer];
    }

    inCheck() {
        return !this.fog && !this.ducks && this.pos.inCheck();
    }

    // 霧：今見えているマスの分だけ、覚えている相手の駒を直す
    updateMemory() {
        if (!this.fog) return;
        const board = this.pos.toArray();
        const start = new Position(this.startFen).toArray();
        for (const color of [0, 1]) {
            const memory = this.memory[color];
            const enemy = (code) => !!code && (code === code.toUpperCase() ? 0 : 1) !== color;
            const visible = this.pos.visibleSquares(color);
            visible.forEach(i => { memory[i] = enemy(board[i]) ? { code: board[i], ply: this.ply } : null; });
            // 同じ駒を2か所に覚えないように、取っていない数を超えた分は、古いものから忘れる
            const taken = this.history.filter(h => this.colorOfSeat(h.seat) === color && h.captured).map(h => h.captured);
            const left = {};
            start.forEach(code => { if (enemy(code)) left[code] = (left[code] ?? 0) + 1; });
            taken.forEach(letter => {
                const code = color === WHITE ? letter : letter.toUpperCase();
                left[code] = (left[code] ?? 0) - 1;
            });
            const remembered = memory.map((m, i) => ({ m, i })).filter(x => x.m).sort((a, b) => (visible.has(b.i) - visible.has(a.i)) || (b.m.ply - a.m.ply));
            for (const { m, i } of remembered) {
                left[m.code] = (left[m.code] ?? 0) - 1;
                if (left[m.code] < 0 && !visible.has(i)) memory[i] = null;
            }
        }
    }

    // 手番の人の合法手（UCI の形 { from, to, promo }）
    // チェス960 のキャスリングは、ルークのマスと、紛れなければキングの行き先のマスの両方を入れる（castle: true）
    moves() {
        const chess960 = this.pos.chess960;
        // 打つ手は、from を 'n@' のような駒の印にする（drop は駒の文字）
        const list = this.legal.map(m => (isDrop(m)
            ? { from: `${LETTER[dropType(m)]}@`, to: sqName(moveTo(m)), promo: null, drop: LETTER[dropType(m)] }
            : {
                from: sqName(moveFrom(m)), to: sqName(moveTo(m)), promo: movePromo(m) ? LETTER[movePromo(m)] : null,
                ...(chess960 && moveFlag(m) === FLAG_CASTLE ? { castle: true } : {})
            }));
        this.castleAliases().forEach(({ m, kingTo }) => list.push({ from: sqName(moveFrom(m)), to: sqName(kingTo), promo: null, castle: true }));
        return list;
    }

    // チェス960 のキャスリングで、キングの行き先のマスでも受けられるもの（キングが動き、同じマスへのほかの手がない）
    castleAliases() {
        if (!this.pos.chess960) return [];
        const out = [];
        for (const m of this.legal) {
            if (moveFlag(m) !== FLAG_CASTLE) continue;
            const { kingFrom, kingTo } = this.pos.castleSquares(m);
            if (kingTo === kingFrom || this.legal.some(o => o !== m && moveFrom(o) === kingFrom && moveTo(o) === kingTo)) continue;
            out.push({ m, kingTo });
        }
        return out;
    }

    // 負けたほうが勝ち：取る手があるので、ほかの手は指せない
    mustCapture() {
        return this.goal === 'anti' && this.legal.length > 0 && this.pos.isCapture(this.legal[0]);
    }

    canOfferDraw(seat) {
        return !this.isOver() && this.drawOffer === null && seat === this.current && this.drawOfferPly[seat] !== this.ply;
    }

    // ---- 持ち時間 ----

    // 時計が進んでいる席（時計なし・終わったあとは null）
    clockSeat() {
        if (!this.clock || this.isOver()) return null;
        return this.actors()[0] ?? null;
    }

    // 手番を始めてから、時間切れになるまでの時間（時計が進んでいなければ null）
    clockLimit() {
        const seat = this.clockSeat();
        return seat === null ? null : limitOf(this.clockConfig, this.clock[seat]);
    }

    // 手番を始めて elapsed ミリ秒たったら、時間切れか
    isFlagged(elapsed) {
        const limit = this.clockLimit();
        return limit !== null && elapsed >= limit;
    }

    // 時間切れで終える。seat は時計が進んでいる席
    timeout(seat, elapsed) {
        this.lastError = null;
        if (seat !== this.clockSeat()) return this.fail('時間切れにできません');
        const ms = Math.max(0, Math.round(elapsed) || 0);
        if (ms < this.clockLimit()) return this.fail('まだ時間があります');
        this.clock[seat] = { main: 0, periods: 0 };
        this.drawOffer = null;
        this.commands.push({ playerId: seat, command: { type: 'timeout' }, ms });
        this.log(`${this.players[seat].name}の時間切れ`);
        if (this.canWin(this.colorOfSeat(1 - seat))) this.finish(1 - seat, 'timeout');
        else this.finish(null, 'timeoutDraw');
        return true;
    }

    // 時間切れのとき、相手（color）に勝つ手段が残っているか
    canWin(color) {
        if (this.goal === 'hill' || this.goal === 'anti' || this.drops || this.racing) return true;
        if (this.fog || this.ducks || this.goal === 'threecheck' || this.goal === 'atomic') return !this.pos.bareKing(color);
        return canMate(this.pos, color);
    }

    // 駒が足りず、どちらも勝てないか
    deadMaterial() {
        if (this.goal === 'hill' || this.drops || this.racing) return false;
        if (this.goal === 'anti') return this.pos.deadBishops();
        if (this.fog || this.ducks || this.goal === 'threecheck' || this.goal === 'atomic') return this.pos.bareKing();
        return this.pos.insufficientMaterial();
    }

    // 操作を受け付ける。elapsed：時計が進んでいる席が、この手番にかけた時間（ミリ秒。時計なしなら見ない）
    // 時間を使い切っていたら断る（呼ぶ側が先に timeout で終える）
    applyCommand(playerId, command, elapsed = 0) {
        const seat = this.clockSeat();
        const ms = Math.max(0, Math.round(elapsed) || 0);
        if (seat !== null && ms >= this.clockLimit()) return this.fail('時間切れです');
        const count = this.commands.length;
        const ok = this.applyAction(playerId, command);
        if (ok && this.clock && this.commands.length > count) {
            this.commands.at(-1).ms = ms;
            if (seat !== null) this.clock[seat] = spend(this.clockConfig, this.clock[seat], ms, { increment: command.type === 'move' || command.type === 'drop' }).side;
        }
        return ok;
    }

    applyAction(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (playerId !== 0 && playerId !== 1) return this.fail('席が正しくありません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        switch (command.type) {
            case 'resign':
                this.finish(1 - playerId, 'resign');
                this.record(playerId, { type: 'resign' });
                return true;
            case 'offerDraw':
                if (!this.canOfferDraw(playerId)) return this.fail('今は引き分けを提案できません');
                this.drawOffer = playerId;
                this.drawOfferPly[playerId] = this.ply;
                this.log(`${this.players[playerId].name}が引き分けを提案`);
                this.pushEvent({ type: 'drawOffer', seat: playerId });
                this.record(playerId, { type: 'offerDraw' });
                return true;
            case 'acceptDraw':
            case 'declineDraw': {
                if (this.drawOffer === null || playerId !== 1 - this.drawOffer) return this.fail('答える提案がありません');
                const by = this.drawOffer;
                this.drawOffer = null;
                if (command.type === 'acceptDraw') {
                    this.finish(null, 'agreement');
                } else {
                    this.log(`${this.players[playerId].name}は引き分けを断った`);
                    this.pushEvent({ type: 'drawDeclined', seat: playerId, by });
                }
                this.record(playerId, { type: command.type });
                return true;
            }
            case 'drop':
                return this.applyDrop(playerId, command);
            default:
                return this.applyMove(playerId, command);
        }
    }

    applyDrop(seat, { piece, to }) {
        if (this.drawOffer !== null) return this.fail('引き分けの提案への答えを待っています');
        if (seat !== this.current) return this.fail('今はあなたの番ではありません');
        if (!DROP_TYPES.some(type => LETTER[type] === piece) || !isSquareName(to)) return this.fail('打つ駒かマスが正しくありません');
        const m = findMove(this.legal, `${piece}@`, to);
        if (m === null) return this.fail('そこへは打てません');
        this.play(seat, m);
        this.record(seat, { type: 'drop', piece, to });
        return true;
    }

    applyMove(seat, command) {
        if (this.drawOffer !== null) return this.fail('引き分けの提案への答えを待っています');
        if (seat !== this.current) return this.fail('今はあなたの番ではありません');
        const { from, to } = command;
        const promo = command.promo ?? '';
        if (!isSquareName(from) || !isSquareName(to)) return this.fail('マスが正しくありません');
        if (promo !== '' && !['q', 'r', 'b', 'n', 'k'].includes(promo)) return this.fail('成る駒が正しくありません');
        let m = findMove(this.legal, from, to, promo);
        let recorded = { from, to };
        if (m === null && !promo) {
            const alias = this.castleAliases().find(a => sqName(moveFrom(a.m)) === from && sqName(a.kingTo) === to);
            if (alias) {
                m = alias.m;
                recorded = { from, to: sqName(moveTo(m)) };
            }
        }
        if (m === null) {
            if (!promo && findMove(this.legal, from, to, 'q') !== null) return this.fail('成る駒を選んでください');
            return this.fail('そこへは動かせません');
        }
        // ダックチェス：王を取る手でなければ、指したあとの空いた升（今と違う升）へアヒルを置く
        let duck = null;
        if (this.ducks && !this.capturesKing(m)) {
            duck = command.duck;
            if (!isSquareName(duck)) return this.fail('アヒルを置く升を選んでください');
            if (!this.canPlaceDuck(m, sqOf(duck))) return this.fail('そこにアヒルは置けません');
        }
        this.play(seat, m, duck);
        const extra = duck ? { duck } : {};
        this.record(seat, promo ? { type: 'move', from, to, promo, ...extra } : { type: 'move', ...recorded, ...extra });
        return true;
    }

    capturesKing(m) {
        return moveFlag(m) !== FLAG_CASTLE && typeOf(this.pos.board[moveTo(m)]) === KING;
    }

    canPlaceDuck(m, sq) {
        const pos = this.pos;
        pos.makeUnchecked(m);
        const ok = !!pos.inside[sq] && !pos.board[sq] && sq !== pos.duck;
        pos.unmake();
        return ok;
    }

    play(seat, m, duck = null) {
        const pos = this.pos;
        const san = toSan(pos, m, this.legal) + (duck ? `@${duck}` : '');
        const white = this.colorOfSeat(seat) === WHITE;
        if (isDrop(m)) {
            const entry = { seat, san, uci: moveToUci(m), from: null, to: sqName(moveTo(m)), piece: LETTER[dropType(m)], captured: null, capturedAt: null, promo: null, drop: true };
            pos.makeUnchecked(m);
            return this.afterMove(entry, white);
        }
        const from = moveFrom(m);
        const to = moveTo(m);
        const flag = moveFlag(m);
        const capSq = flag === FLAG_EP ? to + (white ? -16 : 16) : to;
        const capturedPiece = flag === FLAG_CASTLE ? 0 : pos.board[capSq];
        const castle = flag === FLAG_CASTLE ? pos.castleSquares(m) : null;
        const captured = capturedPiece ? LETTER[typeOf(capturedPiece)] : null;
        const moved = LETTER[typeOf(pos.board[from])];
        pos.makeUnchecked(m);
        if (duck) pos.duck = sqOf(duck);
        // 爆発で消えた駒（取られた駒も含む）
        const exploded = pos.atomic && captured
            ? [{ at: sqName(capSq), piece: captured, color: colorOf(capturedPiece) },
                ...pos.lastBlast().map(gone => ({ at: sqName(gone.sq), piece: LETTER[gone.type], color: gone.color }))]
            : null;
        const entry = {
            ...(exploded ? { exploded } : {}),
            ...(duck ? { duck } : {}),
            seat, san, uci: moveToUci(m) + (duck ? `@${duck}` : ''), from: sqName(from), to: sqName(castle ? castle.kingTo : to), piece: moved,
            captured, capturedAt: captured ? sqName(capSq) : null,
            promo: movePromo(m) ? LETTER[movePromo(m)] : null
        };
        if (castle) {
            entry.rookFrom = sqName(castle.rookFrom);
            entry.rookTo = sqName(castle.rookTo);
        }
        this.afterMove(entry, white);
    }

    afterMove(entry, white) {
        if (this.double) {
            entry.turn = this.turnCount;
            if (entry.captured || entry.piece === 'p') this.turnQuiet = false;
            if (this.pos.turn !== (white ? WHITE : 1 - WHITE)) {
                this.turnCount++;
                this.quietTurns = this.turnQuiet ? this.quietTurns + 1 : 0;
                this.turnQuiet = true;
            }
        }
        this.pos.sp = 0;     // 指した手は戻さないので、戻すための記録をためない
        this.legal = this.pos.legalMoves();
        this.history.push(entry);
        this.countPosition();
        this.updateMemory();
        const number = this.double ? Math.floor(entry.turn / 2) + 1 : Math.ceil(this.history.length / 2);
        this.log(`${number}.${white ? '' : '..'} ${entry.san}`);
        this.pushEvent({ type: 'move', ...entry, check: this.inCheck() });
        this.checkEnd();
    }

    countPosition() {
        const key = this.pos.repetitionKey(this.legal);
        this.repetitions.set(key, (this.repetitions.get(key) ?? 0) + 1);
        return this.repetitions.get(key);
    }

    // チェックメイトとステイルメイトを先に見る（50手目や3回目の局面でも、メイトならメイトが優先）
    checkEnd() {
        const pos = this.pos;
        const last = this.history.at(-1);
        if ((this.fog || this.ducks) && last?.captured === 'k') return this.finish(last.seat, 'kingCapture');
        if (this.racing) {
            const race = pos.raceResult();
            if (race === 'draw') return this.finish(null, 'racingDraw');
            if (race !== null) return this.finish(this.seatOfColor(race), 'racing');
        }
        const goal = pos.goalWinner();
        if (goal !== null) return this.finish(this.seatOfColor(goal), this.goal);
        if (!this.legal.length) {
            // ダックチェスは、指せる手がなくなった人の勝ち
            if (this.ducks) return this.finish(this.seatOfColor(pos.turn), 'fowled');
            if (this.goal === 'anti') return this.finish(this.seatOfColor(pos.turn), pos.hasPieces(pos.turn) ? 'antiStuck' : 'antiNone');
            if (this.inCheck()) this.finish(this.seatOfColor(1 - pos.turn), 'checkmate');
            else this.finish(null, 'stalemate');
            return;
        }
        if (this.deadMaterial()) return this.finish(null, 'material');
        if (this.progressive) {
            if (this.quietTurns >= 10) this.finish(null, 'quietSeries');
            return;
        }
        if (pos.halfmove >= 100) return this.finish(null, 'fifty');
        const key = pos.repetitionKey(this.legal);
        if ((this.repetitions.get(key) ?? 0) >= 3) this.finish(null, 'repetition');
    }

    finish(winner, reason) {
        this.phase = 'end';
        this.drawOffer = null;
        this.result = { winner, reason };
        const text = winner === null ? '引き分け' : `${this.players[winner].name}の勝ち`;
        this.log(`終わり：${REASONS[reason]}。${text}`);
        this.pushEvent({ type: 'end', winner, reason });
    }

    // 盤の上にある駒から、取られた駒を数える（昇格した駒は、ポーンが取られたのではなく盤に残る）
    capturedPieces() {
        const lists = [[], []]; // 席ごとに、その席が取った駒
        this.history.forEach(h => {
            // 爆発では自分の駒も消える。消えた駒は、相手の側の取った駒に数える
            if (h.exploded) h.exploded.forEach(gone => lists[this.seatOfColor(gone.color ^ 1)].push(gone.piece));
            else if (h.captured) lists[h.seat].push(h.captured);
        });
        return lists;
    }

    kingSquareInCheck() {
        if (!this.inCheck()) return null;
        return sqName(this.pos.kings[this.pos.turn]);
    }

    // ---- 記録 ----

    record(playerId, command) {
        this.commands.push({ playerId, command });
    }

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

    // 記録から再現する。ms（かかった時間）のない古い記録は 0 として読む
    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command, ms = 0 }, index) => {
            const ok = command?.type === 'timeout' ? game.timeout(playerId, ms) : game.applyCommand(playerId, command, ms);
            if (!ok) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
        });
        return game;
    }
}

export { WHITE };
