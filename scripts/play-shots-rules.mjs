// 対局の途中と終局の画面を撮る（scripts/play-shots.mjs）の、ブラウザを使わない部分。テストは scripts/play-shots.test.mjs

export { startNote } from './layout-check-rules.mjs';
import { seatOf, FIXED_SEAT } from './end-check-rules.mjs';
import { createGame, advanceTo } from '../games/loop-land/public/js/game.js';
import { builtinTactic } from '../games/third-force/public/js/cpu-tactics.js';

export const RATIOS = [0.5, 0.9];
// --scenes で選ぶ場面。play は、指定がないときと同じ、途中と終局の画面
export const SCENES = ['title', 'help', 'lobby', 'first', 'screens', 'play', 'reveal', 'lose'];

// reveal：一時的に出る演出の要素（既定は #reveal。違うゲームは REVEAL_SELECTORS に書く）と、撮る種類
export const REVEAL_SELECTOR = '#reveal';
export const REVEAL_SELECTORS = {};
export const REVEAL_KINDS = { own: '自分の札', 'foe:event': '相手のイベント', 'foe:skill': '相手のスキル' };
// 続きから打つ CPU の強さ。保存を作るときの強さ（やさしい）のままだと、相手がイベントやスキルをほとんど使わない
export const REVEAL_LEVEL = 'strong';

const revealType = (classes) => ['event', 'skill'].find((name) => classes.split(/\s+/).includes(name));

// 数えるための名前（own・foe:event・foe:skill・foe:ほか）
export const revealLabel = ({ classes = '', text = '' }) => (text.startsWith('あなた') ? 'own' : `foe:${revealType(classes) ?? 'ほか'}`);

// 撮れなかったときの備考：打った手の数、見えた演出の回数、終わった理由
export function revealSummary({ moves, seen, reason }) {
    const counts = Object.entries(seen).map(([name, n]) => `${name} ${n}回`).join('、') || 'なし';
    return `打った手 ${moves}、見えた演出：${counts}、終わった理由：${reason}`;
}

// 出た演出（{ classes: 中の最初の要素の class, text: 中の文 }）の種類。撮らない種類と、撮り終えた種類は null
export function revealKind({ classes = '', text = '' }, taken = []) {
    const type = revealType(classes);
    const kind = text.startsWith('あなた') ? 'own' : type ? `foe:${type}` : null;
    return kind && !taken.includes(kind) ? kind : null;
}

const SIZE_RANGE = { width: [200, 2000], height: [300, 2000] };

// --size の値（「390x844」を空白かカンマ区切り）
export function parseSizes(value) {
    const sizes = new Map();
    for (const word of value.split(/[\s,]+/).filter(Boolean)) {
        const found = /^(\d{1,4})x(\d{1,4})$/.exec(word);
        const [width, height] = found ? [Number(found[1]), Number(found[2])] : [];
        const inside = (n, [low, high]) => n >= low && n <= high;
        if (!found || !inside(width, SIZE_RANGE.width) || !inside(height, SIZE_RANGE.height)) {
            throw new Error(`画面の大きさは 390x844 の形で、幅 ${SIZE_RANGE.width.join('〜')}・高さ ${SIZE_RANGE.height.join('〜')} です: ${word}`);
        }
        sizes.set(`${width}x${height}`, { width, height });
    }
    return [...sizes.values()];
}

// バボカの、決まった場面で止まる対局（席0が人）。[自分のデッキ, 相手のデッキ, seed, 操作の列]。操作は [席, 種類, …中身]
// seed と操作の記録から毎回同じ局面になる。ルールを変えて再現できなくなったら、作り直す（テストで分かる）
const VOBACA_FIELDS = {'mulligan': ['cards'], 'mode': ['mode'], 'enter': ['cards'], 'skill': ['use', 'card'], 'event': ['card'], 'choose': ['pick'], 'next': []};
// 青葉城西の単品14種を2枚ずつと、絵のある札を混ぜた自作デッキ（40枚）
const VOBACA_BOOSTER_DECK = {
    name: '単品入り',
    cards: Object.fromEntries([
        ...['01-034', '01-036', '01-037', '01-038', '01-039', '01-042', '02-058', '03-006', '03-008', '03-058', '03-059', '01-086', '01-087', '01-088'].map(no => [`HV-P${no}`, 2]),
        ...['001', '002', '003'].map(no => [`HV-D04-${no}`, 4])
    ])
};
const VOBACA_SAVES = {
    recall: ['inarizaki', 'seijoh', 1077, [[1,'mulligan',[38]], [0,'mulligan',[]], [1,'enter',[40]], [0,'enter',[34]], [0,'enter',[28]], [0,'event',36], [0,'enter',[32]], [1,'mode','block'], [1,'enter',[42,46,37]], [0,'enter',[30]], [0,'enter',[26]], [0,'enter',[30]], [1,'mode','receive'], [1,'enter',[44]], [1,'enter',[45]], [1,'enter',[43]], [0,'mode','receive'], [0,'enter',[32]], [0,'enter',[24]], [0,'skill',true,null]]],
    option: ['inarizaki', 'seijoh', 8, [[0,'mulligan',[36]], [1,'mulligan',[]], [0,'enter',[26]], [0,'skill',true,35]]],
    pay: ['inarizaki', 'seijoh', 248, [[1,'mulligan',[]], [0,'mulligan',[36]], [1,'enter',[39]], [1,'event',48], [0,'enter',[24]], [1,'enter',[39]], [0,'enter',[34]], [0,'enter',[28]], [0,'event',36], [0,'enter',[30]], [1,'mode','block'], [1,'enter',[37,46,38]], [0,'enter',[29]], [0,'event',35], [0,'enter',[27]], [0,'enter',[32]], [1,'mode','receive'], [1,'enter',[44]], [1,'enter',[37]], [1,'enter',[42]], [0,'mode','receive'], [0,'enter',[26]], [1,'enter',[40]], [1,'event',48], [0,'enter',[26]], [0,'event',35]]],
    reveal: ['seijoh', 'inarizaki', 4, [[1,'mulligan',[]], [0,'mulligan',[49,49,48]], [1,'enter',[33]], [0,'enter',[44]], [0,'event',49]]],
    cost: ['inarizaki', 'seijoh', 77, [[0,'mulligan',[36]], [1,'mulligan',[49]], [0,'enter',[26]]]],
    board: ['inarizaki', 'seijoh', 1228, [[1,'mulligan',[38]], [0,'mulligan',[]], [1,'enter',[40]], [0,'enter',[29]], [0,'enter',[27]], [0,'enter',[25]], [0,'skill',true,24], [1,'mode','receive'], [1,'enter',[37]], [0,'enter',[31]], [1,'enter',[40]], [1,'enter',[45]], [1,'enter',[40]], [0,'mode','receive']]],
    boardRev: ['seijoh', 'inarizaki', 111, [[1,'mulligan',[35,36]], [0,'mulligan',[38]], [1,'enter',[31]], [0,'enter',[40]], [0,'enter',[39]], [0,'enter',[40]], [0,'event',48], [1,'mode','receive'], [1,'enter',[26]], [0,'enter',[39]], [1,'enter',[34]], [1,'enter',[29]], [1,'enter',[32]], [0,'mode','receive']]],
    bottom: ['inarizaki', 'seijoh', 1077, [[1,'mulligan',[38]], [0,'mulligan',[]], [1,'enter',[40]], [0,'enter',[34]], [0,'enter',[28]], [0,'event',36], [0,'enter',[32]], [1,'mode','block'], [1,'enter',[42,46,37]], [0,'enter',[30]], [0,'enter',[26]], [0,'enter',[30]], [1,'mode','receive'], [1,'enter',[44]], [1,'enter',[45]], [1,'enter',[43]], [0,'mode','receive'], [0,'enter',[32]], [0,'enter',[24]], [0,'skill',true,null], [0,'choose',36]]],
    recover: ['custom', 'custom', 1187, [[0,'mulligan',[]], [1,'mulligan',[]], [0,'enter',[58]], [1,'enter',[38]], [1,'enter',[53]], [1,'enter',[58]], [0,'mode','block'], [0,'enter',[52,39,58]], [1,'enter',[55]], [1,'enter',[50]], [1,'next'], [1,'enter',[53]], [0,'mode','receive'], [0,'event',61]]],
    draw: ['custom', 'custom', 30, [[1,'mulligan',[]], [0,'mulligan',[]], [1,'enter',[55]], [0,'enter',[55]], [0,'event',63]]],
    drop: ['custom', 'custom', 1214, [[0,'mulligan',[38]], [1,'mulligan',[63]], [0,'enter',[39]], [1,'enter',[50]], [1,'event',63], [1,'choose',true], [0,'enter',[37]], [1,'enter',[56]], [1,'enter',[39]], [1,'enter',[51]], [0,'mode','receive'], [0,'enter',[58]], [0,'enter',[37]], [0,'enter',[60]], [1,'mode','receive'], [1,'enter',[38]], [0,'enter',[50]], [0,'skill',true,null], [1,'enter',[54]], [1,'enter',[39]], [1,'event',62], [1,'enter',[55]], [0,'mode','receive'], [0,'event',61], [0,'choose',39]]],
    tax: ['custom', 'custom', 42, [[1,'mulligan',[]], [0,'mulligan',[]], [1,'enter',[50]], [1,'event',62]]],
    mixed: ['custom', 'custom', 2, [[1,'mulligan',[63,38]], [0,'mulligan',[38]], [1,'enter',[38]]]],
    boosterPlay: ['custom', 'custom', 2, [[1,'mulligan',[63,38]], [0,'mulligan',[38]]]]
};

export function vobacaSave(name) {
    const [deckA, deckB, seed, moves] = VOBACA_SAVES[name];
    return {
        players: [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }],
        options: { seed, deckA, deckB, ...(deckA === 'custom' ? { customA: VOBACA_BOOSTER_DECK } : {}), ...(deckB === 'custom' ? { customB: VOBACA_BOOSTER_DECK } : {}) },
        commands: moves.map(([playerId, type, ...values]) => ({ playerId, command: { type, ...Object.fromEntries(VOBACA_FIELDS[type].map((key, i) => [key, values[i]])) } })),
        level: 'easy'
    };
}

// 保存を入れて開き直し、「続きから」で場面を出す。そのあと click を続けて押す
const vobacaScene = (scene, name, save, click = [], rest = {}) => ({ scene, name, restart: true, store: { 'vobaca-break.save': vobacaSave(save) }, click: ['#resume', ...click], ...rest });
// 手札の札を押して、説明の左の絵を大きく見る
const vobacaZoom = (team) => [`#table .hand .card.${team}`, '#message [data-tap="zoom"]'];
// 大きく見るボタン（.d-art）は、絵が読めないと隠れる（CI は外の絵を読まない）。撮影では出して、字の札で窓を撮る
const VOBACA_SHOW_ZOOM = '(() => { const s = document.createElement("style"); s.textContent = ".d-art:not(:has(.art.ready)) { display: inline-block; min-width: 32px; min-height: 44px; }"; document.head.append(s); })()';
const vobacaHelp = (scene, name, nth) => ({ scene, name, restart: true, click: ['#open-help-title', '#help .help-tabs-tab:last-child', `#help .deck-list:nth-child(${nth}) summary`], scroll: `#help .deck-list:nth-child(${nth}) summary` });

// ユニオンアリーナの、決まった場面で止まる対局（席0が人で先攻）。[seed, デッキ, 操作の列]。操作は [席, 中身]
// board は人の番でアクティブ・レスト・レイドの重なり・BP の増減がそろう。enter・event は次に CPU がキャラ・イベントを出す
// trigger は、人が相手のライフを1枚めくるところ（めくると相手のトリガーが出る）。ルールや CPU を変えて再現できなくなったら作り直す
const UNION_SAVES = {
    board: [138, ['geass','hunter'], [[0,{type:'answer',choice:1,redraw:false}],[1,{type:'answer',choice:2,redraw:false}],[0,{type:'next'}],[0,{type:'next'}],[0,{type:'play',uid:37,zone:'energy'}],[0,{type:'next'}],[0,{type:'next'}],[1,{type:'next'}],[1,{type:'next'}],[1,{type:'play',uid:61,zone:'energy'}],[1,{type:'play',uid:68,zone:'energy'}],[1,{type:'answer',choice:3,uid:37}],[1,{type:'next'}],[1,{type:'next'}],[0,{type:'move',uids:[37]}],[0,{type:'play',uid:7,zone:'energy'}],[0,{type:'play',uid:11,zone:'energy'}],[0,{type:'answer',choice:4,uid:37}],[0,{type:'next'}],[0,{type:'next'}],[1,{type:'move',uids:[61,68]}],[1,{type:'play',uid:59,zone:'energy'}],[1,{type:'next'}],[1,{type:'attack',uid:68}],[0,{type:'answer',choice:5}],[1,{type:'answer',choice:6,picks:[18]}],[0,{type:'answer',choice:7,use:true,target:11}],[1,{type:'attack',uid:61}],[0,{type:'answer',choice:8}],[1,{type:'answer',choice:9,picks:[6]}],[0,{type:'answer',choice:10,use:true}],[1,{type:'next'}],[0,{type:'move',uids:[7,11]}],[0,{type:'play',uid:6,zone:'energy'}],[0,{type:'play',uid:37,zone:'energy'}],[0,{type:'activate',uid:7}],[0,{type:'play',uid:47,zone:'energy'}],[0,{type:'next'}],[0,{type:'attack',uid:11}],[1,{type:'answer',choice:11,uid:68}],[0,{type:'next'}],[1,{type:'move',uids:[59]}],[1,{type:'next'}],[1,{type:'attack',uid:68}],[0,{type:'answer',choice:12}],[1,{type:'answer',choice:13,picks:[44]}],[0,{type:'answer',choice:14,use:true}],[1,{type:'attack',uid:59}],[0,{type:'answer',choice:15}],[1,{type:'answer',choice:16,picks:[38]}],[1,{type:'attack',uid:61}],[0,{type:'answer',choice:17}],[1,{type:'answer',choice:18,picks:[30]}],[0,{type:'answer',choice:19,use:true,target:11}],[1,{type:'next'}],[0,{type:'move',uids:[6,37]}],[0,{type:'play',uid:42,zone:'energy'}],[0,{type:'answer',choice:20,picks:[]}],[0,{type:'play',uid:1,zone:'energy'}],[0,{type:'play',uid:44,raidOn:42,toFront:true}],[0,{type:'activate',uid:47}]]],
    enter: [1, ['hunter','geass'], [[0,{type:'answer',choice:1,redraw:false}],[1,{type:'answer',choice:2,redraw:false}],[0,{type:'next'}],[0,{type:'next'}],[0,{type:'play',uid:34,zone:'energy'}],[0,{type:'next'}],[0,{type:'next'}],[1,{type:'next'}],[1,{type:'next'}]]],
    event: [7, ['hunter','geass'], [[0,{type:'answer',choice:1,redraw:false}],[1,{type:'answer',choice:2,redraw:false}],[0,{type:'next'}],[0,{type:'next'}],[0,{type:'play',uid:16,zone:'energy'}],[0,{type:'next'}],[0,{type:'next'}],[1,{type:'next'}],[1,{type:'next'}],[1,{type:'play',uid:55,zone:'energy'}]]],
    trigger: [69, ['hunter','geass'], [[0,{type:'answer',choice:1,redraw:false}],[1,{type:'answer',choice:2,redraw:false}],[0,{type:'next'}],[0,{type:'next'}],[0,{type:'play',uid:11,zone:'energy'}],[0,{type:'next'}],[0,{type:'next'}],[1,{type:'next'}],[1,{type:'next'}],[1,{type:'next'}],[1,{type:'next'}],[0,{type:'move',uids:[11]}],[0,{type:'play',uid:34,zone:'energy'}],[0,{type:'next'}],[0,{type:'attack',uid:11}],[1,{type:'answer',choice:3}]]]
};

// 動きの撮影用。play は人がこれから札を出す所、move はこれから場の札を移動する所（上の対局を途中で切る）
UNION_SAVES.play = [7, UNION_SAVES.event[1], UNION_SAVES.event[2].slice(0, 4)];
UNION_SAVES.move = [69, UNION_SAVES.trigger[1], UNION_SAVES.trigger[2].slice(0, 11)];

export function unionSave(name) {
    const [seed, deckIds, moves] = UNION_SAVES[name];
    return {
        players: [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }],
        options: { seed, first: 0, deckIds: [...deckIds], cpuLevel: 'easy' },
        commands: moves.map(([seat, command]) => ({ seat, command: structuredClone(command) })),
        level: 'easy'
    };
}

const unionScene = (scene, name, save, click = [], rest = {}) => ({ scene, name, restart: true, store: { 'union-arena.save': unionSave(save) }, click: ['#resume', ...click], ...rest });
// freeze は、press を押した直後の動きを at ミリ秒で止めて撮る。then があれば、止めたまま続けて押す（描き直しても動きが続くか）
// 名前が motion- で始まると、reveal- と同じく絵を待たずに撮る
const unionMotion = (scene, name, save, card, button, then = null) => unionScene(scene, name, save, [card], { freeze: { press: `#actions .btn[data-button="${button}"]`, at: 160, then } });
// 遊び方の札の一覧（絵と番号と名前が並ぶ）を開いて、nth 枚目の所を撮る。deck は1か2
const unionList = (deck, nth) => {
    const list = `#help [data-decks] details:nth-child(${deck})`;
    return { scene: `遊び方の札の一覧：デッキ${deck}の${nth}枚目のあたり`, name: `cards-${deck}-${String(nth).padStart(2, '0')}`, restart: true, click: ['#open-help-title', '#help .help-tabs-tab:last-child', `${list} summary`], scroll: `${list} li:nth-child(${nth})` };
};

// screens で撮る、そのゲームだけの画面。タイトルから順に click を押し、押すたびに撮る（click が配列なら、続けて全部押してから撮る。wait は、押すものが出るまで待つ長さ（ミリ秒）。store は、restart で開き直す前に入れる保存。scroll は、撮る前に見える所まで動かすもの）
// 前の既定の戦術ルールの編成（今の最初の編成には、ルールのヒントの勧めが出ない）
const OLD_RULES_TEAM = [
    ['charizard', 'flamethrower airslash fireblast roost', 'lifeorb'], ['blastoise', 'surf icebeam darkpulse protect', 'leftovers'],
    ['venusaur', 'energyball sludgebomb earthpower synthesis', 'sitrus'], ['pikachu', 'thunderbolt wildcharge irontail thunderwave', 'sash'],
    ['snorlax', 'bodyslam earthquake crunch curse', 'lum'], ['gengar', 'shadowball sludgebomb focusblast willowisp', 'expertbelt']
].map(([id, moves, item]) => ({
    id, moves: moves.split(' '), item, rules: [{ cond: 'lowHp', act: 'heal' }, { cond: 'inRange', act: 'weakest' }, { cond: 'always', act: 'nearest' }]
}));

// 3rd Force の弱い戦術。ヒントの勧めが出て、「つよい」にはまず負ける
const WEAK_TACTIC = [{
    id: 'shot', tactic: {
        name: 'ヒントの例', arms: {}, formations: [], rules: [
            { on: true, when: [{ k: 'money', op: 'ge', n: 3000 }], act: { k: 'spawn', unit: 'tank', at: 'middle' }, wait: 0 },
            { on: true, when: [{ k: 'chance', n: 20 }], act: { k: 'spawn', unit: 'infantry', at: 'random' }, wait: 0 }
        ]
    }
}];

// 3rd Force の、ヒントを2回続けて入れると5人目に勝てるようになる戦術
const HINT_CHAIN = [{
    id: 'chain', tactic: {
        name: '続けて直す例', arms: {}, formations: [], rules: [
            { on: true, when: [{ k: 'threat', cls: 'air', dist: 50, unless: [] }], act: { k: 'spawn', unit: 'fighter', at: 'target' }, wait: 0 },
            { on: true, when: [{ k: 'threat', cls: 'ground', dist: 50, unless: [] }], act: { k: 'spawn', unit: 'cannon', at: 'target' }, wait: 1 },
            { on: true, when: [{ k: 'always' }], act: { k: 'spawn', unit: 'attacker', at: 'weakest' }, wait: 0 }
        ]
    }
}];

// 3rd Force の、11人目に1か所の直しでは勝てず、2か所を組にすると勝てるようになる戦術
const HINT_PAIR = [{
    id: 'pair', tactic: {
        name: '組で直す例', arms: {}, formations: [], rules: [
            { on: true, when: [{ k: 'threat', cls: 'air', dist: 75, unless: [] }], act: { k: 'spawn', unit: 'missile', at: 'target' }, wait: 0 },
            { on: true, when: [{ k: 'always' }], act: { k: 'spawn', unit: 'tank', at: 'middle' }, wait: 0 }
        ]
    }
}];

// ぐるり陣地の、1分たった局面（自分は陣地の外に線を引いている）。CPU だけで進めてから、席0を人に替える
function loopLandMiddle() {
    const seat = () => ({ isCPU: true, level: 'strong' });
    const state = advanceTo(createGame({ seed: 8, level: 'strong', mode: 'timed', players: Array.from({ length: 6 }, seat) }), 3600);
    Object.assign(state.players[0], { isCPU: false, ai: null });
    state.log.push([0, 0, 1]);
    return state;
}

// 詰め（後から読む画面）。一覧と1問目が出なければ、問題として出す
const tsumeScenes = () => [
    { scene: '詰め：一覧', name: 'tsume', restart: true, click: '#open-tsume', expect: '#tsume-grid button', wait: 20000 },
    { scene: '詰め：1問目', name: 'tsume-first', click: '#tsume-grid button[data-index="0"]', expect: '#tsume-board > *', wait: 20000 }
];

// 終局のあとの分かれ目。2人で数手指した途中の保存を開き、投了してすぐ終局にする。欄は、見返している間（‹ で戻ったあと）だけ出る
const TWO_HUMANS = [{ name: '先手', isCPU: false }, { name: '後手', isCPU: false }];
export const turningSave = (options, moves) => ({ players: structuredClone(TWO_HUMANS), options, commands: moves.map((command, i) => ({ playerId: i % 2, command })) });
export const TURNING_SAVES = {
    // 1.f3 e5 2.g4（次に Qh4 で詰む手を許した）
    chess: turningSave({}, [['f2', 'f3'], ['e7', 'e5'], ['g2', 'g4']].map(([from, to]) => ({ type: 'move', from, to }))),
    // ▲7六歩 △3四歩 ▲3三角不成（角をただで取られる）
    shogi: turningSave({}, [[56, 47], [24, 33], [64, 24]].map(([from, to]) => ({ type: 'move', from, to }))),
    go: turningSave({ size: 9 }, [40, 20, 60, 24].map((sq) => ({ type: 'move', sq })))
};
const turningScenes = (game, jump = true) => [
    { scene: '終局の盤（見返す前）', name: 'over-board', restart: true, store: { [`${game}.save`]: TURNING_SAVES[game] }, click: ['#resume', '#resign', '#resign-yes', '#result-board'], wait: 20000 },
    { scene: '分かれ目の欄', name: 'turning', click: '[data-review="-1"]', expect: '.tp:not([hidden]) .tp-status', busy: 'さがしています', wait: 45000, scroll: '.tp' },
    ...(jump ? [{ scene: '分かれ目の局面', name: 'turning-scene', click: '.tp-next', expect: '.tp:not([hidden]) .tp-text:not(:empty)', scroll: '.tp' }] : [])
];

// speed の4人の画面。CPU との対戦を止めて場を作る（札は pointerdown で反応するので、式の中から押す）。赤の 30・31・32 は、数字が続く3枚
// 味方の場札 31 は、台札の 30 と 32 のどちらにも出せる
const SPEED_CHOOSE = `(() => {
    const controller = window.__app.controller;
    controller.pause();
    controller.game.piles = [[30], [32]];
    controller.game.players[2].tableau[0] = 31;
    controller.listeners.onUpdate();
    document.querySelector('#partner-tableau [data-slot="0"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
})()`;
// 自分の組の最後の1枚を出して、終局にする
const SPEED_FINISH = `(() => {
    const controller = window.__app.controller;
    controller.pause();
    const game = controller.game;
    for (const seat of [0, 2]) Object.assign(game.players[seat], { stock: [], tableau: [null, null, null, null] });
    game.players[0].tableau[0] = 31;
    game.piles = [[30], [32]];
    game.applyCommand(0, { type: 'play', slot: 0, pile: 0, t: game.lastT });
    controller.listeners.onUpdate();
})()`;
const SPEED_TARGETS = '#partner-tableau button, #my-tableau button, #center [data-pile]';

// run は、押す前にページの中で動かす式。tap は、幅と高さが 44px 以上かを調べる押す所
// 記録の1手は [人の番号, 種類, 値]。ルールや CPU を変えて再現できなくなったら作り直す
const unpack = (commands) => commands.map(([playerId, type, rest = {}]) => ({ playerId, command: { type, ...rest } }));

// スターレルム：prompt はブロブの星の「どちらか」の窓。own は自分の能力を残して手札を使い切ったところ。opp は CPU の能力が残っているところ
const STAR_SAVES = {
    prompt: { seed: 2, base: null, commands: [[1,"play",{"card":17}],[1,"play",{"card":15}],[1,"play",{"card":19}],[1,"attack",{"target":"player"}],[1,"buy",{"card":"explorer"}],[1,"end"],[0,"play",{"card":5}],[0,"play",{"card":6}],[0,"play",{"card":0}],[0,"play",{"card":3}],[0,"play",{"card":1}],[0,"buy",{"card":28}],[0,"buy",{"card":82}],[0,"end"],[1,"play",{"card":11}],[1,"play",{"card":18}],[1,"play",{"card":10}],[1,"play",{"card":14}],[1,"play",{"card":16}],[1,"attack",{"target":"player"}],[1,"buy",{"card":49}],[1,"end"],[0,"play",{"card":9}],[0,"play",{"card":8}],[0,"play",{"card":7}],[0,"play",{"card":4}],[0,"play",{"card":2}],[0,"attack",{"target":"player"}],[0,"buy",{"card":"explorer"}],[0,"end"],[1,"play",{"card":13}],[1,"play",{"card":12}],[1,"play",{"card":14}],[1,"play",{"card":17}],[1,"play",{"card":18}],[1,"attack",{"target":"player"}],[1,"buy",{"card":"explorer"}],[1,"buy",{"card":"explorer"}],[1,"end"],[0,"play",{"card":5}],[0,"play",{"card":2}],[0,"play",{"card":7}],[0,"play",{"card":4}],[0,"play",{"card":3}],[0,"buy",{"card":37}],[0,"end"],[1,"play",{"card":49}],[1,"play",{"card":100}],[1,"play",{"card":19}],[1,"play",{"card":16}],[1,"play",{"card":15}],[1,"attack",{"target":"player"}],[1,"buy",{"card":27}],[1,"end"],[0,"play",{"card":101}],[0,"play",{"card":6}],[0,"play",{"card":0}],[0,"play",{"card":28}],[0,"play",{"card":8}],[0,"attack",{"target":"player"}],[0,"buy",{"card":39}],[0,"end"],[1,"play",{"card":11}],[1,"play",{"card":10}],[1,"play",{"card":102}],[1,"play",{"card":19}],[1,"play",{"card":27}],[1,"attack",{"target":"player"}],[1,"buy",{"card":38}],[1,"end"],[0,"play",{"card":1}],[0,"play",{"card":82}],[0,"play",{"card":9}],[0,"play",{"card":0}],[0,"play",{"card":7}],[0,"attack",{"target":"player"}],[0,"buy",{"card":46}],[0,"end"],[1,"choose",{"cards":[18]}],[1,"play",{"card":100}],[1,"play",{"card":103}],[1,"play",{"card":12}],[1,"play",{"card":49}],[1,"attack",{"target":"player"}],[1,"buy",{"card":72}],[1,"end"],[0,"play",{"card":37}],[0,"choose",{"option":1}],[0,"play",{"card":3}],[0,"play",{"card":4}],[0,"play",{"card":6}],[0,"play",{"card":39}],[0,"play",{"card":28}],[0,"attack",{"target":"player"}],[0,"buy",{"card":78}],[0,"buy",{"card":"explorer"}],[0,"end"],[1,"play",{"card":14}],[1,"play",{"card":15}],[1,"play",{"card":13}],[1,"play",{"card":17}],[1,"play",{"card":16}],[1,"buy",{"card":35}],[1,"end"],[0,"choose",{"option":1}],[0,"play",{"card":104}],[0,"play",{"card":101}],[0,"play",{"card":8}],[0,"play",{"card":5}],[0,"play",{"card":2}],[0,"buy",{"card":59}],[0,"play",{"card":7}],[0,"scrap",{"card":104}],[0,"scrap",{"card":101}],[0,"attack",{"target":"player"}],[0,"end"],[1,"play",{"card":49}],[1,"play",{"card":100}],[1,"play",{"card":102}],[1,"play",{"card":38}],[1,"play",{"card":72}],[1,"choose",{"cards":[]}],[1,"scrap",{"card":100}],[1,"scrap",{"card":102}],[1,"attack",{"target":37}],[1,"attack",{"target":39}],[1,"attack",{"target":"player"}],[1,"buy",{"card":73}],[1,"end"],[0,"play",{"card":0}],[0,"play",{"card":78}],[0,"choose",{"cards":[9]}],[0,"play",{"card":6}],[0,"play",{"card":4}],[0,"play",{"card":1}],[0,"buy",{"card":89}],[0,"end"],[1,"play",{"card":10}],[1,"play",{"card":11}],[1,"play",{"card":13}],[1,"play",{"card":14}],[1,"play",{"card":12}],[1,"buy",{"card":99}],[1,"end"],[0,"choose",{"cards":[3]}],[0,"play",{"card":46}],[0,"play",{"card":28}],[0,"play",{"card":82}],[0,"play",{"card":1}],[0,"play",{"card":2}],[0,"buy",{"card":97}],[0,"buy",{"card":85}],[0,"buy",{"card":40}],[0,"end"],[1,"choose",{"cards":[19]}],[1,"play",{"card":103}],[1,"play",{"card":27}],[1,"play",{"card":15}],[1,"play",{"card":35}],[1,"choose",{"option":1}],[1,"scrap",{"card":103}],[1,"buy",{"card":88}],[1,"buy",{"card":96}],[1,"buy",{"card":74}],[1,"end"],[0,"choose",{"cards":[8]}],[0,"play",{"card":0}],[0,"play",{"card":5}],[0,"play",{"card":4}],[0,"play",{"card":89}],[0,"play",{"card":37}],[0,"choose",{"option":1}],[0,"play",{"card":39}],[0,"play",{"card":59}]] },
    own: { seed: 2, base: 59, commands: [[1,"play",{"card":17}],[1,"play",{"card":15}],[1,"play",{"card":19}],[1,"attack",{"target":"player"}],[1,"buy",{"card":"explorer"}],[1,"end"],[0,"play",{"card":5}],[0,"play",{"card":6}],[0,"play",{"card":0}],[0,"play",{"card":3}],[0,"play",{"card":1}],[0,"buy",{"card":28}],[0,"buy",{"card":82}],[0,"end"],[1,"play",{"card":11}],[1,"play",{"card":18}],[1,"play",{"card":10}],[1,"play",{"card":14}],[1,"play",{"card":16}],[1,"attack",{"target":"player"}],[1,"buy",{"card":49}],[1,"end"],[0,"play",{"card":9}],[0,"play",{"card":8}],[0,"play",{"card":7}],[0,"play",{"card":4}],[0,"play",{"card":2}],[0,"attack",{"target":"player"}],[0,"buy",{"card":"explorer"}],[0,"end"],[1,"play",{"card":13}],[1,"play",{"card":12}],[1,"play",{"card":14}],[1,"play",{"card":17}],[1,"play",{"card":18}],[1,"attack",{"target":"player"}],[1,"buy",{"card":"explorer"}],[1,"buy",{"card":"explorer"}],[1,"end"],[0,"play",{"card":5}],[0,"play",{"card":2}],[0,"play",{"card":7}],[0,"play",{"card":4}],[0,"play",{"card":3}],[0,"buy",{"card":37}],[0,"end"],[1,"play",{"card":49}],[1,"play",{"card":100}],[1,"play",{"card":19}],[1,"play",{"card":16}],[1,"play",{"card":15}],[1,"attack",{"target":"player"}],[1,"buy",{"card":27}],[1,"end"],[0,"play",{"card":101}],[0,"play",{"card":6}],[0,"play",{"card":0}],[0,"play",{"card":28}],[0,"play",{"card":8}],[0,"attack",{"target":"player"}],[0,"buy",{"card":39}],[0,"end"],[1,"play",{"card":11}],[1,"play",{"card":10}],[1,"play",{"card":102}],[1,"play",{"card":19}],[1,"play",{"card":27}],[1,"attack",{"target":"player"}],[1,"buy",{"card":38}],[1,"end"],[0,"play",{"card":1}],[0,"play",{"card":82}],[0,"play",{"card":9}],[0,"play",{"card":0}],[0,"play",{"card":7}],[0,"attack",{"target":"player"}],[0,"buy",{"card":46}],[0,"end"],[1,"choose",{"cards":[18]}],[1,"play",{"card":100}],[1,"play",{"card":103}],[1,"play",{"card":12}],[1,"play",{"card":49}],[1,"attack",{"target":"player"}],[1,"buy",{"card":72}],[1,"end"],[0,"play",{"card":37}],[0,"choose",{"option":1}],[0,"play",{"card":3}],[0,"play",{"card":4}],[0,"play",{"card":6}],[0,"play",{"card":39}],[0,"play",{"card":28}],[0,"attack",{"target":"player"}],[0,"buy",{"card":78}],[0,"buy",{"card":"explorer"}],[0,"end"],[1,"play",{"card":14}],[1,"play",{"card":15}],[1,"play",{"card":13}],[1,"play",{"card":17}],[1,"play",{"card":16}],[1,"buy",{"card":35}],[1,"end"],[0,"choose",{"option":1}],[0,"play",{"card":104}],[0,"play",{"card":101}],[0,"play",{"card":8}],[0,"play",{"card":5}],[0,"play",{"card":2}],[0,"buy",{"card":59}],[0,"play",{"card":7}],[0,"scrap",{"card":104}],[0,"scrap",{"card":101}],[0,"attack",{"target":"player"}],[0,"end"],[1,"play",{"card":49}],[1,"play",{"card":100}],[1,"play",{"card":102}],[1,"play",{"card":38}],[1,"play",{"card":72}],[1,"choose",{"cards":[]}],[1,"scrap",{"card":100}],[1,"scrap",{"card":102}],[1,"attack",{"target":37}],[1,"attack",{"target":39}],[1,"attack",{"target":"player"}],[1,"buy",{"card":73}],[1,"end"],[0,"play",{"card":0}],[0,"play",{"card":78}],[0,"choose",{"cards":[9]}],[0,"play",{"card":6}],[0,"play",{"card":4}],[0,"play",{"card":1}],[0,"buy",{"card":89}],[0,"end"],[1,"play",{"card":10}],[1,"play",{"card":11}],[1,"play",{"card":13}],[1,"play",{"card":14}],[1,"play",{"card":12}],[1,"buy",{"card":99}],[1,"end"],[0,"choose",{"cards":[3]}],[0,"play",{"card":46}],[0,"play",{"card":28}],[0,"play",{"card":82}],[0,"play",{"card":1}],[0,"play",{"card":2}],[0,"buy",{"card":97}],[0,"buy",{"card":85}],[0,"buy",{"card":40}],[0,"end"],[1,"choose",{"cards":[19]}],[1,"play",{"card":103}],[1,"play",{"card":27}],[1,"play",{"card":15}],[1,"play",{"card":35}],[1,"choose",{"option":1}],[1,"scrap",{"card":103}],[1,"buy",{"card":88}],[1,"buy",{"card":96}],[1,"buy",{"card":74}],[1,"end"],[0,"choose",{"cards":[8]}],[0,"play",{"card":0}],[0,"play",{"card":5}],[0,"play",{"card":4}],[0,"play",{"card":89}],[0,"play",{"card":37}],[0,"choose",{"option":1}],[0,"play",{"card":39}],[0,"play",{"card":59}],[0,"choose",{"option":"later"}]] },
    opp: { seed: 3, base: 59, commands: [[1,"play",{"card":17}],[1,"play",{"card":14}],[1,"play",{"card":19}],[1,"attack",{"target":"player"}],[1,"buy",{"card":25}],[1,"end"],[0,"play",{"card":5}],[0,"play",{"card":9}],[0,"play",{"card":7}],[0,"play",{"card":1}],[0,"play",{"card":8}],[0,"attack",{"target":"player"}],[0,"buy",{"card":23}],[0,"end"],[1,"play",{"card":12}],[1,"play",{"card":11}],[1,"play",{"card":18}],[1,"play",{"card":15}],[1,"play",{"card":13}],[1,"attack",{"target":"player"}],[1,"buy",{"card":71}],[1,"end"],[0,"play",{"card":2}],[0,"play",{"card":3}],[0,"play",{"card":6}],[0,"play",{"card":0}],[0,"play",{"card":4}],[0,"buy",{"card":72}],[0,"end"],[1,"play",{"card":16}],[1,"play",{"card":10}],[1,"play",{"card":19}],[1,"play",{"card":18}],[1,"play",{"card":17}],[1,"attack",{"target":"player"}],[1,"buy",{"card":64}],[1,"end"],[0,"play",{"card":3}],[0,"play",{"card":8}],[0,"play",{"card":1}],[0,"play",{"card":4}],[0,"play",{"card":72}],[0,"choose",{"cards":[]}],[0,"attack",{"target":"player"}],[0,"buy",{"card":46}],[0,"end"],[1,"play",{"card":12}],[1,"play",{"card":15}],[1,"play",{"card":25}],[1,"play",{"card":13}],[1,"play",{"card":14}],[1,"buy",{"card":91}],[1,"end"],[0,"play",{"card":6}],[0,"play",{"card":7}],[0,"play",{"card":0}],[0,"play",{"card":9}],[0,"play",{"card":5}],[0,"attack",{"target":"player"}],[0,"buy",{"card":94}],[0,"end"],[1,"play",{"card":71}],[1,"play",{"card":11}],[1,"play",{"card":13}],[1,"play",{"card":91}],[1,"play",{"card":18}],[1,"play",{"card":10}],[1,"attack",{"target":"player"}],[1,"buy",{"card":26}],[1,"end"],[0,"play",{"card":2}],[0,"play",{"card":23}],[0,"play",{"card":94}],[0,"play",{"card":46}],[0,"play",{"card":4}],[0,"attack",{"target":"player"}],[0,"buy",{"card":78}],[0,"end"],[1,"play",{"card":17}],[1,"play",{"card":19}],[1,"play",{"card":14}],[1,"play",{"card":16}],[1,"play",{"card":64}],[1,"choose",{"cards":[11]}],[1,"buy",{"card":63}],[1,"end"],[0,"play",{"card":7}],[0,"play",{"card":8}],[0,"play",{"card":6}],[0,"play",{"card":1}],[0,"play",{"card":72}],[0,"choose",{"cards":[2]}],[0,"attack",{"target":"player"}],[0,"buy",{"card":"explorer"}],[0,"end"],[1,"play",{"card":15}],[1,"play",{"card":12}],[1,"play",{"card":25}],[1,"play",{"card":17}],[1,"play",{"card":71}],[1,"choose",{"cards":[25]}],[1,"attack",{"target":94}],[1,"attack",{"target":"player"}],[1,"buy",{"card":98}],[1,"end"],[0,"play",{"card":9}],[0,"play",{"card":0}],[0,"play",{"card":3}],[0,"play",{"card":5}],[0,"play",{"card":100}],[0,"scrap",{"card":100}],[0,"attack",{"target":"player"}],[0,"buy",{"card":35}],[0,"end"],[1,"play",{"card":14}],[1,"play",{"card":16}],[1,"play",{"card":26}],[1,"play",{"card":64}],[1,"choose",{"cards":[15]}],[1,"play",{"card":63}],[1,"choose",{"cards":[12]}],[1,"attack",{"target":"player"}],[1,"buy",{"card":29}],[1,"end"],[0,"play",{"card":7}],[0,"play",{"card":1}],[0,"play",{"card":8}],[0,"play",{"card":23}],[0,"play",{"card":46}],[0,"attack",{"target":"player"}],[0,"buy",{"card":52}],[0,"buy",{"card":21}],[0,"end"],[1,"play",{"card":13}],[1,"play",{"card":18}],[1,"play",{"card":91}],[1,"play",{"card":19}],[1,"play",{"card":10}],[1,"play",{"card":71}],[1,"choose",{"cards":[91]}],[1,"play",{"card":29}],[1,"attack",{"target":"player"}],[1,"buy",{"card":53}],[1,"end"],[0,"choose",{"cards":[4,6]}],[0,"play",{"card":78}],[0,"choose",{"cards":[9]}],[0,"play",{"card":7}],[0,"play",{"card":72}],[0,"choose",{"cards":[4]}],[0,"play",{"card":23}],[0,"attack",{"target":"player"}],[0,"buy",{"card":27}],[0,"end"],[1,"play",{"card":16}],[1,"play",{"card":14}],[1,"play",{"card":17}],[1,"play",{"card":64}],[1,"choose",{"cards":[13]}],[1,"play",{"card":63}],[1,"choose",{"cards":[18]}],[1,"attack",{"target":78}],[1,"attack",{"target":"player"}],[1,"buy",{"card":34}],[1,"end"],[0,"play",{"card":1}],[0,"play",{"card":35}],[0,"choose",{"option":1}],[0,"play",{"card":5}],[0,"play",{"card":8}],[0,"play",{"card":21}],[0,"attack",{"target":"player"}],[0,"buy",{"card":73}],[0,"end"],[1,"play",{"card":25}],[1,"play",{"card":98}],[1,"play",{"card":26}],[1,"play",{"card":34}],[1,"choose",{"option":1}],[1,"play",{"card":29}],[1,"buy",{"card":59}],[1,"attack",{"target":35}],[1,"attack",{"target":"player"}],[1,"end"],[0,"play",{"card":46}],[0,"play",{"card":3}],[0,"play",{"card":52}],[0,"play",{"card":94}],[0,"play",{"card":0}],[0,"play",{"card":35}],[0,"choose",{"option":1}],[0,"attack",{"target":98}],[0,"attack",{"target":34}],[0,"attack",{"target":"player"}],[0,"buy",{"card":39}],[0,"end"],[1,"play",{"card":91}],[1,"play",{"card":71}],[1,"choose",{"cards":[91]}],[1,"play",{"card":10}],[1,"play",{"card":14}],[1,"play",{"card":16}],[1,"play",{"card":19}],[1,"play",{"card":64}],[1,"choose",{"cards":[]}],[1,"attack",{"target":94}],[1,"attack",{"target":35}],[1,"attack",{"target":"player"}],[1,"buy",{"card":"explorer"}],[1,"end"],[0,"choose",{"cards":[8,6]}],[0,"play",{"card":78}],[0,"choose",{"cards":[7]}],[0,"play",{"card":27}],[0,"play",{"card":72}],[0,"choose",{"cards":[3]}],[0,"play",{"card":23}],[0,"attack",{"target":"player"}],[0,"buy",{"card":93}],[0,"end"],[1,"play",{"card":53}],[1,"play",{"card":17}],[1,"play",{"card":59}],[1,"choose",{"option":"later"}],[1,"choose",{"cards":[32]}],[1,"play",{"card":29}],[1,"play",{"card":63}],[1,"choose",{"cards":[]}]] }
};
const starSave = (name) => ({
    players: [{"name":"あなた","isCPU":false,"cpuLevel":null},{"name":"CPU","isCPU":true,"cpuLevel":"normal"}],
    options: { seed: STAR_SAVES[name].seed, startPlayer: 1, rules: 3 },
    commands: unpack(STAR_SAVES[name].commands)
});
const starScene = (scene, name, save, click = [], rest = {}) => ({ scene, name, restart: true, store: { 'star-realms.save': starSave(save) }, click: ['#resume', ...click], ...rest });
// CPU が打つまでの待ち（350〜900ミリ秒）だけを止めて、相手の番の画面のまま撮る
const STOP_CPU = '(() => { const real = window.setTimeout.bind(window); window.setTimeout = (fn, ms, ...args) => (ms >= 350 && ms <= 900 ? 0 : real(fn, ms, ...args)); })()';
const starScenes = () => {
    const base = `#my-zone [data-id="${STAR_SAVES.own.base}"]`;
    return [
        starScene('ブロブの星：どちらかの窓', 'blob-prompt', 'prompt', [], { expect: '#prompt[open] [data-option="later"]', tap: '#prompt .btn' }),
        starScene('ブロブの星：自分の場の「使える」', 'blob-own', 'own'),
        { scene: 'ブロブの星：使うボタン', name: 'blob-use', click: base, expect: '#detail[open] [data-act="use"]', tap: '#detail-buttons .btn' },
        { scene: 'ブロブの星：能力が未使用の確かめ', name: 'blob-end', click: ['#detail-buttons [data-act="close"]', '#actions [data-act="end"]'], tap: '#actions .btn' },
        starScene('ブロブの星：相手の場の「使える」', 'blob-opp', 'opp', [], { run: STOP_CPU })
    ];
};

// 禁断の砂漠：航海士（人）が登山家を動かす。start は全員が同じタイル、tunnel は掘り出したトンネルが2つあるところ
const DESERT_TUNNEL = [[0,"excavate"],[0,"move",{"to":20}],[0,"excavate"],[0,"move",{"to":15}],[0,"storm"],[1,"move",{"to":16}],[1,"move",{"to":11}],[1,"excavate"],[1,"move",{"to":6}],[1,"storm"],[2,"move",{"to":15}],[2,"excavate"],[2,"move",{"to":10}],[2,"move",{"to":5}],[2,"storm"],[0,"move",{"to":10}],[0,"move",{"to":5}],[0,"excavate"],[0,"move",{"to":0}],[0,"storm"],[1,"move",{"to":1}],[1,"excavate"],[1,"dig",{"at":2}],[1,"move",{"to":2}],[1,"storm"],[2,"move",{"to":1}],[2,"move",{"to":2}],[2,"excavate"],[2,"move",{"to":3}],[2,"gear",{"card":6}],[2,"storm"],[0,"excavate"],[0,"move",{"to":1}],[0,"move",{"to":2}],[0,"move",{"to":3}],[0,"storm"],[1,"move",{"to":3}],[1,"excavate"],[1,"move",{"to":2}],[1,"move",{"to":7}],[1,"storm"],[2,"move",{"to":12}],[2,"dig",{"at":18}],[2,"move",{"to":18}],[2,"pickup"],[2,"storm"],[0,"gear",{"card":1,"at":7}],[0,"move",{"to":7}],[0,"excavate"],[0,"gear",{"card":8,"at":12}],[0,"dig",{"at":6}],[0,"move",{"to":6}],[0,"storm"],[1,"move",{"to":6}],[1,"excavate"],[1,"gear",{"card":11}],[1,"move",{"to":7}],[1,"dig",{"at":12}],[1,"dig",{"at":8}],[1,"pass"],[1,"storm"],[2,"excavate"],[2,"move",{"to":12}],[2,"excavate"],[2,"move",{"to":17}],[2,"storm"],[0,"move",{"to":5}],[0,"dig",{"at":10}],[0,"move",{"to":10}],[0,"excavate"],[0,"storm"],[1,"pass"],[1,"storm"],[2,"excavate"],[2,"move",{"to":23}],[2,"excavate"],[2,"move",{"to":19}],[2,"storm"],[0,"move",{"to":11}],[0,"dig",{"at":16}],[0,"move",{"to":16}],[0,"excavate"],[0,"storm"],[0,"storm"],[1,"pass"],[1,"storm"],[1,"storm"],[2,"dig",{"at":14}],[2,"excavate"],[2,"pickup"],[2,"dig",{"at":19}],[2,"storm"],[2,"storm"],[0,"move",{"to":17}],[0,"move",{"to":18}],[0,"move",{"to":19}],[0,"excavate"],[0,"gear",{"card":7}],[0,"storm"],[0,"storm"],[1,"pass"],[1,"storm"],[1,"storm"],[2,"move",{"to":8}],[2,"dig",{"at":3}],[2,"move",{"to":3}],[2,"excavate"],[2,"storm"],[2,"storm"],[0,"move",{"to":24}],[0,"tunnel",{"to":7}],[0,"move",{"to":8}],[0,"pickup"],[0,"storm"],[0,"storm"],[1,"dig",{"at":12}],[1,"pass"],[1,"storm"],[1,"storm"],[2,"gear",{"card":0,"at":9}],[2,"move",{"to":9}],[2,"excavate"],[2,"gear",{"card":3,"at":5}],[2,"pickup"],[2,"move",{"to":1}],[2,"storm"],[2,"gear",{"card":10}],[2,"storm"],[0,"navigate",{"who":1,"path":[2,1]}]];
const desertSave = (seed, commands) => ({
    players: [{"name":"あなた","isCPU":false},{"name":"CPU1","isCPU":true},{"name":"CPU2","isCPU":true}],
    options: { seed, level: 'normal', roles: ["navigator","climber","explorer"], rules: 2 },
    commands: unpack(commands)
});
const desertScenes = () => [['start', 1, []], ['tunnel', 4, DESERT_TUNNEL]].flatMap(([key, seed, commands]) => [
    { scene: `航海士：仲間を選ぶ（${key}）`, name: `navigate-${key}`, restart: true, store: { 'forbidden-desert.save': desertSave(seed, commands) }, click: ['#resume', '#actions [data-act="power"]'], tap: '#sheet-buttons .btn' },
    { scene: `航海士：一緒に連れて行く仲間（${key}）`, name: `carry-${key}`, click: '#sheet-buttons button:nth-child(1)', tap: '#sheet-buttons .btn' },
    { scene: `航海士：動かす先（${key}）`, name: `cells-${key}`, click: '#sheet-buttons button:nth-child(1)' }
]);

// 5人で、装備が多いところ（右の列がいちばん詰まる形）
const DESERT_FIVE = [[0,"excavate"],[0,"move",{"to":19}],[0,"excavate"],[0,"move",{"to":14}],[0,"storm"],[1,"move",{"to":23}],[1,"excavate"],[1,"move",{"to":18}],[1,"move",{"to":17}],[1,"storm"],[2,"move",{"to":19}],[2,"move",{"to":14}],[2,"move",{"to":9}],[2,"excavate"],[2,"storm"],[3,"move",{"to":18}],[3,"move",{"to":17}],[3,"excavate"],[3,"move",{"to":11}],[3,"storm"],[4,"calm"],[4,"move",{"to":19}],[4,"dig",{"at":14}],[4,"dig",{"at":14}],[0,"dig",{"at":14}],[0,"excavate"],[0,"dig",{"at":13}],[0,"dig",{"at":13}],[0,"storm"],[1,"move",{"to":12}],[1,"move",{"to":7}],[1,"excavate"],[1,"dig",{"at":8}],[1,"storm"],[2,"move",{"to":8}],[2,"excavate"],[2,"move",{"to":3}],[2,"move",{"to":4}],[2,"storm"],[3,"excavate"],[3,"pickup"],[3,"move",{"to":5}],[3,"excavate"],[3,"storm"],[4,"calm"],[4,"move",{"to":14}],[4,"move",{"to":9}],[4,"move",{"to":4}],[0,"move",{"to":9}],[0,"move",{"to":4}],[0,"excavate"],[0,"dig",{"at":3}],[0,"storm"],[1,"dig",{"at":7}],[1,"move",{"to":7}],[1,"move",{"to":8}],[1,"collect"],[1,"storm"],[2,"dig",{"at":3}],[2,"move",{"to":3}],[2,"excavate"],[2,"move",{"to":2}],[2,"storm"],[3,"move",{"to":0}],[3,"excavate"],[3,"move",{"to":1}],[3,"excavate"],[3,"storm"],[4,"calm"],[4,"move",{"to":3}],[4,"dig",{"at":2}],[4,"dig",{"at":2}],[0,"move",{"to":3}],[0,"move",{"to":2}],[0,"excavate"],[0,"pickup"],[0,"storm"],[1,"water",{"to":4}],[1,"collect"],[1,"dig",{"at":7}],[1,"move",{"to":7}],[1,"water",{"to":0}],[1,"water",{"to":2}],[1,"move",{"to":8}],[1,"storm"],[2,"move",{"to":1}],[2,"dig",{"at":6}],[2,"move",{"to":6}],[2,"excavate"],[2,"storm"],[3,"move",{"to":5}],[3,"dig",{"at":10}],[3,"move",{"to":10}],[3,"excavate"],[3,"storm"],[4,"calm"],[4,"move",{"to":2}],[4,"move",{"to":1}],[4,"move",{"to":0}]];
const fiveSave = () => ({
    players: [{"name":"あなた","isCPU":false},{"name":"CPU1","isCPU":true},{"name":"CPU2","isCPU":true},{"name":"CPU3","isCPU":true},{"name":"CPU4","isCPU":true}],
    options: { seed: 39, level: 'normal', roles: ["navigator","waterCarrier","climber","explorer","meteorologist"], rules: 2 },
    commands: unpack(DESERT_FIVE)
});

// ポケモンカード：シャクヤ（サイドを3枚まで選ぶ）の途中の保存
const deckOf = (counts) => counts.flatMap(([id, n]) => Array(n).fill(id));
const POKE_PEONY = {
    name: "あなた",
    decks: [deckOf([["SV6-079",4],["SV6-080",4],["SV6-120",3],["SV6-107",2],["SV8a-001",2],["SV5K-056",1],["SV5K-057",1],["M2-014",1],["SV6a-089",1],["M3-114",1],["M-P-007",4],["M-P-144",3],["SV-P-191",2],["M3-115",1],["MC-711",1],["SV-P-244",4],["M-P-085",4],["M2a-216",4],["MC-644",4],["SV-P-266",1],["S6K-090",12]]), deckOf([["SV6-079",4],["SV6-080",4],["SV6-120",3],["SV6-107",2],["SV8a-001",2],["SV5K-056",1],["SV5K-057",1],["M2-014",1],["SV6a-089",1],["M3-114",1],["M-P-007",4],["M-P-144",3],["SV-P-191",2],["M3-115",1],["MC-711",1],["SV-P-244",4],["M-P-085",4],["M2a-216",4],["MC-644",4],["SV-P-266",2],["SV5a-053",1],["SV6-100",1],["M1L-063",1],["basic-psychic-energy",3],["basic-fire-energy",3],["basic-darkness-energy",2]])],
    seed: 1, rules: 8, level: "easy",
    commands: [{"playerId":0,"type":"answer","answer":[1]},{"playerId":0,"type":"answer","answer":[0]},{"playerId":0,"type":"answer","answer":[0]},{"playerId":1,"type":"answer","answer":[0]},{"playerId":1,"type":"playTrainer","uid":"c92"},{"playerId":1,"type":"answer","answer":[1,2]},{"playerId":1,"type":"playBasic","uid":"c72"},{"playerId":1,"type":"playTrainer","uid":"c94"},{"playerId":1,"type":"answer","answer":[0,1]},{"playerId":1,"type":"endTurn"},{"playerId":0,"type":"playTrainer","uid":"c58"}]
};

// 3rd Force：兵器が端の後ろまで下がっている時刻（tick）の対戦
const behindSave = () => ({
    kind: 'battle',
    record: { engine: 2, seed: 3, tactics: [builtinTactic('random'), builtinTactic('offense')] },
    tick: 1760, names: ['やさしい', 'つよい'], level: 'offense'
});

// スピリット・アイランド：idle は自分に使える力がなく、ほかの精霊を待つところ。four は4人で遅い力を使うところ（ほかの席も人にして、勝手に進まないようにする）
const SPIRIT_SAVES = {
    idle: { seed: 2, spirits: ["river","earth"], commands: [[1,"growth",{"option":1}],[1,"deck",{"deck":"minor"}],[1,"pick",{"card":"omen"}],[1,"presence",{"track":"energy","land":15}],[1,"play",{"cards":["guard"]}],[0,"growth",{"option":1}],[0,"presence",{"track":"energy","land":4}],[0,"presence",{"track":"cards","land":7}],[0,"play",{"cards":["flash","bounty"]}],[0,"power",{"power":"c:flash","land":4}],[1,"power",{"power":"c:guard","land":12}],[0,"power",{"power":"i:flooding","land":7,"dest":4}],[0,"power",{"power":"c:bounty","land":4}],[1,"growth",{"option":1}],[1,"deck",{"deck":"minor"}],[1,"pick",{"card":"howl"}],[1,"presence",{"track":"cards","land":15}],[1,"play",{"cards":["stillness","howl"]}],[0,"growth",{"option":0}],[0,"deck",{"deck":"minor"}],[0,"pick",{"card":"sink"}],[0,"play",{"cards":["bounty","sink"]}]] },
    four: { seed: 3, spirits: ["river","earth","lightning","shadows"], commands: [[3,"growth",{"option":1}],[3,"deck",{"deck":"minor"}],[3,"pick",{"card":"tongue"}],[3,"presence",{"track":"cards","land":27}],[3,"play",{"cards":["concealing"]}],[2,"growth",{"option":1}],[2,"presence",{"track":"energy","land":20}],[2,"presence",{"track":"energy","land":19}],[2,"play",{"cards":["shatter"]}],[1,"growth",{"option":1}],[1,"deck",{"deck":"minor"}],[1,"pick",{"card":"tremor"}],[1,"presence",{"track":"energy","land":15}],[1,"play",{"cards":["tremor"]}],[0,"growth",{"option":1}],[0,"presence",{"track":"energy","land":5}],[0,"presence",{"track":"cards","land":19}],[0,"play",{"cards":["vigor","bounty"]}],[3,"power",{"power":"c:concealing","land":27}],[2,"power",{"power":"c:shatter","land":31}],[1,"power",{"power":"c:tremor","land":12}],[0,"power",{"power":"c:vigor","spirit":2}],[0,"power",{"power":"i:flooding","land":4,"dest":1}],[0,"power",{"power":"c:bounty","land":4}],[3,"growth",{"option":2}],[3,"presence",{"track":"cards","land":20}],[3,"play",{"cards":["mantle","favors","crops"]}],[2,"growth",{"option":1}],[2,"presence",{"track":"energy","land":31}],[2,"presence",{"track":"energy","land":28}],[2,"play",{"cards":["harbingers","storm"]}],[1,"growth",{"option":1}],[1,"deck",{"deck":"minor"}],[1,"pick",{"card":"mist"}],[1,"presence",{"track":"cards","land":15}],[1,"play",{"cards":["guard","fruitful"]}],[0,"growth",{"option":0}],[0,"deck",{"deck":"minor"}],[0,"pick",{"card":"poison"}],[0,"play",{"cards":["flash","poison"]}],[3,"power",{"power":"i:darkness","land":29}],[2,"power",{"power":"c:storm","land":19}],[2,"power",{"power":"c:harbingers","land":27,"dest":24}],[0,"power",{"power":"c:flash","land":19}]] }
};
const spiritSave = ({ seed, spirits, commands }) => ({
    players: spirits.map((_, i) => ({ name: i ? `仲間${i}` : 'あなた', isCPU: false })),
    options: { seed, level: 'normal', spirits, rules: 2 },
    commands: unpack(commands).map(({ playerId, command }) => ({ seat: playerId, command })),
    mode: 'team'
});

// バーグルブロス：仲間が4人で、自分の番が始まったところ
const BURGLE_FOUR = [[0,"peek",{"to":8}],[0,"peek",{"to":13}],[0,"move",{"to":13}],[0,"peek",{"to":14}],[1,"move",{"to":13}],[1,"peek",{"to":9}],[1,"move",{"to":14}],[1,"peek",{"to":10}],[1,"peek",{"to":15}],[2,"move",{"to":13}],[2,"hack"],[2,"move",{"to":12}],[2,"move",{"to":8}],[3,"move",{"to":13}],[3,"hack"],[3,"move",{"to":12}],[3,"move",{"to":8}],[0,"hack"],[0,"hack"],[0,"move",{"to":12}],[0,"move",{"to":8}],[1,"move",{"to":15}],[1,"peek",{"to":11}],[1,"move",{"to":11}],[2,"move",{"to":13}],[2,"hack"],[2,"move",{"to":12}],[2,"move",{"to":8}],[3,"move",{"to":13}],[3,"hack"],[3,"move",{"to":12}],[3,"move",{"to":8}],[0,"move",{"to":13}],[0,"hack"],[0,"move",{"to":12}],[0,"move",{"to":8}],[1,"move",{"to":10}],[1,"peek",{"to":6}],[1,"move",{"to":6}],[1,"peek",{"to":2}],[1,"move",{"to":7}],[2,"move",{"to":8}],[2,"pass"],[3,"pass"],[0,"pass"],[1,"move",{"to":6}],[1,"peek",{"to":5}],[1,"move",{"to":7}],[1,"peek",{"to":3}],[1,"pass"],[2,"pass"],[3,"pass"]];
// ロード・オブ・ウォーターディープ：5人で、次の CPU の手のあとに、自分の番が飛ばされるところ
const WATERDEEP_SKIP = [[1,"place",{"space":"builders"}],[1,"buy",{"building":"northgate"}],[2,"place",{"space":"harbor0"}],[2,"intrigue",{"index":0}],[2,"pick",{"cubes":{"f":0,"r":0,"w":2,"c":0}}],[3,"pick",{"cubes":{"f":0,"r":0,"w":0,"c":1}}],[4,"pick",{"cubes":{"f":0,"r":0,"w":1,"c":0}}],[0,"pick",{"cubes":{"f":0,"r":0,"w":1,"c":0}}],[1,"pick",{"cubes":{"f":0,"r":0,"w":0,"c":1}}],[3,"place",{"space":"inn2"}],[3,"quest",{"index":3}],[4,"place",{"space":"inn1"}],[4,"quest",{"index":3}],[0,"place",{"space":"harbor1"}],[0,"intrigue",{"index":0}],[0,"complete",{"quest":"w03"}],[1,"place",{"space":"inn0"}],[1,"quest",{"index":3}],[2,"place",{"space":"b:northgate"}],[2,"pick",{"cubes":{"f":0,"r":0,"w":0,"c":1}}],[3,"place",{"space":"harbor2"}],[3,"intrigue",{"index":0}],[3,"opponent",{"seat":4}],[4,"place",{"space":"field"}],[0,"place",{"space":"tavern"}],[2,"place",{"space":"castle"}],[0,"place",{"space":"plinth"}],[3,"place",{"space":"shop"}],[2,"place",{"space":"inn2"}],[2,"quest",{"index":0}],[3,"place",{"space":"b:northgate"}],[3,"pick",{"cubes":{"f":0,"r":0,"w":0,"c":1}}],[4,"place",{"space":"builders"}],[4,"buy",{"building":"smuggler"}],[0,"place",{"space":"inn1"}],[0,"quest",{"index":0}],[1,"place",{"space":"inn0"}],[1,"quest",{"index":3}],[2,"place",{"space":"b:smuggler"}],[2,"pick",{"cubes":{"f":2,"r":2}}],[2,"complete",{"quest":"a10"}],[3,"place",{"space":"plinth"}],[4,"place",{"space":"tavern"}],[0,"place",{"space":"castle"}],[1,"place",{"space":"field"}],[0,"place",{"space":"inn1"}],[0,"quest",{"index":3}],[0,"complete",{"quest":"c10"}],[1,"place",{"space":"plinth"}],[1,"complete",{"quest":"p03"}],[2,"place",{"space":"tower"}],[2,"complete",{"quest":"a02"}],[3,"place",{"space":"b:smuggler"}],[3,"pick",{"cubes":{"f":0,"r":4}}],[3,"complete",{"quest":"s07"}],[4,"place",{"space":"builders"}],[4,"buy",{"building":"spirits"}],[0,"place",{"space":"inn0"}],[0,"quest",{"index":3}],[1,"place",{"space":"b:spirits"}],[1,"pick",{"cubes":{"f":0,"r":0,"w":1,"c":0}}],[2,"place",{"space":"inn2"}],[2,"quest",{"index":0}],[3,"place",{"space":"b:northgate"}],[3,"pick",{"cubes":{"f":0,"r":0,"w":0,"c":1}}],[4,"place",{"space":"harbor0"}],[4,"intrigue",{"index":1}],[4,"place",{"space":"castle"}],[4,"place",{"space":"inn2"}],[4,"quest",{"index":1}],[0,"place",{"space":"b:spirits"}],[0,"pick",{"cubes":{"f":0,"r":0,"w":0,"c":1}}],[1,"place",{"space":"b:northgate"}],[1,"pick",{"cubes":{"f":0,"r":0,"w":1,"c":0}}],[2,"place",{"space":"inn1"}],[2,"quest",{"index":2}],[3,"place",{"space":"b:smuggler"}],[3,"pick",{"cubes":{"f":4,"r":0}}],[4,"place",{"space":"plinth"}],[4,"complete",{"quest":"a06"}],[0,"place",{"space":"harbor0"}],[0,"intrigue",{"index":3}],[0,"opponent",{"seat":3}],[1,"place",{"space":"tower"}],[2,"place",{"space":"inn0"}],[2,"quest",{"index":1}],[3,"place",{"space":"builders"}],[3,"buy",{"building":"spires"}],[0,"place",{"space":"tavern"}],[0,"complete",{"quest":"p07"}],[4,"place",{"space":"builders"}],[4,"buy",{"building":"palace"}],[0,"place",{"space":"b:smuggler"}],[0,"pick",{"cubes":{"f":1,"r":3}}],[0,"complete",{"quest":"w08"}],[1,"place",{"space":"tower"}],[1,"complete",{"quest":"a01"}],[2,"place",{"space":"b:spirits"}],[2,"pick",{"cubes":{"f":0,"r":0,"w":1,"c":0}}],[3,"place",{"space":"b:spires"}],[3,"complete",{"quest":"p01"}],[4,"place",{"space":"inn1"}],[4,"quest",{"index":0}],[0,"place",{"space":"b:northgate"}],[0,"pick",{"cubes":{"f":0,"r":0,"w":0,"c":1}}],[1,"place",{"space":"plinth"}],[2,"place",{"space":"inn0"}],[2,"quest",{"index":3}],[3,"place",{"space":"inn2"}],[3,"quest",{"index":1}],[4,"place",{"space":"tavern"}],[0,"place",{"space":"harbor0"}],[0,"intrigue",{"index":1}],[1,"place",{"space":"castle"}],[2,"place",{"space":"field"}],[3,"place",{"space":"harbor1"}],[3,"intrigue",{"index":0}],[3,"opponent",{"seat":2}],[0,"place",{"space":"shop"}],[3,"place",{"space":"b:palace"}],[3,"place",{"space":"b:smuggler"}],[3,"pick",{"cubes":{"f":2,"r":2}}],[3,"complete",{"quest":"w04"}],[1,"place",{"space":"inn1"}],[1,"quest",{"index":1}],[2,"place",{"space":"b:spires"}],[2,"complete",{"quest":"c01"}],[3,"place",{"space":"inn0"}],[3,"quest",{"index":2}],[4,"place",{"space":"builders"}],[4,"buy",{"building":"caravan"}],[0,"place",{"space":"b:northgate"}],[0,"pick",{"cubes":{"f":0,"r":1,"w":0,"c":0}}],[0,"complete",{"quest":"s03"}],[1,"place",{"space":"b:spirits"}],[1,"pick",{"cubes":{"f":0,"r":0,"w":0,"c":1}}],[2,"place",{"space":"tavern"}],[2,"complete",{"quest":"c04"}],[3,"place",{"space":"field"}],[4,"place",{"space":"plinth"}],[0,"place",{"space":"inn2"}],[0,"quest",{"index":0}],[1,"place",{"space":"harbor0"}],[1,"intrigue",{"index":0}],[1,"option",{"index":2}],[1,"complete",{"quest":"p05"}],[1,"quest",{"index":0}],[2,"place",{"space":"b:caravan"}],[2,"complete",{"quest":"w02"}],[3,"place",{"space":"harbor1"}],[3,"intrigue",{"index":0}],[3,"option",{"index":2}],[3,"complete",{"quest":"w06"}],[4,"place",{"space":"shop"}],[0,"place",{"space":"harbor2"}],[0,"intrigue",{"index":0}],[1,"place",{"space":"tower"}]];
const seats = (n, label, rest = {}) => Array.from({ length: n }, (_, i) => ({ name: i ? `${label}${i}` : 'あなた', isCPU: i > 0, ...rest }));

// クー：低い横画面で操作のボタンが切れないかを見る場面（席0が人。どれも人の答えを待つので、CPU は進まない）
const coupSave = (count, options, commands) => ({ players: seats(count, 'CPU', { cpuLevel: 'normal' }), options, commands: unpack(commands) });

// 低い横画面で操作のボタンや窓が切れないかを見る場面（席0が人。どれも人の操作を待つので、CPU は進まない）
const tableSave = (count, options, commands) => ({ players: seats(count, 'CPU', { cpuLevel: 'normal' }), options, commands: unpack(commands) });

// 自分が引かれる番を撮る間、CPU が引くまでの待ち（1.5〜3.5秒）だけを止める
const STOP_DRAW = '(() => { const real = window.setTimeout.bind(window); window.setTimeout = (fn, ms, ...args) => (ms >= 1500 && ms <= 3500 ? 0 : real(fn, ms, ...args)); })()';

// { seat, command } の形で記録するゲーム用
const unpackSeats = (commands) => unpack(commands).map(({ playerId, command }) => ({ seat: playerId, command }));

// 指やペンの操作（pointerdown・pointerup）で反応する所を、click で押せるようにする
const PRESS_BY_CLICK = '(() => { document.addEventListener("click", (e) => { const el = !e.isTrusted && e.target.closest("#game-screen [data-pokemon]"); if (el) for (const type of ["pointerdown", "pointerup"]) el.dispatchEvent(new PointerEvent(type, { bubbles: true })); }); })()';
// 指揮の盤は、押した高さに出撃する。自分の陣の側（下から4分の1）を押したことにする
const TAP_BOARD = '(() => { document.addEventListener("click", (e) => { if (e.isTrusted || e.target.id !== "board") return; const r = e.target.getBoundingClientRect(); e.target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height * 0.75 })); }); })()';

export const SCREENS = {
    'three-card-poker': [
        { scene: '5人：持ち点が多く、賭ける', name: 'bet', restart: true, store: { 'three-card-poker.save': { players: [{ name: 'あなた', isCPU: false, human: true }, { name: 'CPU1', isCPU: true, human: false }, { name: 'CPU2', isCPU: true, human: false }, { name: 'CPU3', isCPU: true, human: false }, { name: 'CPU4', isCPU: true, human: false }], options: { seed: 1, rounds: 20, startChips: 10000000 }, commands: [{ playerId: 1, command: { type: 'bet', ante: 50, pairPlus: 0 } }, { playerId: 2, command: { type: 'bet', ante: 50, pairPlus: 0 } }, { playerId: 3, command: { type: 'bet', ante: 50, pairPlus: 0 } }, { playerId: 4, command: { type: 'bet', ante: 50, pairPlus: 0 } }, { playerId: 0, command: { type: 'bet', ante: 50, pairPlus: 0 } }, { playerId: 1, command: { type: 'play' } }, { playerId: 2, command: { type: 'fold' } }, { playerId: 3, command: { type: 'play' } }, { playerId: 4, command: { type: 'fold' } }, { playerId: 0, command: { type: 'fold' } }, { playerId: 1, command: { type: 'next' } }, { playerId: 2, command: { type: 'next' } }, { playerId: 3, command: { type: 'next' } }, { playerId: 4, command: { type: 'next' } }, { playerId: 0, command: { type: 'next' } }, { playerId: 1, command: { type: 'bet', ante: 50, pairPlus: 0 } }, { playerId: 2, command: { type: 'bet', ante: 50, pairPlus: 0 } }, { playerId: 3, command: { type: 'bet', ante: 50, pairPlus: 0 } }, { playerId: 4, command: { type: 'bet', ante: 50, pairPlus: 0 } }] } }, click: ['#resume', '[data-kind="ante"][data-chip="10"]'], expect: '#actions [data-act="bet"]', wait: 15000 }
    ],
    baccarat: [
        { scene: '5人：持ち点が多く、賭ける', name: 'bet', restart: true, store: { 'baccarat.save': { players: [{ name: 'あなた', isCPU: false, human: true }, { name: 'CPU1', isCPU: true, human: false }, { name: 'CPU2', isCPU: true, human: false }, { name: 'CPU3', isCPU: true, human: false }, { name: 'CPU4', isCPU: true, human: false }], options: { seed: 1, decks: 8, rounds: 20, commission: 'normal', startChips: 10000000 }, commands: [{ playerId: 1, command: { type: 'bet', bets: { player: 0, banker: 50, tie: 0, playerPair: 0, bankerPair: 0 } } }, { playerId: 2, command: { type: 'bet', bets: { player: 0, banker: 50, tie: 0, playerPair: 0, bankerPair: 0 } } }, { playerId: 3, command: { type: 'bet', bets: { player: 0, banker: 50, tie: 0, playerPair: 0, bankerPair: 0 } } }, { playerId: 4, command: { type: 'bet', bets: { player: 0, banker: 50, tie: 0, playerPair: 0, bankerPair: 0 } } }, { playerId: 0, command: { type: 'bet', bets: { player: 0, banker: 50, tie: 0, playerPair: 0, bankerPair: 0 } } }, { playerId: 1, command: { type: 'next' } }, { playerId: 2, command: { type: 'next' } }, { playerId: 3, command: { type: 'next' } }, { playerId: 4, command: { type: 'next' } }, { playerId: 0, command: { type: 'next' } }, { playerId: 1, command: { type: 'bet', bets: { player: 0, banker: 50, tie: 0, playerPair: 0, bankerPair: 0 } } }, { playerId: 2, command: { type: 'bet', bets: { player: 0, banker: 50, tie: 0, playerPair: 0, bankerPair: 0 } } }, { playerId: 3, command: { type: 'bet', bets: { player: 0, banker: 50, tie: 0, playerPair: 0, bankerPair: 0 } } }, { playerId: 4, command: { type: 'bet', bets: { player: 0, banker: 50, tie: 0, playerPair: 0, bankerPair: 0 } } }] } }, click: ['#resume', '[data-chip="10"]'], expect: '#actions [data-act="bet"]:not([disabled])', wait: 15000 }
    ],
    'thirty-one': [
        { scene: '4人：自分の番', name: 'four', restart: true, store: { 'thirty-one.save': { players: [{ name: 'あなた', isCPU: false }, { name: 'CPU1', isCPU: true }, { name: 'CPU2', isCPU: true }, { name: 'CPU3', isCPU: true }], options: { seed: 1 }, commands: [{ playerId: 0, command: { type: 'swap', hand: '9H', table: '9C' } }, { playerId: 1, command: { type: 'swap', hand: 'KD', table: 'JS' } }, { playerId: 2, command: { type: 'swap', hand: 'QC', table: 'KD' } }, { playerId: 3, command: { type: 'swap', hand: '9D', table: 'QC' } }, { playerId: 0, command: { type: 'swapAll' } }, { playerId: 1, command: { type: 'knock' } }, { playerId: 2, command: { type: 'swap', hand: 'AH', table: '9C' } }, { playerId: 3, command: { type: 'swap', hand: 'QD', table: 'TC' } }, { playerId: 0, command: { type: 'swap', hand: '9S', table: 'JD' } }, { playerId: 1, command: { type: 'swapAll' } }, { playerId: 2, command: { type: 'swap', hand: 'QS', table: 'KD' } }, { playerId: 3, command: { type: 'swap', hand: 'TS', table: 'AC' } }] } }, click: '#resume', expect: '#actions [data-act="knock"]:not([disabled])', wait: 15000 }
    ],
    'mr-jack-pocket': [
        { scene: '行動を選び、決定が押せる', name: 'confirm', restart: true, store: { 'mr-jack-pocket.save': { players: [{ name: 'あなた', isCPU: false, cpuLevel: 'normal' }, { name: 'CPU1', isCPU: true, cpuLevel: 'normal' }], options: { seed: 1 }, commands: [{ playerId: 1, command: { type: 'exchange', a: 3, b: 7 } }, { playerId: 0, command: { type: 'move', who: 'watson', steps: 1 } }, { playerId: 0, command: { type: 'joker', who: 'holmes', steps: 1 } }, { playerId: 1, command: { type: 'move', who: 'holmes', steps: 1 } }] } }, click: ['#resume', '#actions [data-action="alibi"]'], expect: '#actions [data-act="confirm"]:not([disabled])', wait: 15000 }
    ],
    'ricochet-robots': [
        { scene: '4人：手数を宣言する', name: 'declare', restart: true, store: { 'ricochet-robots.save': { mode: 'race', players: [{ name: 'あなた', isCPU: false }, { name: 'CPU1', isCPU: true }, { name: 'CPU2', isCPU: true }, { name: 'CPU3', isCPU: true }], level: 'easy', targets: 9, silver: false, seed: 1, commands: [], clock: 0 } }, click: '#resume-button', expect: '[data-action="declare"][data-count="20"]', wait: 15000 },
        { scene: '一人用', name: 'solo', restart: true, store: { 'ricochet-robots.save': { mode: 'solo', players: [{ name: 'あなた', isCPU: false }], level: 'easy', targets: 9, silver: false, seed: 1, commands: [], clock: 0 } }, click: '#resume-button', expect: '[data-action="reset"]', wait: 15000 }
    ],
    ingenious: [
        { scene: '4人：自分の番', name: 'four', restart: true, store: { 'ingenious.save': { players: [{ name: 'あなた', isCPU: false, cpuLevel: 'normal' }, { name: 'CPU1', isCPU: true, cpuLevel: 'normal' }, { name: 'CPU2', isCPU: true, cpuLevel: 'normal' }, { name: 'CPU3', isCPU: true, cpuLevel: 'normal' }], options: { seed: 1, startPlayer: 2, mode: 'standard' }, commands: [{ playerId: 2, command: { type: 'place', tile: ['purple', 'orange'], cells: [94, 93] } }, { playerId: 3, command: { type: 'place', tile: ['green', 'yellow'], cells: [30, 29] } }, { playerId: 0, command: { type: 'place', tile: ['red', 'orange'], cells: [15, 25] } }, { playerId: 1, command: { type: 'place', tile: ['yellow', 'green'], cells: [137, 148] } }, { playerId: 2, command: { type: 'place', tile: ['yellow', 'green'], cells: [126, 138] } }, { playerId: 3, command: { type: 'place', tile: ['purple', 'orange'], cells: [108, 107] } }, { playerId: 0, command: { type: 'place', tile: ['purple', 'yellow'], cells: [121, 133] } }, { playerId: 1, command: { type: 'place', tile: ['purple', 'orange'], cells: [64, 78] } }, { playerId: 2, command: { type: 'place', tile: ['purple', 'blue'], cells: [91, 90] } }, { playerId: 3, command: { type: 'place', tile: ['purple', 'blue'], cells: [105, 104] } }, { playerId: 0, command: { type: 'place', tile: ['purple', 'orange'], cells: [50, 63] } }, { playerId: 1, command: { type: 'place', tile: ['orange', 'yellow'], cells: [120, 132] } }, { playerId: 2, command: { type: 'place', tile: ['purple', 'orange'], cells: [106, 119] } }, { playerId: 3, command: { type: 'place', tile: ['green', 'green'], cells: [147, 157] } }] } }, click: '#resume', expect: '#act [data-act="place"]', wait: 15000 },
        { scene: '手札の取り替えを聞かれる', name: 'swap', restart: true, store: { 'ingenious.save': { players: [{ name: 'あなた', isCPU: false, cpuLevel: 'normal' }, { name: 'CPU1', isCPU: true, cpuLevel: 'normal' }, { name: 'CPU2', isCPU: true, cpuLevel: 'normal' }, { name: 'CPU3', isCPU: true, cpuLevel: 'normal' }], options: { seed: 1, startPlayer: 2, mode: 'standard' }, commands: [{ playerId: 2, command: { type: 'place', tile: ['purple', 'orange'], cells: [94, 93] } }, { playerId: 3, command: { type: 'place', tile: ['green', 'yellow'], cells: [30, 29] } }, { playerId: 0, command: { type: 'place', tile: ['red', 'orange'], cells: [15, 25] } }, { playerId: 1, command: { type: 'place', tile: ['yellow', 'green'], cells: [137, 148] } }, { playerId: 2, command: { type: 'place', tile: ['yellow', 'green'], cells: [126, 138] } }, { playerId: 3, command: { type: 'place', tile: ['purple', 'orange'], cells: [108, 107] } }, { playerId: 0, command: { type: 'place', tile: ['purple', 'yellow'], cells: [121, 133] } }, { playerId: 1, command: { type: 'place', tile: ['purple', 'orange'], cells: [64, 78] } }, { playerId: 2, command: { type: 'place', tile: ['purple', 'blue'], cells: [91, 90] } }, { playerId: 3, command: { type: 'place', tile: ['purple', 'blue'], cells: [105, 104] } }, { playerId: 0, command: { type: 'place', tile: ['purple', 'orange'], cells: [50, 63] } }, { playerId: 1, command: { type: 'place', tile: ['orange', 'yellow'], cells: [120, 132] } }, { playerId: 2, command: { type: 'place', tile: ['purple', 'orange'], cells: [106, 119] } }, { playerId: 3, command: { type: 'place', tile: ['green', 'green'], cells: [147, 157] } }, { playerId: 0, command: { type: 'place', tile: ['green', 'blue'], cells: [158, 166] } }, { playerId: 1, command: { type: 'place', tile: ['blue', 'yellow'], cells: [103, 116] } }, { playerId: 2, command: { type: 'place', tile: ['yellow', 'red'], cells: [143, 153] } }, { playerId: 3, command: { type: 'place', tile: ['red', 'blue'], cells: [154, 163] } }, { playerId: 0, command: { type: 'place', tile: ['yellow', 'red'], cells: [142, 152] } }, { playerId: 1, command: { type: 'place', tile: ['red', 'red'], cells: [162, 161] } }, { playerId: 2, command: { type: 'place', tile: ['red', 'blue'], cells: [145, 155] } }, { playerId: 3, command: { type: 'place', tile: ['purple', 'yellow'], cells: [8, 18] } }, { playerId: 0, command: { type: 'place', tile: ['red', 'blue'], cells: [135, 146] } }, { playerId: 1, command: { type: 'place', tile: ['green', 'green'], cells: [150, 159] } }, { playerId: 1, command: { type: 'swap' } }, { playerId: 2, command: { type: 'place', tile: ['purple', 'yellow'], cells: [118, 117] } }, { playerId: 3, command: { type: 'place', tile: ['yellow', 'orange'], cells: [36, 35] } }, { playerId: 0, command: { type: 'place', tile: ['yellow', 'red'], cells: [125, 124] } }, { playerId: 1, command: { type: 'place', tile: ['blue', 'orange'], cells: [88, 102] } }, { playerId: 1, command: { type: 'swap' } }, { playerId: 2, command: { type: 'place', tile: ['green', 'green'], cells: [151, 160] } }, { playerId: 3, command: { type: 'place', tile: ['purple', 'red'], cells: [122, 134] } }, { playerId: 0, command: { type: 'place', tile: ['blue', 'orange'], cells: [75, 74] } }, { playerId: 1, command: { type: 'place', tile: ['yellow', 'green'], cells: [127, 139] } }, { playerId: 1, command: { type: 'swap' } }, { playerId: 2, command: { type: 'place', tile: ['orange', 'orange'], cells: [77, 92] } }, { playerId: 2, command: { type: 'swap' } }, { playerId: 3, command: { type: 'place', tile: ['blue', 'blue'], cells: [62, 61] } }, { playerId: 0, command: { type: 'place', tile: ['purple', 'green'], cells: [128, 140] } }, { playerId: 1, command: { type: 'place', tile: ['purple', 'green'], cells: [130, 141] } }, { playerId: 1, command: { type: 'place', tile: ['yellow', 'blue'], cells: [115, 114] } }, { playerId: 2, command: { type: 'place', tile: ['purple', 'red'], cells: [110, 123] } }, { playerId: 2, command: { type: 'swap' } }, { playerId: 3, command: { type: 'place', tile: ['yellow', 'yellow'], cells: [41, 40] } }, { playerId: 3, command: { type: 'swap' } }, { playerId: 0, command: { type: 'place', tile: ['blue', 'orange'], cells: [48, 47] } }, { playerId: 1, command: { type: 'place', tile: ['blue', 'red'], cells: [113, 112] } }, { playerId: 2, command: { type: 'place', tile: ['blue', 'green'], cells: [60, 73] } }, { playerId: 3, command: { type: 'place', tile: ['orange', 'orange'], cells: [34, 46] } }, { playerId: 0, command: { type: 'place', tile: ['yellow', 'yellow'], cells: [10, 20] } }, { playerId: 1, command: { type: 'place', tile: ['yellow', 'blue'], cells: [37, 49] } }, { playerId: 2, command: { type: 'place', tile: ['yellow', 'purple'], cells: [52, 51] } }, { playerId: 2, command: { type: 'swap' } }, { playerId: 3, command: { type: 'place', tile: ['green', 'blue'], cells: [168, 167] } }, { playerId: 0, command: { type: 'place', tile: ['red', 'orange'], cells: [14, 23] } }, { playerId: 1, command: { type: 'place', tile: ['orange', 'green'], cells: [45, 57] } }, { playerId: 2, command: { type: 'place', tile: ['blue', 'blue'], cells: [156, 165] } }, { playerId: 3, command: { type: 'place', tile: ['red', 'purple'], cells: [95, 109] } }, { playerId: 0, command: { type: 'place', tile: ['yellow', 'purple'], cells: [28, 39] } }, { playerId: 1, command: { type: 'place', tile: ['purple', 'purple'], cells: [97, 111] } }, { playerId: 2, command: { type: 'place', tile: ['orange', 'orange'], cells: [59, 58] } }, { playerId: 2, command: { type: 'swap' } }, { playerId: 3, command: { type: 'place', tile: ['red', 'yellow'], cells: [16, 26] } }, { playerId: 0, command: { type: 'place', tile: ['green', 'blue'], cells: [72, 87] } }, { playerId: 1, command: { type: 'place', tile: ['yellow', 'blue'], cells: [17, 27] } }, { playerId: 1, command: { type: 'swap' } }, { playerId: 2, command: { type: 'place', tile: ['purple', 'purple'], cells: [82, 96] } }, { playerId: 3, command: { type: 'place', tile: ['blue', 'purple'], cells: [99, 98] } }, { playerId: 0, command: { type: 'place', tile: ['purple', 'purple'], cells: [68, 83] } }, { playerId: 0, command: { type: 'place', tile: ['green', 'yellow'], cells: [71, 86] } }, { playerId: 1, command: { type: 'place', tile: ['yellow', 'yellow'], cells: [54, 53] } }, { playerId: 1, command: { type: 'place', tile: ['orange', 'blue'], cells: [101, 100] } }, { playerId: 1, command: { type: 'swap' } }, { playerId: 2, command: { type: 'place', tile: ['blue', 'orange'], cells: [4, 13] } }, { playerId: 2, command: { type: 'place', tile: ['yellow', 'red'], cells: [67, 81] } }, { playerId: 3, command: { type: 'place', tile: ['orange', 'yellow'], cells: [22, 21] } }, { playerId: 0, command: { type: 'place', tile: ['red', 'orange'], cells: [6, 5] } }] } }, click: '#resume', expect: '#act [data-act="swap"]', wait: 15000 }
    ],
    'power-grid': [
        { scene: '2種類の資源の発電所を持ち、資源を買う番', name: 'hybrid-buy', restart: true, store: { 'power-grid.save': { players: [{ name: 'あなた', isCPU: false, cpuLevel: 'normal' }, { name: 'CPU1', isCPU: true, cpuLevel: 'normal' }], options: { seed: 1, map: 'germany', regions: ['yellow', 'green', 'blue'] }, commands: [{ playerId: 0, command: { type: 'choose', plant: 4, bid: 4 } }, { playerId: 1, command: { type: 'bid', amount: 5 } }, { playerId: 0, command: { type: 'bid', amount: 6 } }, { playerId: 1, command: { type: 'pass' } }, { playerId: 1, command: { type: 'choose', plant: 7, bid: 7 } }, { playerId: 0, command: { type: 'buy', coal: 2, oil: 0, garbage: 0, uranium: 0 } }, { playerId: 1, command: { type: 'buy', coal: 0, oil: 3, garbage: 0, uranium: 0 } }, { playerId: 0, command: { type: 'build', city: 'frankfurt_main' } }, { playerId: 0, command: { type: 'build', city: 'wiesbaden' } }, { playerId: 0, command: { type: 'done' } }, { playerId: 1, command: { type: 'build', city: 'halle' } }, { playerId: 1, command: { type: 'build', city: 'leipzig' } }, { playerId: 1, command: { type: 'done' } }, { playerId: 1, command: { type: 'choose', plant: 8, bid: 8 } }, { playerId: 0, command: { type: 'bid', amount: 9 } }, { playerId: 1, command: { type: 'bid', amount: 10 } }, { playerId: 0, command: { type: 'bid', amount: 11 } }, { playerId: 1, command: { type: 'bid', amount: 12 } }, { playerId: 0, command: { type: 'pass' } }, { playerId: 0, command: { type: 'choose', plant: 5, bid: 5 } }, { playerId: 0, command: { type: 'buy', coal: 4, oil: 0, garbage: 0, uranium: 0 } }, { playerId: 1, command: { type: 'buy', coal: 3, oil: 3, garbage: 0, uranium: 0 } }, { playerId: 0, command: { type: 'done' } }, { playerId: 1, command: { type: 'done' } }, { playerId: 1, command: { type: 'skip' } }, { playerId: 0, command: { type: 'choose', plant: 10, bid: 10 } }, { playerId: 0, command: { type: 'buy', coal: 5, oil: 1, garbage: 0, uranium: 0 } }, { playerId: 1, command: { type: 'buy', coal: 3, oil: 0, garbage: 0, uranium: 0 } }, { playerId: 0, command: { type: 'build', city: 'fulda' } }, { playerId: 0, command: { type: 'done' } }, { playerId: 1, command: { type: 'build', city: 'erfurt' } }, { playerId: 1, command: { type: 'done' } }, { playerId: 0, command: { type: 'choose', plant: 13, bid: 13 } }, { playerId: 1, command: { type: 'bid', amount: 14 } }, { playerId: 0, command: { type: 'bid', amount: 15 } }, { playerId: 1, command: { type: 'bid', amount: 16 } }, { playerId: 0, command: { type: 'pass' } }, { playerId: 0, command: { type: 'choose', plant: 11, bid: 11 } }, { playerId: 1, command: { type: 'buy', coal: 3, oil: 3, garbage: 0, uranium: 0 } }] } }, click: '#resume', expect: '#phase [data-act="buy"]', wait: 15000 }
    ],
    ra: [
        { scene: '5人：自分の番', name: 'turn', restart: true, store: { 'ra.save': tableSave(5, { seed: 9 }, [[3, 'draw'], [4, 'draw']]) }, click: '#resume', expect: 'body:has(#others > :nth-child(4)) #actions [data-act="draw"]', wait: 15000 },
        { scene: '神で取るタイルを選ぶ', name: 'god', restart: true, store: { 'ra.save': tableSave(5, { seed: 1072 }, [[0, 'draw'], [1, 'draw'], [2, 'draw'], [3, 'bid', { sun: 4 }], [4, 'bid', { sun: 5 }], [0, 'bid', { sun: 7 }], [1, 'pass'], [2, 'pass'], [3, 'draw'], [4, 'draw']]) }, click: ['#resume', '#actions [data-act=\'god\']', '#table .auction .tile[data-slot=\'0\']'], expect: '#actions [data-act="god-take"]:not([disabled])', wait: 15000 },
        { scene: '5人：競りで自分の番', name: 'bid', restart: true, store: { 'ra.save': tableSave(5, { seed: 3 }, [[4, 'draw']]) }, click: '#resume', expect: '#actions [data-act="pass"]', wait: 15000 }
    ],
    'modern-art': [
        { scene: '5人：出す絵を選ぶ', name: 'five', restart: true, store: { 'modern-art.save': tableSave(5, { seed: 9 }, [[3, 'play', { card: 51 }], [3, 'second', { card: 49 }], [3, 'price', { amount: 24 }], [4, 'buy'], [4, 'play', { card: 33 }], [0, 'bid', { amount: 9 }], [1, 'bid', { amount: 11 }], [2, 'bid', { amount: 5 }], [3, 'bid', { amount: 14 }], [4, 'bid', { amount: 4 }]]) }, click: '#resume', expect: 'body:has(#players > :nth-child(5)) #actions [data-act="play"]', wait: 15000 },
        { scene: '5人：公開競りで入札か降りるを選ぶ', name: 'open', restart: true, store: { 'modern-art.save': tableSave(5, { seed: 25 }, [[3, 'play', { card: 54 }], [4, 'bid', { amount: 1 }]]) }, click: '#resume', expect: '#actions [data-act="bid"] ~ [data-act="pass"]', wait: 15000 },
        { scene: '5人：指し値を決める', name: 'price', restart: true, store: { 'modern-art.save': tableSave(5, { seed: 162 }, [[0, 'play', { card: 66 }]]) }, click: '#resume', expect: '#actions [data-act="price"]', wait: 15000 },
        { scene: '5人：ダブルに絵を足すか選ぶ', name: 'double', restart: true, store: { 'modern-art.save': tableSave(5, { seed: 4 }, [[0, 'play', { card: 53 }]]) }, click: '#resume', expect: '#actions [data-act="no-second"]', wait: 15000 }
    ],
    patchwork: [
        { scene: 'パッチを置く途中', name: 'place', restart: true, store: { 'patchwork.save': { players: seats(2, 'CPU'), level: 'normal', seed: 4, commands: unpackSeats([[1, 'buy', { choice: 0, orient: 1, x: 0, y: 2 }], [0, 'buy', { choice: 2, orient: 7, x: 7, y: 0 }], [0, 'buy', { choice: 2, orient: 2, x: 7, y: 2 }], [1, 'advance'], [0, 'advance'], [1, 'buy', { choice: 1, orient: 0, x: 0, y: 5 }], [0, 'buy', { choice: 2, orient: 2, x: 6, y: 4 }], [1, 'advance']]) } }, click: ['#resume-button', '#play .card[data-choice=\'1\']'], expect: '#controls [data-action="rotate"]', wait: 15000 }
    ],
    'dune-imperium': [
        { scene: '4人：自分の番', name: 'four', restart: true, store: { 'dune-imperium.save': tableSave(4, { seed: 33, rules: 2 }, [[1, 'agent', { card: 2, space: 'hardy' }], [1, 'choose', { index: 4 }], [2, 'agent', { card: 4, space: 'stillsuits' }], [2, 'choose', { index: 2 }], [3, 'agent', { card: 0, space: 'carthag' }], [3, 'choose', { index: 3 }], [0, 'agent', { card: 1, space: 'arrakeen' }], [0, 'choose', { index: 3 }], [1, 'agent', { card: 3, space: 'contract' }], [2, 'agent', { card: 1, space: 'oratory' }], [3, 'plot', { index: 0 }], [3, 'agent', { card: 1, space: 'mentat' }]]) }, click: '#resume', expect: 'body:has(#players > :nth-child(3)) #actions [data-act="reveal"]', wait: 15000 }
    ],
    'ghost-stories': [
        { scene: '4人：自分の番', name: 'four', restart: true, store: { 'ghost-stories.save': { players: seats(4, 'CPU'), options: { seed: 17871, level: 'normal', rules: 2 }, commands: unpackSeats([[0, 'place', { slot: 1 }], [0, 'help', { slot: 1 }], [1, 'place', { slot: 9 }], [1, 'help', { slot: 9 }], [2, 'place', { slot: 0 }], [2, 'help', { slot: 0 }], [3, 'place', { slot: 9 }], [3, 'help', { slot: 9 }], [0, 'place', { slot: 0 }]]) } }, click: '#resume', expect: '#actions:not(.waiting)', wait: 15000 }
    ],
    jaipur: [
        { scene: '交換を選んでいる途中', name: 'swap', restart: true, store: { 'jaipur.save': tableSave(2, { seed: 7 }, [[0, 'exchange', { take: [3, 4], give: { camel: 2 } }], [1, 'sell', { good: 'spice', count: 1 }], [0, 'camels'], [1, 'exchange', { take: [2, 3], give: { camel: 1, leather: 1 } }], [0, 'exchange', { take: [0, 1], give: { camel: 2 } }], [1, 'take', { index: 2 }], [0, 'sell', { good: 'leather', count: 2 }], [1, 'sell', { good: 'diamond', count: 2 }]]) }, click: ['#resume', '#market [data-market=\'2\']', '#market [data-market=\'4\']', '#hand [data-hand=\'2\']', '#hand [data-hand=\'3\']'], expect: '#actions [data-act="go"]:not([disabled])', wait: 15000 }
    ],
    tichu: [
        { scene: '3枚の交換を選んだところ', name: 'exchange', restart: true, store: { 'tichu.save': tableSave(4, { seed: 1, target: 1000 }, [[1, 'grand', { call: false }], [2, 'grand', { call: false }], [3, 'grand', { call: false }], [0, 'grand', { call: false }], [1, 'exchange', { cards: [4, 38, 31] }], [2, 'exchange', { cards: [53, 24, 43] }], [3, 'exchange', { cards: [0, 55, 14] }]]) }, click: ['#resume', '#hand [data-card=\'13\']', '#hand [data-card=\'27\']', '#hand [data-card=\'15\']'], expect: '#actions [data-act="give"]:not([disabled])', wait: 15000 },
        { scene: '候補が出ている自分の番', name: 'candidates', restart: true, store: { 'tichu.save': tableSave(4, { seed: 103, target: 1000 }, [[1, 'grand', { call: false }], [2, 'grand', { call: false }], [3, 'grand', { call: false }], [0, 'grand', { call: false }], [1, 'exchange', { cards: [14, 12, 43] }], [2, 'exchange', { cards: [30, 25, 44] }], [3, 'exchange', { cards: [1, 55, 2] }], [0, 'exchange', { cards: [53, 50, 40] }], [3, 'play', { cards: [52], wish: 13 }]]) }, click: ['#resume', '#candidates .chip'], expect: '#actions [data-act="play"]:not([disabled])', wait: 15000 },
        { scene: '願いの数字を選ぶ窓', name: 'wish', restart: true, store: { 'tichu.save': tableSave(4, { seed: 2, target: 1000 }, [[1, 'grand', { call: false }], [2, 'grand', { call: false }], [3, 'grand', { call: false }], [0, 'grand', { call: false }], [1, 'exchange', { cards: [53, 12, 27] }], [2, 'exchange', { cards: [26, 51, 2] }], [3, 'exchange', { cards: [17, 24, 36] }], [0, 'exchange', { cards: [39, 55, 40] }]]) }, click: ['#resume', '#hand [data-card=\'52\']', '#actions [data-act=\'play\']'], expect: '#wish[open] [data-wish]', wait: 15000 },
        { scene: '竜の場を渡す相手を選ぶ', name: 'dragon', restart: true, store: { 'tichu.save': tableSave(4, { seed: 1853, target: 1000 }, [[1, 'grand', { call: false }], [2, 'grand', { call: false }], [3, 'grand', { call: false }], [0, 'grand', { call: false }], [1, 'exchange', { cards: [53, 12, 41] }], [2, 'exchange', { cards: [14, 55, 30] }], [3, 'tichu'], [3, 'exchange', { cards: [13, 42, 15] }], [0, 'exchange', { cards: [40, 11, 44] }], [2, 'play', { cards: [52], wish: 14 }], [3, 'play', { cards: [12] }], [0, 'play', { cards: [55] }], [1, 'pass'], [2, 'pass'], [3, 'pass']]) }, click: '#resume', expect: '#dragon[open] [data-to]', wait: 15000 }
    ],
    'old-maid': [
        { scene: '2人：手札13枚以上', name: 'many', restart: true, store: { 'old-maid.save': tableSave(2, { seed: 245, mode: 'baba', jokers: 1 }, [[1, 'arrange', { order: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], raised: null }]]) }, click: '#resume', expect: '#hand .card ~ .card ~ .card ~ .card ~ .card ~ .card ~ .card ~ .card ~ .card ~ .card ~ .card ~ .card ~ .card', wait: 15000 },
        { scene: '5人：引く番', name: 'five', restart: true, store: { 'old-maid.save': tableSave(5, { seed: 9, mode: 'baba', jokers: 1 }, [[0, 'arrange', { order: [4, 0, 1, 3, 2], raised: null }], [1, 'arrange', { order: [0, 1, 2, 3, 4], raised: null }], [3, 'arrange', { order: [0, 2, 3, 1], raised: null }], [4, 'arrange', { order: [0, 1, 2, 3, 4, 5, 6, 7], raised: null }], [2, 'draw', { index: 0 }], [2, 'arrange', { order: [4, 5, 7, 3, 2, 0, 6, 1], raised: null }], [3, 'draw', { index: 5 }], [3, 'arrange', { order: [0, 1, 2, 3, 4], raised: null }], [4, 'draw', { index: 4 }], [4, 'arrange', { order: [0, 1, 2, 3, 4, 5, 6, 7, 8], raised: null }]]) }, click: '#resume', expect: '#seats:has(> :nth-child(4)) ~ #stage #target-hand .card', wait: 15000 },
        { scene: '自分が引かれる番', name: 'target', restart: true, store: { 'old-maid.save': tableSave(4, { seed: 11726, mode: 'baba', jokers: 1 }, [[0, 'arrange', { order: [7, 4, 3, 0, 2, 5, 6, 1], raised: null }], [1, 'arrange', { order: [0], raised: null }], [2, 'arrange', { order: [0, 1, 2], raised: 1 }], [3, 'draw', { index: 1 }], [3, 'arrange', { order: [0, 1, 2, 3, 4, 5], raised: 5 }], [0, 'draw', { index: 0 }], [0, 'arrange', { order: [0, 1, 2, 3, 4, 5, 6], raised: null }], [1, 'draw', { index: 5 }]]) }, run: STOP_DRAW, click: '#resume', expect: '#me.target ~ #actions [data-act="shuffle"]', wait: 15000 }
    ],
    'ticket-to-ride': [
        { scene: '色の支払いを選ぶ', name: 'pay', restart: true, store: { 'ticket-to-ride.save': tableSave(3, { seed: 1, level: 'normal' }, [[0, 'keep', { tickets: [10, 29] }], [1, 'keep', { tickets: [13, 12] }], [2, 'keep', { tickets: [6, 24] }]]) }, click: ['#resume', '#hint'], expect: '#actions .pay ~ .pay', wait: 15000 }
    ],
    concordia: [
        { scene: '5人：自分の番', name: 'five', restart: true, store: { 'concordia.save': tableSave(5, { seed: 230 }, [[0, 'play', { card: 4, trades: [{ good: 'food', amount: -1 }, { good: 'tool', amount: 1 }] }], [1, 'play', { card: 12, buys: [{ slot: 0, wild: [] }] }], [2, 'play', { card: 16, province: 'mauretania' }], [3, 'play', { card: 25, trades: [{ good: 'food', amount: -1 }, { good: 'tool', amount: 1 }] }], [4, 'play', { card: 34, copy: 2, province: 'lybia' }], [0, 'play', { card: 6, copy: 3, trades: [{ good: 'brick', amount: 2 }] }], [1, 'play', { card: 13, copy: 2, province: 'britannia' }], [2, 'play', { card: 20, copy: 3, trades: [{ good: 'food', amount: -1 }, { good: 'brick', amount: 2 }] }], [3, 'play', { card: 23, cash: true }], [4, 'play', { card: 29 }], [4, 'move', { colonist: 8, road: 14 }], [4, 'build', { city: 'colonia' }], [4, 'finish']]) }, click: '#resume', expect: 'body:has(#players > :nth-child(5)) #hand .hcard', wait: 15000 },
        { scene: '5人：全員の前の札の名前が長い', name: 'long-names', restart: true, store: { 'concordia.save': { players: [{ name: 'あなた', isCPU: false, cpuLevel: 'normal' }, { name: 'CPU1', isCPU: true, cpuLevel: 'normal' }, { name: 'CPU2', isCPU: true, cpuLevel: 'normal' }, { name: 'CPU3', isCPU: true, cpuLevel: 'normal' }, { name: 'CPU4', isCPU: true, cpuLevel: 'normal' }], options: { seed: 6 }, commands: [{ playerId: 0, command: { type: 'play', card: 1 } }, { playerId: 0, command: { type: 'move', colonist: 0, road: 16 } }, { playerId: 0, command: { type: 'build', city: 'aquileia' } }, { playerId: 0, command: { type: 'finish' } }, { playerId: 1, command: { type: 'play', card: 13, copy: 0 } }, { playerId: 1, command: { type: 'move', colonist: 3, road: 64 } }, { playerId: 1, command: { type: 'build', city: 'dyrrhachium' } }, { playerId: 1, command: { type: 'finish' } }, { playerId: 2, command: { type: 'play', card: 20, copy: 0 } }, { playerId: 2, command: { type: 'move', colonist: 5, road: 52 } }, { playerId: 2, command: { type: 'build', city: 'valentia' } }, { playerId: 2, command: { type: 'finish' } }, { playerId: 3, command: { type: 'play', card: 22 } }, { playerId: 3, command: { type: 'move', colonist: 7, road: 61 } }, { playerId: 3, command: { type: 'build', city: 'leptis' } }, { playerId: 3, command: { type: 'finish' } }, { playerId: 4, command: { type: 'play', card: 34, copy: 3 } }, { playerId: 4, command: { type: 'move', colonist: 9, road: 63 } }, { playerId: 4, command: { type: 'build', city: 'syracusae' } }, { playerId: 4, command: { type: 'finish' } }, { playerId: 0, command: { type: 'play', card: 6, copy: 3 } }, { playerId: 0, command: { type: 'move', colonist: 1, road: 54 } }, { playerId: 0, command: { type: 'finish' } }, { playerId: 1, command: { type: 'play', card: 8 } }, { playerId: 1, command: { type: 'move', colonist: 2, road: 13 } }, { playerId: 1, command: { type: 'build', city: 'novaria' } }, { playerId: 1, command: { type: 'finish' } }, { playerId: 2, command: { type: 'play', card: 15 } }, { playerId: 2, command: { type: 'move', colonist: 4, road: 21 } }, { playerId: 2, command: { type: 'build', city: 'sirmium' } }, { playerId: 2, command: { type: 'finish' } }, { playerId: 3, command: { type: 'play', card: 27, copy: 2 } }, { playerId: 3, command: { type: 'move', colonist: 6, road: 14 } }, { playerId: 3, command: { type: 'build', city: 'colonia' } }, { playerId: 3, command: { type: 'finish' } }, { playerId: 4, command: { type: 'play', card: 29 } }, { playerId: 4, command: { type: 'move', colonist: 8, road: 18 } }, { playerId: 4, command: { type: 'build', city: 'novaria' } }, { playerId: 4, command: { type: 'finish' } }, { playerId: 0, command: { type: 'play', card: 2, province: 'hellas' } }, { playerId: 1, command: { type: 'play', card: 9, province: 'hispania' } }, { playerId: 2, command: { type: 'play', card: 16, province: 'syria' } }, { playerId: 3, command: { type: 'play', card: 23, province: 'lybia' } }, { playerId: 4, command: { type: 'play', card: 30, province: 'italia' } }] } }, click: '#resume', expect: 'body:has(#players > :nth-child(5)) #hand .hcard', wait: 15000 }
    ],
    'cockroach-poker': [
        { scene: '6人：札と相手を選んで、宣言する', name: 'claim', restart: true, store: { 'cockroach-poker.save': tableSave(6, { seed: 28, startPlayer: 2 }, [[2, 'give', { card: 'bat', target: 1, claim: 'bat' }], [1, 'peek'], [1, 'pass', { target: 0, claim: 'spider' }], [0, 'answer', { truth: true }], [0, 'give', { card: 'cockroach', target: 3, claim: 'bat' }], [3, 'peek'], [3, 'pass', { target: 1, claim: 'cockroach' }], [1, 'peek'], [1, 'pass', { target: 4, claim: 'scorpion' }], [4, 'peek'], [4, 'pass', { target: 2, claim: 'cockroach' }], [2, 'peek'], [2, 'pass', { target: 5, claim: 'cockroach' }], [5, 'answer', { truth: true }], [2, 'give', { card: 'bat', target: 0, claim: 'bat' }], [0, 'peek'], [0, 'pass', { target: 3, claim: 'cockroach' }], [3, 'answer', { truth: false }], [0, 'give', { card: 'cockroach', target: 2, claim: 'stinkbug' }], [2, 'answer', { truth: false }]]) }, click: ['#resume', '#my-hand [data-kind=\'cockroach\']', '#opponents [data-player=\'1\']'], expect: '#opponents[data-count="5"] ~ #actions .claim:not([disabled])', wait: 15000 },
        { scene: '6人：渡されて答える', name: 'answer', restart: true, store: { 'cockroach-poker.save': tableSave(6, { seed: 5, startPlayer: 4 }, [[4, 'give', { card: 'stinkbug', target: 1, claim: 'rat' }], [1, 'answer', { truth: false }], [4, 'give', { card: 'spider', target: 3, claim: 'bat' }], [3, 'peek'], [3, 'pass', { target: 5, claim: 'frog' }], [5, 'peek'], [5, 'pass', { target: 1, claim: 'spider' }], [1, 'peek'], [1, 'pass', { target: 0, claim: 'spider' }], [0, 'peek'], [0, 'pass', { target: 2, claim: 'scorpion' }], [2, 'answer', { truth: true }], [2, 'give', { card: 'stinkbug', target: 4, claim: 'scorpion' }], [4, 'peek'], [4, 'pass', { target: 5, claim: 'spider' }], [5, 'peek'], [5, 'pass', { target: 3, claim: 'bat' }], [3, 'answer', { truth: true }], [3, 'give', { card: 'spider', target: 2, claim: 'spider' }], [2, 'peek'], [2, 'pass', { target: 0, claim: 'rat' }]]) }, click: '#resume', expect: '#opponents[data-count="5"] ~ #actions [data-answer="peek"]', wait: 15000 }
    ],
    'liars-dice': [
        { scene: '5人：開けて数える', name: 'reveal', restart: true, store: { 'liars-dice.save': tableSave(5, { seed: 12, wild: true }, [[1, 'bid', { count: 7, face: 4 }], [2, 'bid', { count: 7, face: 5 }], [3, 'bid', { count: 7, face: 6 }], [4, 'bid', { count: 8, face: 2 }]]) }, click: ['#resume', '#actions [data-act=\'doubt\']'], expect: '#reveal:not([hidden]) .rv-next:not([hidden])', wait: 15000 },
        { scene: '5人：ぴったりありで宣言する番', name: 'spot', restart: true, store: { 'liars-dice.save': tableSave(5, { seed: 12, wild: true, spot: true }, [[1, 'bid', { count: 7, face: 4 }], [2, 'bid', { count: 7, face: 5 }], [3, 'bid', { count: 7, face: 6 }], [4, 'bid', { count: 8, face: 2 }]]) }, click: '#resume', expect: '#actions [data-act="spot"]', wait: 15000 },
        { scene: '5人：結果の窓', name: 'result', restart: true, store: { 'liars-dice.save': tableSave(5, { seed: 486, wild: true }, [[2, 'bid', { count: 7, face: 6 }], [3, 'doubt'], [3, 'bid', { count: 7, face: 5 }], [4, 'bid', { count: 7, face: 6 }], [0, 'doubt'], [0, 'bid', { count: 6, face: 2 }], [1, 'bid', { count: 6, face: 3 }], [2, 'bid', { count: 6, face: 5 }], [3, 'bid', { count: 7, face: 2 }], [4, 'bid', { count: 7, face: 3 }], [0, 'bid', { count: 7, face: 4 }], [1, 'bid', { count: 7, face: 5 }], [2, 'bid', { count: 7, face: 6 }], [3, 'bid', { count: 8, face: 3 }], [4, 'doubt'], [4, 'bid', { count: 7, face: 4 }], [0, 'bid', { count: 7, face: 5 }], [1, 'bid', { count: 8, face: 3 }], [2, 'bid', { count: 9, face: 3 }], [3, 'doubt'], [3, 'bid', { count: 7, face: 6 }], [4, 'bid', { count: 8, face: 4 }], [0, 'doubt'], [0, 'bid', { count: 6, face: 5 }], [1, 'bid', { count: 6, face: 6 }], [2, 'bid', { count: 7, face: 3 }], [3, 'bid', { count: 7, face: 4 }], [4, 'bid', { count: 8, face: 2 }], [0, 'bid', { count: 8, face: 3 }], [1, 'bid', { count: 9, face: 3 }], [2, 'doubt'], [2, 'bid', { count: 5, face: 6 }], [3, 'bid', { count: 6, face: 2 }], [4, 'bid', { count: 6, face: 3 }], [0, 'bid', { count: 6, face: 4 }], [1, 'bid', { count: 7, face: 4 }], [2, 'bid', { count: 7, face: 5 }], [3, 'bid', { count: 8, face: 3 }], [4, 'doubt'], [3, 'bid', { count: 5, face: 4 }], [4, 'bid', { count: 5, face: 5 }], [0, 'bid', { count: 6, face: 4 }], [1, 'bid', { count: 6, face: 5 }], [2, 'bid', { count: 6, face: 6 }], [3, 'bid', { count: 7, face: 4 }], [4, 'bid', { count: 8, face: 2 }], [0, 'doubt'], [4, 'bid', { count: 4, face: 2 }], [0, 'bid', { count: 4, face: 4 }], [1, 'bid', { count: 4, face: 6 }], [2, 'bid', { count: 5, face: 2 }], [3, 'bid', { count: 5, face: 4 }], [4, 'bid', { count: 5, face: 5 }], [0, 'bid', { count: 6, face: 4 }], [1, 'doubt'], [0, 'bid', { count: 5, face: 4 }], [1, 'bid', { count: 5, face: 5 }], [2, 'bid', { count: 6, face: 4 }], [3, 'doubt'], [3, 'bid', { count: 4, face: 5 }], [4, 'bid', { count: 4, face: 6 }], [0, 'bid', { count: 5, face: 2 }], [1, 'bid', { count: 5, face: 3 }], [2, 'bid', { count: 5, face: 5 }], [3, 'bid', { count: 6, face: 5 }], [4, 'doubt'], [4, 'bid', { count: 4, face: 2 }], [0, 'bid', { count: 4, face: 5 }], [1, 'bid', { count: 5, face: 5 }], [2, 'bid', { count: 6, face: 4 }], [3, 'doubt'], [2, 'bid', { count: 5, face: 4 }], [3, 'doubt'], [4, 'bid', { count: 4, face: 6 }], [0, 'bid', { count: 5, face: 2 }], [1, 'doubt'], [1, 'bid', { count: 4, face: 6 }], [2, 'bid', { count: 5, face: 4 }], [4, 'bid', { count: 5, face: 5 }], [0, 'doubt'], [0, 'bid', { count: 3, face: 6 }], [1, 'bid', { count: 4, face: 3 }], [2, 'doubt'], [2, 'bid', { count: 2, face: 2 }], [4, 'bid', { count: 2, face: 3 }], [0, 'bid', { count: 2, face: 4 }], [1, 'bid', { count: 2, face: 5 }], [2, 'bid', { count: 3, face: 2 }], [4, 'bid', { count: 3, face: 3 }], [0, 'bid', { count: 3, face: 4 }], [1, 'bid', { count: 3, face: 5 }], [2, 'doubt'], [2, 'bid', { count: 2, face: 4 }], [4, 'doubt'], [4, 'bid', { count: 2, face: 6 }], [0, 'bid', { count: 3, face: 6 }], [1, 'bid', { count: 4, face: 4 }], [2, 'doubt'], [4, 'bid', { count: 2, face: 6 }], [0, 'bid', { count: 3, face: 6 }], [1, 'bid', { count: 4, face: 6 }], [4, 'doubt'], [0, 'bid', { count: 1, face: 3 }], [1, 'bid', { count: 1, face: 4 }]]) }, click: ['#resume', '#actions [data-act=\'doubt\']', '#reveal .rv-next'], expect: '#result[open] #again', wait: 15000 }
    ],
    bohnanza: [
        { scene: '3人：植える畑を選ぶ', name: 'plant', restart: true, store: { 'bohnanza.save': tableSave(3, { seed: 294 }, [[1, 'plant', { field: 0 }], [1, 'plant', { field: 0 }], [1, 'offer', { to: 0, give: { faceUp: [0], hand: [] }, want: { faceUp: [], types: { wax: 1 } } }], [0, 'respond', { accept: false, hand: [] }], [1, 'offer', { to: 0, give: { faceUp: [0], hand: [] }, want: { faceUp: [], types: { } } }], [0, 'respond', { accept: true, hand: [] }], [1, 'offer', { to: 0, give: { faceUp: [0], hand: [] }, want: { faceUp: [], types: { wax: 1 } } }], [0, 'respond', { accept: false, hand: [] }], [1, 'offer', { to: 0, give: { faceUp: [0], hand: [] }, want: { faceUp: [], types: { } } }], [0, 'respond', { accept: true, hand: [] }], [1, 'endTrade'], [0, 'plantPending', { index: 0, field: 0 }], [0, 'plantPending', { index: 0, field: 1 }], [2, 'plant', { field: 0 }], [2, 'plant', { field: 1 }], [2, 'offer', { to: 0, give: { faceUp: [0], hand: [] }, want: { faceUp: [], types: { coffee: 1 } } }], [0, 'respond', { accept: true, hand: [1] }], [2, 'endTrade'], [0, 'plantPending', { index: 0, field: 2 }], [2, 'plantPending', { index: 0, field: 0 }], [2, 'plantPending', { index: 0, field: 1 }]]) }, click: '#resume', expect: '#fields:has(.field.can) ~ #actions [data-act="next"][disabled]', wait: 15000 },
        { scene: '5人：自分の番', name: 'turn', restart: true, store: { 'bohnanza.save': tableSave(5, { seed: 5 }, [[0, 'plant', { field: 0 }], [0, 'next'], [1, 'pass'], [2, 'pass'], [3, 'pass'], [4, 'pass']]) }, click: '#resume', expect: '#players:has(> :nth-child(4)) ~ #actions [data-act="end-trade"]', wait: 15000 },
        { scene: '5人：取引の窓', name: 'propose', restart: true, store: { 'bohnanza.save': tableSave(5, { seed: 5 }, [[0, 'plant', { field: 0 }], [0, 'next'], [1, 'pass'], [2, 'pass'], [3, 'pass'], [4, 'pass']]) }, click: ['#resume', '#actions [data-act=\'propose\']'], expect: '#decide[open] [data-act="send"]', wait: 15000 }
    ],
    citadels: [
        { scene: '7人：役割を選ぶ', name: 'draft', restart: true, store: { 'citadels.save': tableSave(7, { seed: 14, crown: 3 }, [[3, 'pick', { character: 'architect' }], [4, 'pick', { character: 'king' }], [5, 'pick', { character: 'assassin' }], [6, 'pick', { character: 'merchant' }], [0, 'pick', { character: 'thief' }], [1, 'pick', { character: 'warlord' }], [2, 'pick', { character: 'magician' }], [5, 'assassinate', { character: 'merchant' }], [5, 'gold'], [5, 'build', { card: 40 }], [5, 'end'], [0, 'steal', { character: 'king' }], [0, 'gold'], [0, 'build', { card: 13 }], [0, 'end'], [2, 'gold'], [2, 'build', { card: 49 }], [2, 'end'], [4, 'gold'], [4, 'build', { card: 30 }], [4, 'end'], [3, 'gold'], [3, 'build', { card: 7 }], [3, 'end'], [1, 'gold'], [1, 'build', { card: 38 }], [1, 'end'], [4, 'pick', { character: 'architect' }], [5, 'pick', { character: 'thief' }], [6, 'pick', { character: 'assassin' }]]) }, click: ['#resume', '#stage [data-character=\'king\']'], expect: '#opponents[data-count="6"] ~ #actions [data-act="pick"]', wait: 15000 },
        { scene: '6人：札を選んで建てる', name: 'build', restart: true, store: { 'citadels.save': tableSave(6, { seed: 95, crown: 3 }, [[3, 'pick', { character: 'architect' }], [4, 'pick', { character: 'assassin' }], [5, 'pick', { character: 'king' }], [0, 'pick', { character: 'merchant' }], [1, 'pick', { character: 'warlord' }], [2, 'pick', { character: 'magician' }], [4, 'assassinate', { character: 'king' }], [4, 'gold'], [4, 'build', { card: 47 }], [4, 'end'], [2, 'gold'], [2, 'build', { card: 39 }], [2, 'end'], [0, 'gold'], [0, 'build', { card: 55 }], [0, 'end'], [3, 'gold'], [3, 'build', { card: 8 }], [3, 'end'], [1, 'gold'], [1, 'build', { card: 36 }], [1, 'end'], [5, 'pick', { character: 'architect' }], [0, 'pick', { character: 'assassin' }], [1, 'pick', { character: 'king' }], [2, 'pick', { character: 'thief' }], [3, 'pick', { character: 'warlord' }], [4, 'pick', { character: 'magician' }], [0, 'assassinate', { character: 'king' }], [0, 'gold']]) }, click: ['#resume', '#hand [data-card=\'49\']'], expect: '#actions [data-act="build"]', wait: 15000 },
        { scene: '6人：残す札を選ぶ窓', name: 'keep', restart: true, store: { 'citadels.save': tableSave(6, { seed: 356, crown: 2 }, [[2, 'pick', { character: 'architect' }], [3, 'pick', { character: 'assassin' }], [4, 'pick', { character: 'king' }], [5, 'pick', { character: 'merchant' }], [0, 'pick', { character: 'thief' }], [1, 'pick', { character: 'magician' }], [3, 'assassinate', { character: 'king' }], [3, 'gold'], [3, 'end'], [0, 'steal', { character: 'merchant' }], [0, 'gold'], [0, 'build', { card: 32 }], [0, 'end'], [1, 'gold'], [1, 'build', { card: 39 }], [1, 'end'], [5, 'gold'], [5, 'build', { card: 49 }], [5, 'end'], [2, 'gold'], [2, 'build', { card: 20 }], [2, 'build', { card: 27 }], [2, 'end'], [4, 'pick', { character: 'architect' }], [5, 'pick', { character: 'thief' }], [0, 'pick', { character: 'assassin' }], [1, 'pick', { character: 'king' }], [2, 'pick', { character: 'bishop' }], [3, 'pick', { character: 'magician' }], [0, 'assassinate', { character: 'king' }], [0, 'gold'], [0, 'build', { card: 57 }], [0, 'lab', { card: 33 }], [0, 'end'], [5, 'steal', { character: 'magician' }], [5, 'gold'], [5, 'build', { card: 16 }], [5, 'end'], [3, 'redraw', { cards: [65] }], [3, 'gold'], [3, 'end'], [2, 'gold'], [2, 'build', { card: 12 }], [2, 'income'], [2, 'end'], [4, 'gold'], [4, 'build', { card: 38 }], [4, 'end'], [1, 'pick', { character: 'architect' }], [2, 'pick', { character: 'bishop' }], [3, 'pick', { character: 'thief' }], [4, 'pick', { character: 'merchant' }], [5, 'pick', { character: 'warlord' }], [0, 'pick', { character: 'assassin' }], [0, 'assassinate', { character: 'bishop' }], [0, 'draw']]) }, click: '#resume', expect: '#choose[open] [data-keep]', wait: 15000 },
        { scene: '6人：壊す地区を選ぶ窓', name: 'destroy', restart: true, store: { 'citadels.save': tableSave(6, { seed: 294, crown: 4 }, [[4, 'pick', { character: 'architect' }], [5, 'pick', { character: 'assassin' }], [0, 'pick', { character: 'merchant' }], [1, 'pick', { character: 'king' }], [2, 'pick', { character: 'thief' }], [3, 'pick', { character: 'magician' }], [5, 'assassinate', { character: 'king' }], [5, 'gold'], [5, 'build', { card: 17 }], [5, 'end'], [2, 'steal', { character: 'merchant' }], [2, 'gold'], [2, 'build', { card: 54 }], [2, 'end'], [3, 'gold'], [3, 'build', { card: 39 }], [3, 'end'], [0, 'gold'], [0, 'build', { card: 50 }], [0, 'end'], [4, 'gold'], [4, 'build', { card: 40 }], [4, 'end'], [1, 'pick', { character: 'architect' }], [2, 'pick', { character: 'assassin' }], [3, 'pick', { character: 'merchant' }], [4, 'pick', { character: 'thief' }], [5, 'pick', { character: 'king' }], [0, 'pick', { character: 'warlord' }], [2, 'assassinate', { character: 'merchant' }], [2, 'gold'], [2, 'build', { card: 36 }], [2, 'end'], [4, 'steal', { character: 'architect' }], [4, 'gold'], [4, 'end'], [5, 'gold'], [5, 'build', { card: 47 }], [5, 'end'], [1, 'gold'], [1, 'build', { card: 23 }], [1, 'end']]) }, click: ['#resume', '#actions [data-act=\'ability\']'], expect: '#choose[open] [data-destroy]', wait: 15000 }
    ],
    coup: [
        { scene: '4人：ブロックする役を選ぶ', name: 'block', restart: true, store: { 'coup.save': coupSave(4, {"seed":5,"startPlayer":2}, [[2,"action",{"action":"steal","target":0}],[0,"allow"],[1,"allow"],[3,"allow"]]) }, click: '#resume', expect: '#opponents[data-count="3"] ~ #actions [data-answer="block"]', wait: 15000 },
        { scene: '4人：失う札を選ぶ', name: 'lose', restart: true, store: { 'coup.save': coupSave(4, {"seed":39,"startPlayer":0}, [[0,"action",{"action":"tax","target":null}],[1,"allow"],[2,"allow"],[3,"allow"],[1,"action",{"action":"steal","target":0}],[0,"allow"],[2,"allow"],[3,"allow"],[0,"block",{"role":"captain"}],[1,"challenge"]]) }, click: '#resume', expect: '#me .card.pick', wait: 15000 },
        { scene: '4人：交換で残す札を選ぶ', name: 'exchange', restart: true, store: { 'coup.save': coupSave(4, {"seed":7,"startPlayer":0}, [[0,"action",{"action":"exchange","target":null}],[1,"allow"],[2,"allow"],[3,"allow"]]) }, click: '#resume', expect: '#exchange[open] [data-index]', wait: 15000 },
        { scene: '6人：コインが多く、行動を選ぶ', name: 'six-action', restart: true, store: { 'coup.save': coupSave(6, {"seed":2,"startPlayer":4}, [[4,"action",{"action":"tax","target":null}],[0,"allow"],[1,"allow"],[2,"allow"],[3,"allow"],[5,"allow"],[5,"action",{"action":"income","target":null}],[0,"action",{"action":"steal","target":4}],[1,"allow"],[2,"allow"],[3,"allow"],[4,"allow"],[5,"allow"],[4,"allow"],[1,"action",{"action":"steal","target":4}],[0,"allow"],[2,"allow"],[3,"allow"],[4,"allow"],[5,"allow"],[4,"allow"],[2,"action",{"action":"tax","target":null}],[0,"allow"],[1,"allow"],[3,"allow"],[4,"allow"],[5,"allow"],[3,"action",{"action":"tax","target":null}],[0,"allow"],[1,"allow"],[2,"allow"],[4,"allow"],[5,"allow"],[4,"action",{"action":"income","target":null}],[5,"action",{"action":"assassinate","target":2}],[0,"allow"],[1,"allow"],[2,"allow"],[3,"allow"],[4,"allow"],[2,"allow"],[2,"lose",{"role":"duke"}],[0,"action",{"action":"tax","target":null}],[1,"allow"],[2,"allow"],[3,"allow"],[4,"allow"],[5,"allow"],[1,"action",{"action":"steal","target":3}],[0,"allow"],[2,"allow"],[3,"allow"],[4,"allow"],[5,"allow"],[3,"block",{"role":"captain"}],[0,"allow"],[1,"allow"],[2,"allow"],[4,"allow"],[5,"allow"],[2,"action",{"action":"tax","target":null}],[0,"allow"],[1,"allow"],[3,"allow"],[4,"allow"],[5,"allow"],[3,"action",{"action":"tax","target":null}],[0,"allow"],[1,"allow"],[2,"allow"],[4,"allow"],[5,"allow"],[4,"action",{"action":"income","target":null}],[5,"action",{"action":"tax","target":null}],[0,"allow"],[1,"allow"],[2,"allow"],[3,"allow"],[4,"allow"]]) }, click: '#resume', expect: '#opponents[data-count="5"] ~ #actions [data-action="coup"]:not([disabled])', wait: 15000 },
        { scene: '6人：チャレンジするか聞かれる', name: 'six-challenge', restart: true, store: { 'coup.save': coupSave(6, {"seed":1,"startPlayer":3}, [[3,"action",{"action":"steal","target":0}]]) }, click: '#resume', expect: '#opponents[data-count="5"] ~ #actions [data-answer="challenge"]', wait: 15000 }
    ],
    'burgle-bros': [
        { scene: '4人：自分の番', name: 'four', restart: true, store: { 'burgle-bros.save': { players: seats(4, 'CPU'), options: { seed: 2 }, commands: unpack(BURGLE_FOUR) } }, click: '#resume' },
        { scene: '4人：お知らせが出たところ', name: 'four-news', click: '[data-act="pass"]', expect: '.news.show', wait: 15000 }
    ],
    'lords-of-waterdeep': [
        { scene: '自分の番が飛ばされたところ', name: 'skip', restart: true, store: { 'lords-of-waterdeep.save': { players: seats(5, 'CPU ', { cpuLevel: 'normal' }), options: {"seed":6}, commands: unpack(WATERDEEP_SKIP) } }, click: '#resume', expect: '#toast.show', wait: 15000 }
    ],
    'spirit-island': [
        { scene: '使える力がなく、ほかの精霊を待つ', name: 'idle', restart: true, store: { 'spirit-island.save': spiritSave(SPIRIT_SAVES.idle) }, click: '#resume' },
        { scene: '4人：遅い力を使う', name: 'four', restart: true, store: { 'spirit-island.save': spiritSave(SPIRIT_SAVES.four) }, click: '#resume' }
    ],
    'star-realms': starScenes(),
    'forbidden-desert': [
        ...desertScenes(),
        { scene: '5人：ふつうの手番', name: 'five-turn', restart: true, store: { 'forbidden-desert.save': fiveSave() }, click: '#resume' },
        { scene: '5人：航海士が動かす先を選ぶ', name: 'five-cells', click: ['#actions [data-act="power"]', '#sheet-buttons button:nth-child(1)'], expect: '#pick-cancel' },
        { scene: '航海士の役割の詳細', name: 'role', restart: true, store: { 'forbidden-desert.save': desertSave(1, []) }, click: ['#resume', '#team [data-seat="0"]'] },
        { scene: '遊び方：役割', name: 'help-roles', restart: true, click: ['#open-help-title', '#sheet .help-tabs-tab:nth-child(3)'] }
    ],
    'pokemon-card-game': [
        { scene: 'シャクヤ：サイドを選ぶ', name: 'peony', restart: true, store: { 'pokemon-card-game:cpu-game': POKE_PEONY }, click: '#resume-cpu', expect: 'dialog[open] [data-option="0"]', wait: 15000, tap: 'dialog[open] .btn' },
        { scene: 'シャクヤ：3枚選んだところ', name: 'peony-picked', click: ['dialog[open] [data-option="0"]', 'dialog[open] [data-option="1"]', 'dialog[open] [data-option="2"]'], tap: 'dialog[open] .btn' },
        { scene: 'ベンチ5匹でワザを選ぶ', name: 'bench-attack', restart: true, store: { 'pokemon-card-game:cpu-game': { name: 'あなた', decks: [deckOf([['M-P-022', 3], ['M1L-092', 3], ['M1L-027', 3], ['M1L-026', 2], ['SV5K-056', 2], ['SV5K-057', 2], ['SV9-079', 1], ['SV6a-089', 1], ['M-P-007', 4], ['M-P-144', 3], ['MC-711', 3], ['M-P-085', 4], ['M1L-082', 4], ['M-P-069', 4], ['M2a-216', 3], ['SV-P-244', 3], ['M2-102', 2], ['SV5M-064', 1], ['SV8-138', 2], ['basic-fighting-energy', 8], ['M3-080', 2]]), deckOf([['SV6-079', 4], ['SV6-080', 4], ['SV6-120', 3], ['SV6-107', 2], ['SV8a-001', 2], ['SV5K-056', 1], ['SV5K-057', 1], ['M2-014', 1], ['SV6a-089', 1], ['M3-114', 1], ['M-P-007', 4], ['M-P-144', 3], ['SV-P-191', 2], ['M3-115', 1], ['MC-711', 1], ['SV-P-244', 4], ['M-P-085', 4], ['M2a-216', 4], ['MC-644', 4], ['SV-P-266', 2], ['SV5a-053', 1], ['SV6-100', 1], ['M1L-063', 1], ['basic-psychic-energy', 3], ['basic-fire-energy', 3], ['basic-darkness-energy', 2]])], seed: 1, rules: 8, level: 'easy', commands: [{ playerId: 0, type: 'answer', answer: [1] }, { playerId: 0, type: 'answer', answer: [0] }, { playerId: 0, type: 'answer', answer: [0, 1] }, { playerId: 1, type: 'answer', answer: [0] }, { playerId: 1, type: 'answer', answer: [0] }, { playerId: 1, type: 'playTrainer', uid: 'c94' }, { playerId: 1, type: 'answer', answer: [1, 2] }, { playerId: 1, type: 'playTrainer', uid: 'c92' }, { playerId: 1, type: 'answer', answer: [1, 2] }, { playerId: 1, type: 'playBasic', uid: 'c72' }, { playerId: 1, type: 'endTurn' }, { playerId: 0, type: 'playTrainer', uid: 'c42' }, { playerId: 0, type: 'answer', answer: [1, 2] }, { playerId: 0, type: 'answer', answer: [4] }, { playerId: 0, type: 'playTrainer', uid: 'c31' }, { playerId: 0, type: 'answer', answer: [5] }, { playerId: 0, type: 'endTurn' }, { playerId: 1, type: 'endTurn' }, { playerId: 0, type: 'evolve', uid: 'c4', target: 'c3' }, { playerId: 0, type: 'evolve', uid: 'c15', target: 'c12' }, { playerId: 0, type: 'useAbility', target: 'c12' }, { playerId: 0, type: 'answer', answer: [0] }, { playerId: 0, type: 'endTurn' }, { playerId: 1, type: 'evolve', uid: 'c77', target: 'c76' }, { playerId: 1, type: 'endTurn' }, { playerId: 0, type: 'attachEnergy', uid: 'c54', target: 'c17' }, { playerId: 0, type: 'playTrainer', uid: 'c37' }, { playerId: 0, type: 'playBasic', uid: 'c7' }, { playerId: 0, type: 'endTurn' }, { playerId: 1, type: 'playTrainer', uid: 'c88' }, { playerId: 1, type: 'answer', answer: [0] }, { playerId: 1, type: 'answer', answer: [0] }, { playerId: 1, type: 'answer', answer: [0] }, { playerId: 1, type: 'answer', answer: [2] }, { playerId: 1, type: 'attachEnergy', uid: 'c115', target: 'c62' }, { playerId: 1, type: 'endTurn' }, { playerId: 0, type: 'attachEnergy', uid: 'c51', target: 'c3' }, { playerId: 0, type: 'endTurn' }, { playerId: 1, type: 'attachEnergy', uid: 'c113', target: 'c64' }, { playerId: 1, type: 'playTrainer', uid: 'c81' }, { playerId: 1, type: 'endTurn' }, { playerId: 0, type: 'endTurn' }, { playerId: 1, type: 'playTrainer', uid: 'c87' }, { playerId: 1, type: 'answer', answer: [0] }, { playerId: 1, type: 'playTrainer', uid: 'c102' }, { playerId: 1, type: 'answer', answer: [3, 5] }, { playerId: 1, type: 'answer', answer: [0] }, { playerId: 1, type: 'endTurn' }, { playerId: 0, type: 'attack', index: 0 }, { playerId: 1, type: 'answer', answer: [1] }, { playerId: 1, type: 'playTrainer', uid: 'c107' }, { playerId: 1, type: 'attack', index: 0 }, { playerId: 0, type: 'attack', index: 0 }, { playerId: 1, type: 'answer', answer: [2] }, { playerId: 1, type: 'evolve', uid: 'c65', target: 'c63' }, { playerId: 1, type: 'playTrainer', uid: 'c100' }, { playerId: 1, type: 'answer', answer: [1, 4] }, { playerId: 1, type: 'answer', answer: [2] }, { playerId: 1, type: 'endTurn' }, { playerId: 0, type: 'playTrainer', uid: 'c27' }, { playerId: 0, type: 'attachEnergy', uid: 'c55', target: 'c3' }, { playerId: 0, type: 'playTrainer', uid: 'c36' }, { playerId: 0, type: 'attack', index: 1 }, { playerId: 1, type: 'answer', answer: [0] }, { playerId: 1, type: 'attack', index: 0 }, { playerId: 0, type: 'playBasic', uid: 'c8' }, { playerId: 0, type: 'attachEnergy', uid: 'c52', target: 'c7' }, { playerId: 0, type: 'playTrainer', uid: 'c43' }, { playerId: 0, type: 'answer', answer: [0] }, { playerId: 0, type: 'attack', index: 0 }, { playerId: 1, type: 'answer', answer: [1] }, { playerId: 1, type: 'attachEnergy', uid: 'c116', target: 'c76' }, { playerId: 1, type: 'playTrainer', uid: 'c104' }, { playerId: 1, type: 'useAbility', target: 'c76' }, { playerId: 1, type: 'endTurn' }, { playerId: 0, type: 'playBasic', uid: 'c13' }] } }, run: PRESS_BY_CLICK, click: ['#resume-cpu', '#my-side .slot-active [data-pokemon]'], expect: '#detail[open] [data-use-attack]', wait: 15000 },
        { scene: '入れ替える相手を選ぶ', name: 'switch', restart: true, store: { 'pokemon-card-game:cpu-game': { name: 'あなた', decks: [deckOf([['M-P-022', 3], ['M1L-092', 3], ['M1L-027', 3], ['M1L-026', 2], ['SV5K-056', 2], ['SV5K-057', 2], ['SV9-079', 1], ['SV6a-089', 1], ['M-P-007', 4], ['M-P-144', 3], ['MC-711', 3], ['M-P-085', 4], ['M1L-082', 4], ['M-P-069', 4], ['M2a-216', 3], ['SV-P-244', 3], ['M2-102', 2], ['SV5M-064', 1], ['SV8-138', 2], ['basic-fighting-energy', 8], ['M3-080', 2]]), deckOf([['SV6-079', 4], ['SV6-080', 4], ['SV6-120', 3], ['SV6-107', 2], ['SV8a-001', 2], ['SV5K-056', 1], ['SV5K-057', 1], ['M2-014', 1], ['SV6a-089', 1], ['M3-114', 1], ['M-P-007', 4], ['M-P-144', 3], ['SV-P-191', 2], ['M3-115', 1], ['MC-711', 1], ['SV-P-244', 4], ['M-P-085', 4], ['M2a-216', 4], ['MC-644', 4], ['SV-P-266', 2], ['SV5a-053', 1], ['SV6-100', 1], ['M1L-063', 1], ['basic-psychic-energy', 3], ['basic-fire-energy', 3], ['basic-darkness-energy', 2]])], seed: 1, rules: 8, level: 'easy', commands: [{ playerId: 0, type: 'answer', answer: [1] }, { playerId: 0, type: 'answer', answer: [0] }, { playerId: 0, type: 'answer', answer: [0, 1] }, { playerId: 1, type: 'answer', answer: [0] }, { playerId: 1, type: 'answer', answer: [0] }, { playerId: 1, type: 'playTrainer', uid: 'c94' }, { playerId: 1, type: 'answer', answer: [1, 2] }, { playerId: 1, type: 'playTrainer', uid: 'c92' }, { playerId: 1, type: 'answer', answer: [1, 2] }, { playerId: 1, type: 'playBasic', uid: 'c72' }, { playerId: 1, type: 'endTurn' }, { playerId: 0, type: 'playTrainer', uid: 'c42' }, { playerId: 0, type: 'answer', answer: [1, 2] }, { playerId: 0, type: 'answer', answer: [4] }, { playerId: 0, type: 'playTrainer', uid: 'c31' }, { playerId: 0, type: 'answer', answer: [5] }, { playerId: 0, type: 'endTurn' }, { playerId: 1, type: 'endTurn' }, { playerId: 0, type: 'evolve', uid: 'c4', target: 'c3' }, { playerId: 0, type: 'evolve', uid: 'c15', target: 'c12' }, { playerId: 0, type: 'useAbility', target: 'c12' }] } }, click: '#resume-cpu', expect: '#game-screen .slot.target [data-pokemon]', wait: 15000 },
        { scene: 'デッキを組む', name: 'deck-edit', restart: true, click: ['#open-decks', '#deck-list [data-copy]'], expect: '#deck-cards > li', wait: 15000 }
    ],
    speed: [
        { scene: '4人：タイトル', name: 'teams-title', click: '#players-select [data-teams="on"]' },
        { scene: '4人：開始の数秒後', name: 'teams-play', click: '#start', expect: '#center [data-pile] .card:not(.under)', wait: 15000, tap: SPEED_TARGETS },
        { scene: '4人：味方の札を選んだところ', name: 'teams-choose', run: SPEED_CHOOSE, click: [], expect: '#partner-tableau .slot.selected', tap: SPEED_TARGETS },
        { scene: '4人：結果の窓', name: 'teams-result', run: SPEED_FINISH, click: [], expect: '#result-dialog[open]', wait: 10000, tap: '#result-dialog button' }
    ],
    chess: [...tsumeScenes(), ...turningScenes('chess')],
    shogi: [...tsumeScenes(), ...turningScenes('shogi')],
    'union-arena': [
        unionScene('盤：アクティブ・レスト・レイド・BP の増減', 'board', 'board'),
        unionScene('札の説明：大きい絵', 'zoom', 'board', ['#table .hand [data-uid]', '#message .detail']),
        // hold は、出た演出（#reveal）を消さずに撮る。名前が reveal- で始まると、絵を待たずに撮る
        unionScene('相手が札を出した大きい表示', 'reveal-enter', 'enter', [], { hold: '#reveal', wait: 20000 }),
        unionScene('相手がイベントを使った大きい表示', 'reveal-event', 'event', [], { hold: '#reveal', wait: 20000 }),
        unionScene('相手のトリガーの大きい表示', 'reveal-trigger', 'trigger', ['#table .hand .card.back', '#actions .btn.primary'], { hold: '#reveal', wait: 20000 }),
        unionMotion('登場して飛んでいる途中', 'motion-enter', 'play', '#table .hand [data-uid="16"]', 1),
        unionMotion('出してすぐ移動：場の札が動いている途中', 'motion-move', 'move', '#table .line.energy [data-uid="11"]', 0),
        unionMotion('移動の途中に手札を押して描き直す', 'motion-move-tap', 'move', '#table .line.energy [data-uid="11"]', 0, '#table .hand [data-uid]'),
        ...[1, 2].flatMap((deck) => [2, 6, 10, 14, 17].map((nth) => unionList(deck, nth))),
        { scene: 'ブロックする札を選ぶ', name: 'block', restart: true, store: { 'union-arena.save': { players: [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }], options: { seed: 1, first: 0, rules: 2, deckIds: ['hunter', 'geass'], cpuLevel: 'easy' }, commands: [{ seat: 0, command: { type: 'answer', choice: 1, redraw: false } }, { seat: 1, command: { type: 'answer', choice: 2, redraw: false } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'play', uid: 11, zone: 'energy' } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'next' } }, { seat: 1, command: { type: 'extraDraw' } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'play', uid: 56, zone: 'energy' } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'next' } }, { seat: 0, command: { type: 'extraDraw' } }, { seat: 0, command: { type: 'move', uids: [11] } }, { seat: 0, command: { type: 'play', uid: 34, zone: 'energy' } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'next' } }, { seat: 1, command: { type: 'extraDraw' } }, { seat: 1, command: { type: 'move', uids: [56] } }, { seat: 1, command: { type: 'play', uid: 58, zone: 'energy' } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'attack', uid: 56 } }, { seat: 0, command: { type: 'answer', choice: 3 } }, { seat: 1, command: { type: 'answer', choice: 4, picks: [101] } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'answer', choice: 5, picks: [60] } }, { seat: 0, command: { type: 'extraDraw' } }, { seat: 0, command: { type: 'move', uids: [34] } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'attack', uid: 11 } }, { seat: 1, command: { type: 'answer', choice: 6 } }, { seat: 0, command: { type: 'answer', choice: 7, picks: [108] } }, { seat: 1, command: { type: 'answer', choice: 8, use: false } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'answer', choice: 9, picks: [50] } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'move', uids: [58] } }, { seat: 1, command: { type: 'play', uid: 88, zone: 'energy' } }, { seat: 1, command: { type: 'play', uid: 63, zone: 'energy' } }, { seat: 1, command: { type: 'answer', choice: 10, bottom: false } }, { seat: 1, command: { type: 'activate', uid: 58 } }, { seat: 1, command: { type: 'play', uid: 51, zone: 'energy' } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'attack', uid: 56 } }], level: 'easy' } }, click: ['#resume', '#table [data-uid="11"]'], expect: '#table:has(.band .ellipsis) .line.front .card.picked', wait: 15000 },
        { scene: '効果の対象を選ぶ', name: 'target', restart: true, store: { 'union-arena.save': { players: [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }], options: { seed: 1, first: 0, rules: 2, deckIds: ['hunter', 'geass'], cpuLevel: 'easy' }, commands: [{ seat: 0, command: { type: 'answer', choice: 1, redraw: false } }, { seat: 1, command: { type: 'answer', choice: 2, redraw: false } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'play', uid: 11, zone: 'energy' } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'next' } }, { seat: 1, command: { type: 'extraDraw' } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'play', uid: 56, zone: 'energy' } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'next' } }, { seat: 0, command: { type: 'extraDraw' } }, { seat: 0, command: { type: 'move', uids: [11] } }, { seat: 0, command: { type: 'play', uid: 34, zone: 'energy' } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'next' } }, { seat: 1, command: { type: 'extraDraw' } }, { seat: 1, command: { type: 'move', uids: [56] } }, { seat: 1, command: { type: 'play', uid: 58, zone: 'energy' } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'attack', uid: 56 } }, { seat: 0, command: { type: 'answer', choice: 3 } }, { seat: 1, command: { type: 'answer', choice: 4, picks: [101] } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'answer', choice: 5, picks: [60] } }, { seat: 0, command: { type: 'extraDraw' } }, { seat: 0, command: { type: 'move', uids: [34] } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'attack', uid: 11 } }, { seat: 1, command: { type: 'answer', choice: 6 } }, { seat: 0, command: { type: 'answer', choice: 7, picks: [108] } }, { seat: 1, command: { type: 'answer', choice: 8, use: false } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'answer', choice: 9, picks: [50] } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'move', uids: [58] } }, { seat: 1, command: { type: 'play', uid: 88, zone: 'energy' } }, { seat: 1, command: { type: 'play', uid: 63, zone: 'energy' } }, { seat: 1, command: { type: 'answer', choice: 10, bottom: false } }, { seat: 1, command: { type: 'activate', uid: 58 } }, { seat: 1, command: { type: 'play', uid: 51, zone: 'energy' } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'attack', uid: 56 } }, { seat: 0, command: { type: 'answer', choice: 11, uid: 11 } }, { seat: 1, command: { type: 'next' } }, { seat: 0, command: { type: 'extraDraw' } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'attack', uid: 34 } }, { seat: 1, command: { type: 'answer', choice: 12, uid: 56 } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'answer', choice: 13, picks: [4, 48] } }, { seat: 1, command: { type: 'move', uids: [51] } }, { seat: 1, command: { type: 'play', uid: 57, zone: 'energy' } }, { seat: 1, command: { type: 'play', uid: 78, zone: 'energy' } }, { seat: 1, command: { type: 'play', uid: 93, zone: 'energy', replace: 88 } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'next' } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'attack', uid: 34 } }, { seat: 1, command: { type: 'answer', choice: 14, uid: 51 } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'answer', choice: 15, picks: [44] } }, { seat: 1, command: { type: 'extraDraw' } }, { seat: 1, command: { type: 'move', uids: [63, 57, 78] } }, { seat: 1, command: { type: 'play', uid: 53, zone: 'front', replace: 63 } }, { seat: 1, command: { type: 'play', uid: 59, zone: 'front', replace: 57 } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'attack', uid: 51 } }, { seat: 0, command: { type: 'answer', choice: 16 } }, { seat: 1, command: { type: 'answer', choice: 17, picks: [102] } }, { seat: 1, command: { type: 'attack', uid: 78 } }, { seat: 0, command: { type: 'answer', choice: 18 } }, { seat: 1, command: { type: 'answer', choice: 19, picks: [103] } }, { seat: 0, command: { type: 'answer', choice: 20, use: true } }], level: 'easy' } }, click: ['#resume', '#table [data-uid="51"]'], expect: '#table .card.picked.can', wait: 15000 },
        { scene: '手札が多く、外す札を選ぶ', name: 'discard', restart: true, store: { 'union-arena.save': { players: [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }], options: { seed: 1, first: 0, rules: 2, deckIds: ['hunter', 'geass'], cpuLevel: 'easy' }, commands: [{ seat: 0, command: { type: 'answer', choice: 1, redraw: false } }, { seat: 1, command: { type: 'answer', choice: 2, redraw: false } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'play', uid: 11, zone: 'energy' } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'next' } }, { seat: 1, command: { type: 'extraDraw' } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'play', uid: 56, zone: 'energy' } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'next' } }, { seat: 0, command: { type: 'extraDraw' } }, { seat: 0, command: { type: 'move', uids: [11] } }, { seat: 0, command: { type: 'play', uid: 34, zone: 'energy' } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'next' } }, { seat: 1, command: { type: 'extraDraw' } }, { seat: 1, command: { type: 'move', uids: [56] } }, { seat: 1, command: { type: 'play', uid: 58, zone: 'energy' } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'attack', uid: 56 } }, { seat: 0, command: { type: 'answer', choice: 3 } }, { seat: 1, command: { type: 'answer', choice: 4, picks: [101] } }, { seat: 1, command: { type: 'next' } }, { seat: 1, command: { type: 'answer', choice: 5, picks: [60] } }, { seat: 0, command: { type: 'extraDraw' } }, { seat: 0, command: { type: 'move', uids: [34] } }, { seat: 0, command: { type: 'next' } }, { seat: 0, command: { type: 'attack', uid: 11 } }, { seat: 1, command: { type: 'answer', choice: 6 } }, { seat: 0, command: { type: 'answer', choice: 7, picks: [108] } }, { seat: 1, command: { type: 'answer', choice: 8, use: false } }, { seat: 0, command: { type: 'next' } }], level: 'easy' } }, click: ['#resume', '#table .hand [data-uid="30"]'], expect: '#table .hand:has(.card:nth-child(9)) .card.picked', wait: 15000 }
    ],
    'loop-land': [
        // 何も操作しないと、盤の端に沿って回り、自分の線に当たって終わる
        { scene: '始めた直後', name: 'count', click: '#start' },
        { scene: '一時停止', name: 'pause', click: '#pause' },
        { scene: 'やられた結果', name: 'result', click: ['#resume-game', '#result-title'], wait: 90000 },
        { scene: '1分たった盤（続きから）', name: 'middle', click: '#resume', restart: true, store: { get 'loop-land.save'() { return loopLandMiddle(); } } },
        { scene: '3分勝負を選んだタイトル', name: 'timed', click: '[data-mode="timed"]', restart: true }
    ],
    'vobaca-break': [
        { scene: 'デッキの一覧（空）', name: 'deck-list', click: '#deck-button' },
        { scene: 'デッキを組む', name: 'deck-edit', click: '[data-act="preset"]' },
        { scene: '枚数が多いとき', name: 'deck-over', click: '[data-act="add"]' },
        { scene: '札の説明', name: 'deck-info', click: '[data-act="info"]' },
        { scene: '内訳', name: 'deck-breakdown', click: ['[data-act="over-close"]', '[data-act="breakdown"]'] },
        { scene: 'デッキの一覧（1つ）', name: 'deck-list-one', click: ['[data-act="over-close"]', '.dk-foot [data-act="back"]'] },
        { scene: '組んだあとのタイトル', name: 'deck-title', click: '[data-act="close"]' },
        vobacaScene('盤：稲荷崎と青葉城西', 'board-inarizaki', 'board'),
        vobacaScene('札の説明：稲荷崎', 'zoom-inarizaki', 'board', vobacaZoom('inarizaki'), { run: VOBACA_SHOW_ZOOM }),
        vobacaScene('盤：青葉城西と稲荷崎', 'board-seijoh', 'boardRev'),
        vobacaScene('札の説明：青葉城西', 'zoom-seijoh', 'boardRev', vobacaZoom('seijoh'), { run: VOBACA_SHOW_ZOOM }),
        vobacaScene('スキルの費用に手札を選ぶ', 'choose-cost', 'cost', ['#table .hand [data-tap="card"]:not(.dim)']),
        vobacaScene('選ぶ：イベントを手札に戻す', 'choose-recall', 'recall', ['#table .hand [data-tap="look"]']),
        vobacaScene('選ぶ：山札の下へ置く', 'choose-bottom', 'bottom', ['#table .hand [data-tap="card"]']),
        vobacaScene('選ぶ：どちらかの効果', 'choose-option', 'option'),
        vobacaScene('選ぶ：ガッツを払うか', 'choose-pay', 'pay'),
        vobacaScene('選ぶ：公開するか', 'choose-reveal', 'reveal'),
        vobacaScene('選ぶ：ドロップから手札に加える', 'choose-recover', 'recover', ['#table .hand [data-tap="look"]']),
        vobacaScene('選ぶ：1枚引くか', 'choose-draw', 'draw'),
        vobacaScene('選ぶ：手札をドロップ', 'choose-drop', 'drop', ['#table .hand [data-tap="card"]:not(.dim)']),
        vobacaScene('盤：手札が増えると捨てる帯', 'board-tax', 'tax'),
        vobacaScene('手札：絵のない単品と絵のある札', 'hand-mixed', 'mixed'),
        // hold は、出た演出（#reveal）を消さずに撮る。名前が reveal- で始まると、絵を待たずに撮る
        vobacaScene('相手が単品を出した大きい表示', 'reveal-booster', 'boosterPlay', [], { hold: '#reveal', wait: 20000 }),
        { scene: 'デッキを組む：青葉城西の単品', name: 'deck-booster', restart: true, click: ['#deck-button', '[data-act="preset"][data-key="seijoh"]'], scroll: '.dk-tile[data-no="HV-P01-034"]' },
        vobacaHelp('遊び方の札の一覧：稲荷崎', 'help-inarizaki', 3),
        vobacaHelp('遊び方の札の一覧：青葉城西', 'help-seijoh', 4),
        { scene: '手札がいちばん多い番', name: 'hand-many', restart: true, store: { 'vobaca-break.save': { players: [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }], options: { seed: 1433, deckA: 'seijoh', deckB: 'inarizaki', rules: 2 }, commands: [{ playerId: 1, command: { type: 'mulligan', cards: [] } }, { playerId: 0, command: { type: 'mulligan', cards: [] } }, { playerId: 1, command: { type: 'enter', cards: [28] } }, { playerId: 0, command: { type: 'enter', cards: [38] } }, { playerId: 0, command: { type: 'next' } }, { playerId: 1, command: { type: 'enter', cards: [32] } }, { playerId: 0, command: { type: 'enter', cards: [38] } }, { playerId: 0, command: { type: 'event', card: 49 } }, { playerId: 0, command: { type: 'choose', pick: true } }, { playerId: 0, command: { type: 'next' } }, { playerId: 1, command: { type: 'enter', cards: [29] } }], level: 'easy' } }, click: '#resume', expect: '#table .hand [data-tap="card"]:nth-child(10)', wait: 15000 },
        { scene: 'ロストの確かめ', name: 'lost-confirm', restart: true, store: { 'vobaca-break.save': { players: [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }], options: { seed: 1433, deckA: 'seijoh', deckB: 'inarizaki', rules: 2 }, commands: [{ playerId: 1, command: { type: 'mulligan', cards: [] } }, { playerId: 0, command: { type: 'mulligan', cards: [] } }, { playerId: 1, command: { type: 'enter', cards: [28] } }, { playerId: 0, command: { type: 'enter', cards: [38] } }, { playerId: 0, command: { type: 'next' } }, { playerId: 1, command: { type: 'enter', cards: [32] } }, { playerId: 0, command: { type: 'enter', cards: [38] } }, { playerId: 0, command: { type: 'event', card: 49 } }, { playerId: 0, command: { type: 'choose', pick: true } }, { playerId: 0, command: { type: 'next' } }, { playerId: 1, command: { type: 'enter', cards: [29] } }], level: 'easy' } }, click: ['#resume', '[data-tap="giveup"]'], expect: '[data-tap="keep"]', wait: 15000 }
    ],
    'pokemon-battle': [
        { scene: 'ジムめぐりの一覧', name: 'gym', click: '#open-gym' },
        { scene: 'ジムめぐり：相手の紹介', name: 'gym-foe', click: '[data-gym]' },
        { scene: 'ジムめぐり：対戦', name: 'gym-battle', click: '#foe-start' },
        { scene: '対戦：ポケモンを選んだ直後', name: 'select', click: '.unit.own' },
        { scene: 'タイトル：進み具合あり', name: 'title-progress', click: [], restart: true, store: { 'pokemon-battle.gym': { g1: 7, g2: 7, g3: 3 }, 'pokemon-battle.factory-best': 12, 'pokemon-battle.puzzle': [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] } },
        { scene: '記録', name: 'record', click: '#open-record', restart: true, store: { 'pokemon-battle.gym-teams': { g1: OLD_RULES_TEAM } } },
        { scene: '記録：勝った編成', name: 'record-team', click: '.record-team summary' },
        { scene: '記録：編成を使う前の確かめ', name: 'record-use', click: '[data-use]' },
        { scene: '記録：ファクトリーの手持ち', name: 'record-factory', click: ['#open-record', '#record-body h3:last-of-type ~ details summary'], restart: true, scroll: '#record-body h3:last-of-type', store: { 'pokemon-battle.factory-best': 8, 'pokemon-battle.factory-longest': { v: 1, streak: 8, team: OLD_RULES_TEAM, foe: { n: 9, theme: '竜と大地', ids: ['garchomp', 'tyranitar', 'dragonite', 'rhyperior', 'milotic', 'scizor'] } } } },
        { scene: '記録：全部取った相手', name: 'record-done', click: ['#open-record', '.record-done summary'], restart: true, store: { 'pokemon-battle.gym-rule-wins': { v: 1, done: ['g1'] }, 'pokemon-battle.gym-bind-wins': { v: 1, done: ['g1'] } } },
        { scene: 'ジムの相手で試す：結果', name: 'gym-trial', click: ['#open-gym', '[data-gym]', '#foe-trial', '#trial-run', '#trial-result .trial-mark'], restart: true, wait: 60000 },
        { scene: '編成', name: 'team', click: '#open-team', restart: true },
        { scene: '編成：1匹を直す', name: 'team-slot', click: '#slots button' },
        { scene: '編成：戦術ルール', name: 'team-rules', click: [], scroll: '#sheet-body .rules' },
        { scene: 'ファクトリー：入口', name: 'factory', click: '#open-factory', restart: true },
        { scene: 'ファクトリー：借りる', name: 'factory-draft', click: '[data-do="new"]' },
        { scene: 'ファクトリー：次の相手', name: 'factory-ready', click: ['[data-pick="0"]', '[data-pick="1"]', '[data-pick="2"]', '[data-pick="3"]', '[data-pick="4"]', '[data-pick="5"]', '[data-do="draft"]'] },
        { scene: 'ファクトリー：並べ替えたあと', name: 'factory-order', click: ['#factory-body .tb-cell[data-pos="0"]', '#factory-body .tb-cell[data-pos="5"]'] },
        { scene: 'ファクトリー：対戦', name: 'factory-battle', click: '[data-do="battle"]' },
        { scene: '編成を試す：始める前', name: 'trial-setup', click: ['#open-team', '#team-trial'], restart: true },
        { scene: '編成を試す：結果', name: 'trial', click: ['#trial-run', '#trial-setup [data-control]:not([disabled])', '#trial-run', '#trial-result .trial-mark'], wait: 60000 },
        { scene: 'ルールのヒント', name: 'trial-advice', click: ['#open-team', '#team-trial', '[data-advice="run"]', '#trial-advice .trial-advice'], wait: 120000, restart: true, store: { 'pokemon-battle.team': OLD_RULES_TEAM } },
        { scene: '詰め問題：一覧', name: 'puzzle', click: '#open-puzzle', restart: true },
        { scene: '詰め問題：盤', name: 'puzzle-board', click: '[data-puzzle="1"]' },
        // 2手詰め（1手詰めを5問解くと開く）
        { scene: '2手詰め：一覧', name: 'puzzle2', click: '#open-puzzle', restart: true, scroll: '[data-puzzle="101"]', store: { 'pokemon-battle.puzzle': [1, 2, 3, 4, 5] } },
        { scene: '2手詰め：盤', name: 'puzzle2-board', click: '[data-puzzle="101"]' },
        { scene: '2手詰め：相手の動く順とルール', name: 'puzzle2-foe', click: '.cell[data-cx="3"][data-cy="4"]' },
        { scene: '2手詰め：相手の返しのあと', name: 'puzzle2-second', click: ['.cell[data-cx="2"][data-cy="7"]', '.cell[data-cx="3"][data-cy="9"]', '[data-act="wait"]', '.cell[data-cx="5"][data-cy="6"]', '.cell[data-cx="6"][data-cy="6"]', '[data-act="wait"]', '#turn .phase.mine'], wait: 30000 },
        // 前の場面の途中の対戦が残っているので、開始は2回押す（1回目は押し間違いの確かめ）。最後の .rv-chart は、調べ終わるのを待つため
        { scene: 'ふり返り：一覧', name: 'review', click: ['#start', '#start', '#auto', '#open-review', '.rv-chart'], restart: true, wait: 240000 },
        { scene: 'ふり返り：盤', name: 'review-scene', click: '[data-review="0"]', wait: 20000 },
        // 「つよい」に自動で負ける。最後は、分かれ目の1行が入るのを待つため（枠を押しても何も起きない）
        { scene: '負けた結果：分かれ目', name: 'lost', click: ['#start', '#result-turn:has(.rv-turning)'], restart: true, wait: 240000, store: { 'pokemon-battle.settings': { level: 'strong', auto: true } } },
        { scene: '負けた結果：分かれ目の場面', name: 'lost-scene', click: '.rv-turning', wait: 20000 },
        { scene: 'おまかせ勝ち：ジムの一覧', name: 'rule-list', click: '#open-gym', restart: true, store: { 'pokemon-battle.gym-rule-wins': { v: 1, done: ['g2'] }, 'pokemon-battle.settings': { level: 'normal', auto: true } } },
        { scene: 'おまかせ勝ち：対戦中の印', name: 'rule-battle', click: ['[data-gym]', '#foe-start'] },
        // ジム1に AUTO で勝つのを待つ（印の文を押しても何も起きない。まれに負けると、この場面は撮れない）
        { scene: 'おまかせ勝ち：結果', name: 'rule-result', click: '.rule-mark.got', wait: 240000 },
        { scene: 'しばり勝ち：ジムの一覧', name: 'bind-list', click: '#open-gym', restart: true, store: { 'pokemon-battle.gym-rule-wins': { v: 1, done: ['g1', 'g2'] }, 'pokemon-battle.gym-bind-wins': { v: 1, done: ['g1', 'g3'] } } },
        { scene: 'しばり勝ち：相手の紹介', name: 'bind-foe', click: '[data-gym="g2"]' },
        { scene: 'しばり勝ち：紹介から開いた編成', name: 'bind-team', click: '#foe-team' },
        // 今の編成と違うと分かるように、しばりで勝った編成は並びを逆にしておく。控えは、それを入れたあとに開く
        { scene: '相手の紹介：勝った編成を呼べる', name: 'foe-teams', click: ['#open-gym', '[data-gym="g1"]'], restart: true, store: { 'pokemon-battle.gym-teams': { g1: OLD_RULES_TEAM }, 'pokemon-battle.gym-bind-teams': { g1: [...OLD_RULES_TEAM].reverse() }, 'pokemon-battle.team-stash': { v: 1, slots: [OLD_RULES_TEAM, null, null] }, 'pokemon-battle.team': OLD_RULES_TEAM } },
        { scene: '相手の紹介：しばりで勝った編成を入れたあと', name: 'foe-used', click: ['#foe-body [data-kind="bind"]', '#sheet-buttons [data-i="0"]', '#foe-body .bind-status'] },
        { scene: '編成の控え', name: 'stash', click: ['#open-team', '#team-stash'], restart: true },
        { scene: '編成の控え：入れ替えたあと', name: 'stash-swap', click: '#sheet-body [data-stash="swap"]' },
        { scene: '相手の紹介：勝った編成が1つ', name: 'foe-teams-same', click: ['#open-gym', '[data-gym="g1"]'], restart: true, scroll: '.foe-use', store: { 'pokemon-battle.gym-teams': { g1: OLD_RULES_TEAM }, 'pokemon-battle.gym-bind-teams': { g1: OLD_RULES_TEAM }, 'pokemon-battle.team-stash': { v: 1, slots: [[...OLD_RULES_TEAM].reverse(), null, [...OLD_RULES_TEAM.slice(3), ...OLD_RULES_TEAM.slice(0, 3)]] }, 'pokemon-battle.team': OLD_RULES_TEAM } },
        { scene: '控えもまとめて比べる：結果', name: 'gym-compare', click: ['#foe-trial', '[data-compare]', '#trial-result .trial-verdict'], wait: 60000, scroll: '#trial-result .trial-verdict' },
        { scene: '控えもまとめて比べる：入れ替えたあと', name: 'gym-compare-swap', click: '#trial-result [data-swap]:not([disabled])', scroll: '#trial-result .trial-verdict' },
        { scene: '編成：開始の位置の盤', name: 'team-board', click: '#open-team', restart: true },
        { scene: '編成：並べ替えの1匹目を選んだところ', name: 'team-board-pick', click: '.tb-cell[data-pos="0"]' },
        { scene: '編成：並べ替えたあと', name: 'team-board-swap', click: '.tb-cell[data-pos="5"]' },
        // 最初の編成でジム3を相手にすると、必ず勧めが出る（同じ条件なら同じ結果）
        { scene: '合う並び順を探す：勧め', name: 'trial-order', click: ['#open-gym', '[data-gym="g3"]', '#foe-trial', '[data-order="run"]', '#trial-order .trial-verdict'], restart: true, wait: 90000, store: { 'pokemon-battle.gym': { g1: 1, g2: 1 }, 'pokemon-battle.team': null }, scroll: '#trial-order .trial-verdict' },
        { scene: '合う並び順を探す：入れたあと', name: 'trial-order-applied', click: '[data-order="apply"]', scroll: '#trial-order .trial-verdict' },
        // 最初の編成は、ジム4に自動ではまず勝てない（まれに勝つと、この場面は撮れない）
        { scene: 'ジムで負けた結果', name: 'gym-lost', click: ['#open-gym', '[data-gym="g4"]', '#foe-start', '.order-tip'], restart: true, wait: 240000, store: { 'pokemon-battle.gym': { g1: 1, g2: 1, g3: 1 }, 'pokemon-battle.team': null, 'pokemon-battle.settings': { level: 'normal', auto: true } } },
        // 最初の編成で四天王2を相手にすると、並び順の勧めはなく、入れ替えの勧めが出る（同じ条件なら同じ結果）
        { scene: '1匹の入れ替えを探す：勧め', name: 'trial-swapin', click: ['#open-gym', '[data-gym="e2"]', '#foe-trial', '[data-order="run"]', '[data-swapin="run"]', '#trial-order .trial-verdict'], restart: true, wait: 120000, store: { 'pokemon-battle.gym': { g1: 1, g2: 1, g3: 1, g4: 1, g5: 1, g6: 1, g7: 1, g8: 1, e1: 1 }, 'pokemon-battle.team': null }, scroll: '#trial-order .trial-verdict' },
        { scene: '1匹の入れ替えを探す：入れたあと', name: 'trial-swapin-applied', click: '[data-swapin="apply"]', scroll: '#trial-order .trial-verdict' },
        // リーグ戦（チャンピオンを突破すると開く）
        { scene: 'リーグ戦：ジムの一覧の行', name: 'league-row', click: '#open-gym', restart: true, store: { 'pokemon-battle.gym': { g1: 1, g2: 1, g3: 1, g4: 1, g5: 1, g6: 1, g7: 1, g8: 1, e1: 1, e2: 1, e3: 1, e4: 1, champion: 1 }, 'pokemon-battle.team': null, 'pokemon-battle.settings': { level: 'normal', auto: true } } },
        { scene: 'リーグ戦：挑む前', name: 'league-intro', click: '[data-league]' },
        { scene: 'リーグ戦：次の相手', name: 'league-ready', click: '#league-buttons [data-do="new"]' },
        { scene: 'リーグ戦：対戦', name: 'league-battle', click: '#league-buttons [data-do="battle"]' },
        { scene: 'リーグ戦：終わった挑戦', name: 'league-over', click: ['#open-gym', '[data-league]'], restart: true, store: { 'pokemon-battle.league': { v: 1, seed: 3, phase: 'over', wins: 2, before: 4, team: OLD_RULES_TEAM, battle: null }, 'pokemon-battle.league-best': { v: 1, wins: 5, clears: 1, team: OLD_RULES_TEAM } } },
        { scene: '記録：リーグ戦', name: 'record-league', click: ['#open-record', '.record-team summary'], restart: true, scroll: '.record-team' },
        // 途中の挑戦があるタイトル（保存が残ると、ほかの場面が変わるので最後に置く）
        { scene: 'タイトル：挑戦中（ファクトリーとリーグ戦）', name: 'title-running', click: [], restart: true, store: { 'pokemon-battle.factory': { v: 1, seed: 1, streak: 12, phase: 'draft' }, 'pokemon-battle.league': { v: 1, seed: 3, phase: 'ready', wins: 2, before: 4, team: OLD_RULES_TEAM, battle: null } } },
        { scene: 'タイトル：挑戦中（3桁の連勝）', name: 'title-running-long', click: [], restart: true, store: { 'pokemon-battle.factory': { v: 1, seed: 1, streak: 123, phase: 'draft' } } }
    ],
    go: [
        { scene: 'タイトル：くわしい設定', name: 'more', click: '.more-settings summary', scroll: '.steppers' },
        ...tsumeScenes(),
        // 短い対局では分かれ目の印が出ないことがあるので、欄が出るところまで
        ...turningScenes('go', false)
    ],
    'third-force': [
        { scene: '勝ち抜きの一覧', name: 'stages', click: '#open-stages' },
        { scene: '勝ち抜き：挑む前', name: 'stage-intro', click: '[data-stage]' },
        { scene: '勝ち抜き：結果', name: 'stage-result', click: '#stage-instant' },
        { scene: '勝ち抜き：試合の流れ', name: 'stage-flow', click: '#stage-result-body [data-flow="0"]' },
        { scene: '勝ち抜き：行ごとの働き', name: 'stage-work', click: ['#open-stages', '[data-stage]', '#stage-instant', '#stage-result-buttons [data-go="work"]'], restart: true },
        { scene: '行ごとの働きから直す', name: 'stage-work-edit', click: '#work-list [data-line]' },
        { scene: '指揮：始める前', name: 'command-setup', click: '#open-command', restart: true },
        { scene: '指揮：対戦', name: 'command', click: '#command-start' },
        { scene: '戦術の一覧', name: 'tactics', click: '#open-tactics', restart: true },
        { scene: '戦術：出撃ルール', name: 'editor', click: '#new-tactic' },
        { scene: '戦術：兵器の動きと強化', name: 'editor-arms', click: '#screen-editor [data-tab="arms"]' },
        { scene: '総当たり：顔ぶれ', name: 'league-setup', click: ['#open-tactics', '#open-league'], restart: true, store: { 'thirdforce.league': [] } },
        { scene: '総当たり：結果', name: 'league', click: ['[data-ref="b:random"]', '[data-ref="b:sample"]', '[data-ref="b:offense"]', '#league-start'] },
        { scene: '手ほどきの一覧', name: 'lessons', click: '#lesson-link', restart: true },
        { scene: '手ほどき：直す画面', name: 'lesson-edit', click: '[data-lesson="save"]' },
        { scene: '手ほどき：対戦', name: 'lesson-battle', click: '#lesson-try' },
        { scene: '手ほどき：結果', name: 'lesson-result', click: '#skip' },
        // 上級編は、12人を突破した保存があると開く
        { scene: '勝ち抜き：上級編の一覧', name: 'stages-upper', click: '#open-stages', restart: true, store: { 'thirdforce.stages': { v: 1, stars: Object.fromEntries(['wave', 'edge', 'wall', 'sky', 'decoy', 'air', 'tide', 'charge', 'fort', 'range', 'counter', 'boss'].map((id) => [id, 1])) }, 'thirdforce.challenges': { v: 1, done: ['wave', 'edge'] }, 'thirdforce.command': { v: 1, done: ['wave', 'wall'] } } },
        { scene: '勝ち抜き：しばりと指揮の達成数', name: 'stages-bind-count', click: [], scroll: '.bind-count' },
        { scene: '勝ち抜き：上級編の挑む前', name: 'stage-upper-intro', click: '[data-stage="rush"]' },
        { scene: '勝ち抜き：しばり挑戦', name: 'stage-bind', click: ['#open-stages', '[data-stage="boss"]'], restart: true },
        // 通信簿：前に調べた成績を入れておき、差も出す。最後の #card-diff は、調べ終わるのを待つため
        { scene: '通信簿：調べる前', name: 'card-setup', click: ['#open-tactics', '#open-card'], restart: true, store: { 'thirdforce.settings': { tactic: 'b:sample', level: 'sample' }, 'thirdforce.card': { v: 1, list: [{ name: 'サンプル', content: '前の中身', rates: { tide: [5, 15, 0], boss: [0, 20, 0], rush: [20, 0, 0], counter: [0, 20, 0], wall: [4, 16, 0] } }] } } },
        { scene: '通信簿：結果', name: 'card', click: ['#card-start', '#card-diff:not([hidden])'], wait: 120000 },
        { scene: '通信簿：相手の行を開く', name: 'card-open', click: '#card-list [data-foe]' },
        // 何も直さずに戻ると、調べた結果と選んだ戦術がそのまま残る（消えていれば、最後の要素が見えず撮れない）
        { scene: '通信簿：直さずに戻る', name: 'card-back', click: ['#card-list [data-act="edit"]', '#editor-back', '#card-diff:not([hidden])'] },
        { scene: '通信簿：戻ったあとの戦術の一覧', name: 'card-back-tactics', click: '#card-back' },
        { scene: '勝ち抜き：全員突破のあとの一覧', name: 'stages-all', click: '#open-stages', restart: true, store: { 'thirdforce.stages': { v: 1, stars: Object.fromEntries(['wave', 'edge', 'wall', 'sky', 'decoy', 'air', 'fort', 'charge', 'tide', 'range', 'counter', 'boss', 'turn', 'rush', 'zenith', 'mirror', 'cycle', 'sniper'].map((id) => [id, 1])) } } },
        // 動かない行と、重なる編成のある戦術を、保存に入れておく
        {
            scene: '戦術：動かない行の知らせ', name: 'editor-notices', click: ['#open-tactics', '#tactic-list [data-act="edit"]'], restart: true, store: {
                'thirdforce.rulesets': [{
                    id: 'shot', tactic: {
                        name: '知らせの例', arms: {}, formations: [[{ type: 'tank', y: 50 }, { type: 'infantry', y: 52 }]], rules: [
                            { on: true, when: [{ k: 'near', cls: 'tank', has: true }, { k: 'threat', cls: 'ground', dist: 50, unless: [] }], act: { k: 'spawn', unit: 'tank', at: 'target' }, wait: 0 },
                            { on: true, when: [{ k: 'time', op: 'ge', n: 90 }], act: { k: 'formation', i: 0 }, wait: 0 },
                            { on: true, when: [{ k: 'always' }], act: { k: 'save' }, wait: 5 },
                            { on: true, when: [{ k: 'money', op: 'ge', n: 3000 }], act: { k: 'spawn', unit: 'tank', at: 'middle' }, wait: 0 }
                        ]
                    }
                }]
            }
        },
        { scene: '戦術：編成の重なりの知らせ', name: 'editor-formation', click: '#screen-editor [data-tab="formations"]' },
        // 勧めが出る、弱い戦術を入れておく（最初の強さの相手には勧めが出ないので、相手も決める）
        {
            scene: '戦術：ヒント', name: 'hint', click: ['#open-tactics', '#tactic-list [data-act="edit"]', '#hint', '#hint-body .hint-line'], restart: true, wait: 90000, store: {
                'thirdforce.settings': { level: 'random' },
                'thirdforce.rulesets': WEAK_TACTIC
            }
        },
        { scene: '戦術：ヒントの直しを入れたあと', name: 'hint-applied', click: '#hint-apply' },
        // 「試す」の成績は計算が終わるまで出ないので、負けた戦いのボタンが出るのを待つ
        { scene: '試す：負けがある成績', name: 'trial-lost', click: ['#open-tactics', '#tactic-list [data-act="edit"]', '#trial'], expect: '#trial-result button', wait: 90000, restart: true, scroll: '#trial-result', store: { 'thirdforce.settings': { level: 'offense' }, 'thirdforce.rulesets': WEAK_TACTIC } },
        { scene: '試す：直したあとの成績', name: 'trial-stale', click: ['#screen-editor [data-line="0"]', '#line-body [data-op="toggle"]', '#line-body [data-sheet="close"]'], expect: '#trial-result.stale', scroll: '#trial-result' },
        { scene: '試す：負けた戦いの結果', name: 'trial-result', click: ['#trial-result button', '#skip'], expect: '#result-dialog[open] #again', wait: 15000 },
        { scene: '対 CPU で負けた結果', name: 'lost', click: ['#start', '#skip'], restart: true, store: { 'thirdforce.settings': { tactic: 'shot', level: 'offense' }, 'thirdforce.rulesets': WEAK_TACTIC } },
        { scene: '対戦の結果：ふり返る', name: 'result-review', click: '#review-from-result' },
        // 共有リンクで戦術を受け取ったところから
        { scene: '共有された戦術', name: 'import', click: [], restart: true, hash: '#r=ARLlj4vjgaDjgaHjga7miKbooZMHEQEBBAIRAgIBCAAEACECAQEiAwABAAIAEQIBASIABgAhAQAVBwwBACEBABUHCgEBEQEAFQECAAACAQEKAgEBAQIBAQACAwEAAgEBAwIDAQACAwAAAgEDCAEAAgcBDgIVAk8BVgJdAWQEAwADBwNdA2QEAAAABwBdAGQ' },
        { scene: '挑戦状：戦術を選ぶ', name: 'duel-setup', click: '[data-import="duel"]' },
        { scene: '挑戦状：結果', name: 'duel-result', click: '[data-duel="go"]' },
        { scene: '挑戦状：返事を送る', name: 'duel-reply', click: '[data-duel="reply"]' },
        { scene: '挑戦状：1戦を見る', name: 'duel-watch', click: ['#share-close', '[data-watch="0"]'] },
        { scene: '挑戦状：直す画面', name: 'duel-edit', click: ['#skip', '#duel-buttons [data-duel="edit"]'] },
        { scene: 'タイトル：手ほどきの途中', name: 'title-lessons', click: [], restart: true, store: { 'thirdforce.lessons': { v: 1, done: ['spawn', 'target'] } } },
        // 1行の戦術で全勝して、最少の行数を更新する
        { scene: '最少の行数：勝ち抜きの一覧', name: 'min-list', click: '#open-stages', restart: true, store: { 'thirdforce.minlines': { v: 1, best: { wave: { n: 5, code: 'AQzjgrXjg7Pjg5fjg6sFEQEBCAIRAgIDCAAEABECAQMCAAIAEQcCAAAGEQcEAAEGAAACAQEAAgEBAAIBAQACAQEAAgEBAAIBAQACAQAAAgEA' }, wall: { n: 5, code: 'AQzjgrXjg7Pjg5fjg6sFEQEBCAIRAgIDCAAEABECAQMCAAIAEQcCAAAGEQcEAAEGAAACAQEAAgEBAAIBAQACAQEAAgEBAAIBAQACAQAAAgEA' } } }, 'thirdforce.settings': { tactic: 'few', level: 'sample' }, 'thirdforce.rulesets': [{ id: 'few', tactic: { name: '歩兵だけ', arms: {}, formations: [], rules: [{ on: true, when: [{ k: 'always' }], act: { k: 'spawn', unit: 'infantry', at: 'random' }, wait: 0 }] } }] } },
        { scene: '最少の行数：挑む前', name: 'min-intro', click: '[data-stage="wave"]' },
        { scene: '最少の行数：更新した結果', name: 'min-result', click: '#stage-instant' },
        // 発数の文がいちばん長い強化と、変わらない強化
        { scene: '戦術：強化で変わる発数', name: 'editor-hits', click: ['#open-tactics', '#tactic-list [data-act="edit"]', '#screen-editor [data-tab="arms"]'], restart: true, scroll: '[data-boost="tank"][data-stat="life"]', store: { 'thirdforce.rulesets': [{ id: 'boosted', tactic: { name: '強化の例', arms: {}, formations: [], boost: { tank: { life: 1, attack: 1 }, missile: { attack: 3 } }, rules: [{ on: true, when: [{ k: 'always' }], act: { k: 'spawn', unit: 'tank', at: 'target' }, wait: 0 }] } }] } },
        { scene: '戦術：発数が変わらない強化', name: 'editor-hits-none', click: [], scroll: '[data-boost="missile"][data-stat="life"]' },
        // 変えずに戻ると、一覧に増えず、選びも変わらない
        { scene: '共有された戦術：中を見る', name: 'shared-view', click: '[data-import="edit"]', restart: true, hash: '#r=ARLlj4vjgaDjgaHjga7miKbooZMHEQEBBAIRAgIBCAAEACECAQEiAwABAAIAEQIBASIABgAhAQAVBwwBACEBABUHCgEBEQEAFQECAAACAQEKAgEBAQIBAQACAwEAAgEBAwIDAQACAwAAAgEDCAEAAgcBDgIVAk8BVgJdAWQEAwADBwNdA2QEAAAABwBdAGQ' },
        { scene: '共有された戦術：変えずに戻った一覧', name: 'shared-back', click: '#editor-back' },
        // 上級編の相手は強化を使うので、その相手に効く強化が分かる
        { scene: '戦術：相手の強化込みの発数', name: 'editor-hits-foe', click: ['#open-stages', '[data-stage="zenith"]', '#stage-edit', '#screen-editor [data-tab="arms"]'], restart: true, scroll: '[data-boost="missile"][data-stat="life"]', store: { 'thirdforce.settings': { tactic: 'boosted', level: 'sample' }, 'thirdforce.stages': { v: 1, stars: Object.fromEntries(['wave', 'edge', 'wall', 'sky', 'decoy', 'air', 'tide', 'charge', 'fort', 'range', 'counter', 'boss', 'turn', 'rush'].map((id) => [id, 1])) }, 'thirdforce.rulesets': [{ id: 'boosted', tactic: { name: '強化の例', arms: {}, formations: [], boost: { tank: { life: 1, attack: 1 }, missile: { attack: 3 } }, rules: [{ on: true, when: [{ k: 'always' }], act: { k: 'spawn', unit: 'tank', at: 'target' }, wait: 0 }] } }] } },
        { scene: '勝ち抜き：5人目の説明', name: 'stage-decoy', click: ['#open-stages', '[data-stage="decoy"]'], restart: true },
        // 閉じる前の書きかけは、「続きから」を押さずに別の戦術を開いても、一覧に残る
        { scene: '書きかけを残したまま、別の戦術を開く', name: 'draft-kept', click: ['#open-tactics', '[data-builtin] [data-act="copy"]'], restart: true, store: { 'thirdforce.draft': { kind: 'edit', id: null, draft: { ...WEAK_TACTIC[0].tactic, name: '書きかけの例' }, stage: null } } },
        { scene: '書きかけを残したまま、別の戦術を開く：戻った一覧', name: 'draft-kept-list', click: '#editor-back' },
        // 勧めが出た直後の押しは受け付けないので、勧めの行を見てから「次を探す」を押す
        { scene: 'ヒントを続けて探す：2つ目の勧め', name: 'hint-chain', click: ['#open-stages', '[data-stage="decoy"]', '#stage-edit', '#hint', '#hint-body .hint-line', '#hint-next', '#hint-body:has(.hint-done) .hint-line'], restart: true, wait: 120000, store: { 'thirdforce.rulesets': HINT_CHAIN, 'thirdforce.settings': { tactic: 'chain', level: 'sample' } } },
        { scene: 'ヒントを続けて入れたあと', name: 'hint-chain-applied', click: '#hint-apply' },
        { scene: 'ヒント：1か所では見つからない', name: 'hint-none', click: ['#open-stages', '[data-stage="counter"]', '#stage-edit', '#hint', '#hint-body:not(:has(progress)) .import-text'], restart: true, wait: 120000, store: { 'thirdforce.rulesets': HINT_PAIR, 'thirdforce.settings': { tactic: 'pair', level: 'sample' } } },
        { scene: 'ヒント：2か所を組にした勧め', name: 'hint-pair', click: ['#hint-pair', '#hint-body .hint-line'], wait: 240000 },
        // 詰め戦術
        { scene: '詰め戦術：問題の一覧', name: 'puzzle-list', click: ['#open-stages', '#stages-puzzles'], restart: true, store: { 'thirdforce.puzzles': { v: 1, done: ['timing'] } } },
        { scene: '詰め戦術：第1問', name: 'puzzle-first', click: ['[data-puzzle="guard"]', '[data-card="1"]', '[data-card="4"]'] },
        { scene: '詰め戦術：外れ', name: 'puzzle-miss', click: ['#puzzle-go', '#skip', '#puzzle-result-title'] },
        { scene: '詰め戦術：正解', name: 'puzzle-solved', click: ['#puzzle-result-buttons [data-go="think"]', '[data-move="1"][data-at="0"]', '#puzzle-go', '#skip', '#puzzle-result-title'] },
        { scene: '詰め戦術：4行の問題', name: 'puzzle-final', click: ['#open-stages', '#stages-puzzles', '[data-puzzle="final"]', '[data-card="1"]', '[data-card="4"]', '[data-card="2"]', '[data-card="3"]'], restart: true, store: { 'thirdforce.puzzles': { v: 1, done: ['life'] } } },
        // 連破（上の12人を突破すると開く）
        { scene: '連破：開く前の入口', name: 'streak-locked', click: '#open-stages', restart: true, store: { 'thirdforce.stages': { v: 1, stars: { wave: 1 } } } },
        { scene: '連破：始める前', name: 'streak', click: ['#open-stages', '#stages-streak'], restart: true, store: { 'thirdforce.stages': { v: 1, stars: { wave: 1, edge: 1, wall: 1, sky: 1, decoy: 1, air: 1, fort: 1, charge: 1, tide: 1, range: 1, counter: 1, boss: 1 } }, 'thirdforce.settings': { tactic: 'b:sample' } } },
        { scene: '連破：結果', name: 'streak-result', click: ['#streak-start', '#streak-summary .streak-count'], wait: 60000 },
        { scene: '連破：直す画面', name: 'streak-edit', click: '[data-streak="edit"]' },
        { scene: '勝ち抜きの一覧：入口が全部ある', name: 'stages-entries', click: '#open-stages', restart: true, store: { 'thirdforce.stages': { v: 1, stars: { wave: 1, edge: 1, wall: 1, sky: 1, decoy: 1, air: 1, fort: 1, charge: 1, tide: 1, range: 1, counter: 1, boss: 1, turn: 1, rush: 1, zenith: 1, mirror: 1, cycle: 1, sniper: 1 } } } },
        // 保存を入れて続きから開くので、ほかの場面に影響しないよう最後に置く
        { scene: '盤の端の後ろに下がった兵器の印', name: 'behind', restart: true, store: { get 'thirdforce.save'() { return behindSave(); } }, click: ['#resume', '#pause'] },
        { scene: '総当たり：結果の表', name: 'league-table', restart: true, store: { 'thirdforce.league': [] }, click: ['#open-tactics', '#open-league', '[data-ref="b:random"]', '[data-ref="b:sample"]', '[data-ref="b:offense"]', '#league-start'], expect: '#league-result:not([hidden]) #league-table td button', wait: 15000, scroll: '#league-table' },
        { scene: '指揮：出撃を指示したところ', name: 'command-spawn', restart: true, run: TAP_BOARD, click: ['#open-command', '#command-start', '#command-units [data-type]:nth-child(2)', '#board'], expect: '#command-units [data-type]:nth-child(2)[aria-pressed="true"]', wait: 15000 }
    ]
};

// games の指定にこれを書くと、入口のページ（build-site.mjs の出力）を撮る
export const PORTAL = 'portal';

// 引数を読む。ゲーム名は games にあるものと portal を受け付ける
export function parseShotArgs(argv, games) {
    const options = { games: [], out: null, site: null };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--scenes') {
            const value = argv[++i];
            if (value === undefined) throw new Error(`${arg} の値がありません`);
            const scenes = [...new Set(value.split(/[\s,]+/).filter(Boolean))];
            const unknown = scenes.filter((name) => !SCENES.includes(name));
            if (unknown.length > 0) throw new Error(`知らない場面です: ${unknown.join(' ')}（${SCENES.join('・')}）`);
            if (scenes.length > 0) options.scenes = scenes;   // 空の指定は、指定なしと同じ
        } else if (arg === '--size') {
            const value = argv[++i];
            if (value === undefined) throw new Error(`${arg} の値がありません`);
            const sizes = parseSizes(value);
            if (sizes.length > 0) options.sizes = sizes;   // 空の指定は、指定なしと同じ
        } else if (arg === '--images') {
            options.images = true;   // 外部の画像も読む（指定なしでは、外への通信を全部止める）
        } else if (arg === '--out' || arg === '--site') {
            const value = argv[++i];
            if (value === undefined) throw new Error(`${arg} の値がありません`);
            options[arg.slice(2)] = value;
        } else if (arg.startsWith('--')) {
            throw new Error(`知らない引数です: ${arg}`);
        } else {
            const name = arg.replace(/^games\//, '').replace(/\/$/, '');
            if (name !== PORTAL && !games.includes(name)) throw new Error(`ゲームがありません: ${name}`);
            if (!options.games.includes(name)) options.games.push(name);
        }
    }
    if (options.games.length === 0) throw new Error('ゲーム名を1つ以上指定してください');
    if (options.games.includes(PORTAL) && !options.site) throw new Error('portal は --site _site が要ります（先に node scripts/build-site.mjs）');
    return options;
}

/**
 * 記録を ratio のあたりで切り、次が人の番になる切り方を決める。返り値は end-check-rules の buildSave に渡す { cut, human }。
 * 番の切れ目を選び、もとの人の席の番が近くにあれば、それを使う。決められなければ { reason }
 * 画面の自分が席0に固定のゲーム（FIXED_SEAT）は、遠くても、もとの人の席の番だけから選ぶ
 */
export function chooseStop(commands, players, ratio, game = '') {
    if (!Array.isArray(players) || players.length < 2) return { reason: '席が1つで、CPU に任せる相手がいない' };
    if (commands.length < 2) return { reason: '操作の記録が短すぎる' };
    const keys = players.map((player, index) => player?.id ?? index);
    const target = Math.min(commands.length - 1, Math.max(1, Math.round(commands.length * ratio)));
    const all = [];
    for (let cut = 1; cut < commands.length; cut++) {
        const human = keys.indexOf(seatOf(commands[cut]));
        if (human >= 0) all.push({ cut, human, start: seatOf(commands[cut - 1]) !== seatOf(commands[cut]) });
    }
    const nearest = (list) => [...list].sort((a, b) => Math.abs(a.cut - target) - Math.abs(b.cut - target))[0];
    const original = players.findIndex((p) => !p.isCPU);
    if (FIXED_SEAT.includes(game) && all.some((c) => c.human === original)) all.splice(0, all.length, ...all.filter((c) => c.human === original));
    const starts = all.filter((c) => c.start);
    const window = Math.max(3, Math.round(commands.length * 0.1));
    const found = nearest(starts.filter((c) => c.human === original && Math.abs(c.cut - target) <= window)) ?? nearest(starts) ?? nearest(all);
    return found ? { cut: found.cut, human: found.human } : { reason: '操作の記録に席がない' };
}

const OVERLAP = 3;     // 縦横とも、これ以上重なれば拾う（px）
const TRIM = 0.12;     // 文字の範囲は字面より上下に広いので、高さのこの割合を上下から削って比べる
const MAX_PAIRS = 200;

// 文字の矩形の一覧（{ el, path, block, text, left, top, right, bottom }。path は自分と親の要素の番号）から、
// 重なる組を選ぶ。同じ要素・親子・同じ文の中は除く。返り値は { a, b, x, y }（rects の番号と、重なりの中央）
export function overlapPairs(rects) {
    const pairs = [];
    const inner = (r) => {
        const cut = (r.bottom - r.top) * TRIM;
        return { ...r, top: r.top + cut, bottom: r.bottom - cut };
    };
    const boxes = rects.map(inner);
    for (let a = 0; a < boxes.length; a++) {
        for (let b = a + 1; b < boxes.length && pairs.length < MAX_PAIRS; b++) {
            const p = boxes[a];
            const q = boxes[b];
            if (p.block === q.block || p.path.includes(q.el) || q.path.includes(p.el)) continue;
            const left = Math.max(p.left, q.left);
            const right = Math.min(p.right, q.right);
            const top = Math.max(p.top, q.top);
            const bottom = Math.min(p.bottom, q.bottom);
            if (right - left >= OVERLAP && bottom - top >= OVERLAP) pairs.push({ a, b, x: (left + right) / 2, y: (top + bottom) / 2 });
        }
    }
    return pairs;
}

// 重なる組を、文字の組にする（同じ文字の組は1件）
export function overlapTexts(rects, pairs) {
    return [...new Map(pairs.map(({ a, b }) => [`${rects[a].text}\n${rects[b].text}`, [rects[a].text, rects[b].text]])).values()];
}

const SCREEN_SLACK = 2;  // 画面の上端から、これより上に出れば拾う（px）
const FRAME_SLACK = 3;   // 帯の親の枠から、これより上下に出れば拾う（px）

// 帯の文字の矩形（{ label, text, top, bottom, frameTop, frameBottom }）から、画面の上か帯の親の枠から上下にはみ出すものを選ぶ
export function barOutside(rects) {
    const found = rects.filter((r) => {
        const cut = (r.bottom - r.top) * TRIM;
        const top = r.top + cut;
        const bottom = r.bottom - cut;
        return top < -SCREEN_SLACK || top < r.frameTop - FRAME_SLACK || bottom > r.frameBottom + FRAME_SLACK;
    });
    return uniqueItems(found);
}

const BUTTON_SLACK = 3;  // 帯の文字とボタンが、縦横ともこれより重なれば拾う（px）

// 帯の文字（見えている範囲の { label, text, left, right, top, bottom, inside: 文字を含むボタンの番号 }）から、
// 自分を含まないボタンの上に乗っているものを選ぶ。絵だけのボタンは文字の重なりでは見つからない
export function barOverButtons(texts, buttons) {
    const over = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > BUTTON_SLACK
        && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > BUTTON_SLACK;
    return uniqueItems(texts.filter((t) => buttons.some((b, i) => !t.inside.includes(i) && over(t, b))));
}

// 帯と番の表示の要素（{ el, path, label, text, clips, scrollWidth, clientWidth, centered, left, textLeft }）から、
// 文字が左右で切れているものを選ぶ。親子がどちらも当てはまるときは、内側だけを残す
export function cutTexts(boxes) {
    const found = boxes.filter((b) => b.clips && (b.scrollWidth - b.clientWidth >= 2 || (b.centered && b.textLeft < b.left - 2)));
    return uniqueItems(found.filter((b) => !found.some((other) => other !== b && other.path.includes(b.el))));
}

const CLIP_SLACK = 2;    // 帯の外の字は、箱からこれ（px）より出れば切れているとする
const CLIP_SHORT = 4;    // これより短い文と数字は、切れると見分けがつかないので先に並べる

// 帯の外の文字の矩形（{ text, left, right, top, bottom, clips }）から、切れている文を選ぶ。
// clips は、内側から順の切り取る親（{ x, y, left, right, top, bottom }。x・y は overflow の値）。
// 横は端が出ていれば、縦は行の中ほどが外にあれば（line-clamp で消えた行）切れている。送れる向きは、そこから外を見ない
export function clippedTexts(items) {
    const cut = (item, axis, from, to) => {
        for (const clip of item.clips) {
            if (['auto', 'scroll'].includes(clip[axis])) return false;
            if (!['hidden', 'clip'].includes(clip[axis])) continue;
            if (axis === 'x') {
                // 丸ごと外にある字は、わざと送り出した札などなので数えない
                if (item[to] <= clip[from] || item[from] >= clip[to]) continue;
                if (clip[from] - item[from] > CLIP_SLACK || item[to] - clip[to] > CLIP_SLACK) return true;
            } else {
                const middle = (item.top + item.bottom) / 2;
                if (middle < clip.top || middle > clip.bottom) return true;
            }
        }
        return false;
    };
    // 読み上げ専用の要素（1px に縮めたもの）と、畳んだ欄の中は除く
    const shrunk = (item) => item.clips.some((c) => c.right - c.left <= 1 || c.bottom - c.top <= 1);
    const found = items.filter((item) => !shrunk(item) && (cut(item, 'x', 'left', 'right') || cut(item, 'y', 'top', 'bottom')));
    const first = (text) => ([...text].length <= CLIP_SHORT || /^[\d\s+\-×:./,%]+$/.test(text) ? 0 : 1);
    return [...new Set(found.map((item) => item.text))].sort((a, b) => first(a) - first(b));
}

const FRAMED_SHARE = 0.2;   // 字がこの割合以上、枠の外に出れば「枠で字が切れる」

// 帯の外の文字の矩形（{ label, text, left, right, top, bottom, moving, clips }）から、枠で切れて読みにくいものを選ぶ。
// clips は clippedTexts と同じで、ellipsis・clamp（「…」と行数の省略）も持つ。送れる向きと省略した向きは、そこから外を見ない。
// 演出中、読み上げ専用、丸ごと枠の外で待っている字は数えない
export function framedTexts(items) {
    const share = (item, axis, from, to, marked) => {
        // 字の箱は字面より上下に広いので、縦は削って比べる
        const pad = axis === 'y' ? (item[to] - item[from]) * TRIM : 0;
        const start = item[from] + pad;
        const end = item[to] - pad;
        let worst = 0;
        for (const clip of item.clips) {
            if (['auto', 'scroll'].includes(clip[axis]) || clip[marked]) break;
            if (!['hidden', 'clip'].includes(clip[axis])) continue;
            worst = Math.max(worst, 1 - Math.max(0, Math.min(end, clip[to]) - Math.max(start, clip[from])) / (end - start));
        }
        return worst;
    };
    const found = items.filter((item) => {
        if (item.moving || item.clips.some((c) => c.right - c.left <= 1 || c.bottom - c.top <= 1)) return false;
        const x = share(item, 'x', 'left', 'right', 'ellipsis');
        const y = share(item, 'y', 'top', 'bottom', 'clamp');
        return x < 1 && y < 1 && Math.max(x, y) >= FRAMED_SHARE;
    });
    return uniqueItems(found);
}

// 参考の節の字から、問題として出した「枠で字が切れる」ものを除く
export function unframed(texts, framed) {
    const listed = new Set(framed.map((item) => item.text));
    return texts.filter((text) => !listed.has(text));
}

const CLIP_LIMIT = 10;   // 1場面で書き出す件数

const SPILL_SLACK = 2;   // ボタンの字は、箱からこれ（px）より出ればはみ出しとする

// ボタンの字の見えている範囲（{ label, text, left, right, top, bottom, box: ボタンの範囲 }）から、箱の外へ出ているものを選ぶ
export function spilledTexts(items) {
    return uniqueItems(items.filter(({ left, right, top, bottom, box }) => Math.max(box.left - left, right - box.right, box.top - top, bottom - box.bottom) > SPILL_SLACK));
}

const SQUASHED = 0.8;  // 帯の絵だけのボタンの幅が、真ん中の値のこの割合より細ければ拾う

// 上の帯の、絵だけのボタン（{ label, width }）から、ほかより細くつぶれているものの名前を選ぶ
export function squashedButtons(icons) {
    if (icons.length < 3) return [];
    const middle = icons.map((b) => b.width).sort((a, b) => a - b)[Math.floor(icons.length / 2)];
    return icons.filter((b) => b.width < middle * SQUASHED).map((b) => b.label);
}

function uniqueItems(items) {
    return [...new Map(items.map(({ label, text }) => [`${label}\n${text}`, { label, text }])).values()];
}

// 文（{ label, text, points }）から、隠れて読めないものを選ぶ。points は文字の範囲の中の点で、覆う要素がなければ null。
// あれば { window, notice, moving, fanned, scrollable }：開いた窓・一時の知らせ・演出中の要素・重ねて見せる手札の隣の札・
// 送れば出てくる固定の帯。このどれかの点は覆いに数えず、残りが点の半分以上なら、読めないとする
export function hiddenTexts(items) {
    return uniqueItems(items.filter((item) => coveredShare(item) >= 0.5));
}

// 覆いが点の2割以上で半分未満の文。1文字の欠けで意味が変わる数字や短い文があるので、長さでは落とさない。
// 盤の字に乗る駒（piece）は、この見出しでは数えない
export function partlyHiddenTexts(items) {
    return uniqueItems(items.filter((item) => coveredShare(item) < 0.5 && coveredShare(item, (c) => c.piece) >= 0.2));
}

function coveredShare({ points }, skip = () => false) {
    const counts = (c) => c && !c.window && !c.notice && !c.moving && !c.fanned && !c.scrollable && !skip(c);
    return points.length > 0 ? points.filter(counts).length / points.length : 0;
}

// ページで測った値（play-shots.mjs の measureScreen）を、問題の文の並びにする
export function describeProblems({ scrollWidth, buttons, texts, outside = [], cut = [], covered = [], squashed = [], inButtons = [], hidden = [], framed = [] }, viewport) {
    const problems = [];
    if (scrollWidth > viewport.width + 1) problems.push(`横にはみ出す（幅 ${scrollWidth}px）`);
    const list = (items) => `${items.slice(0, 5).join('、')}${items.length > 5 ? ` ほか${items.length - 5}件` : ''}`;
    const side = buttons.filter((b) => b.axis === 'x').map((b) => b.label);
    const below = buttons.filter((b) => b.axis === 'y').map((b) => b.label);
    if (side.length > 0) problems.push(`ボタンが左右の外：${list(side)}`);
    if (below.length > 0) problems.push(`ボタンが上下の外：${list(below)}`);
    if (texts.length > 0) problems.push(`文字が重なる：${texts.slice(0, 3).map(([a, b]) => `「${a}」と「${b}」`).join('、')}${texts.length > 3 ? ` ほか${texts.length - 3}件` : ''}`);
    const parts = (items) => `${items.slice(0, 3).map((i) => `${i.label}「${i.text}」`).join('、')}${items.length > 3 ? ` ほか${items.length - 3}件` : ''}`;
    if (outside.length > 0) problems.push(`帯の文字が上下にはみ出す：${parts(outside)}`);
    if (cut.length > 0) problems.push(`帯の文字が切れる：${parts(cut)}`);
    if (squashed.length > 0) problems.push(`帯のボタンがつぶれる：${list(squashed)}`);
    if (covered.length > 0) problems.push(`帯の文字がボタンに重なる：${parts(covered)}`);
    const spilled = spilledTexts(inButtons);
    if (spilled.length > 0) problems.push(`ボタンの字が箱からはみ出す：${parts(spilled)}`);
    const unread = hiddenTexts(hidden);
    if (unread.length > 0) problems.push(`文が隠れて読めない：${parts(unread)}`);
    const partly = partlyHiddenTexts(hidden);
    if (partly.length > 0) problems.push(`文の一部が隠れる：${parts(partly)}`);
    // 隠れた文として出したものは、重ねて出さない
    const told = new Set([...unread, ...partly].map((item) => item.text));
    const boxed = framed.filter((item) => !told.has(item.text));
    if (boxed.length > 0) problems.push(`枠で字が切れる：${parts(boxed)}`);
    return problems;
}

export const TAP_SIZE = 44;

// 押す所の大きさ（{ label, width, height }）から、TAP_SIZE に足りないものの問題の文。なければ空の並び
export function tapProblems(targets) {
    const small = targets.filter((t) => Math.min(t.width, t.height) < TAP_SIZE - 0.5);
    if (small.length === 0) return [];
    const names = small.slice(0, 5).map((t) => `${t.label} ${Math.round(t.width)}×${Math.round(t.height)}`);
    return [`押す所が ${TAP_SIZE}px 未満：${names.join('、')}${small.length > 5 ? ` ほか${small.length - 5}件` : ''}`];
}

// 知らせの範囲（toast）が、盤（board。なければ null）に重なるか、画面の外に出ていれば、問題の文にする
export function toastProblems({ toast, board }, viewport) {
    const problems = [];
    if (toast.left < -1 || toast.right > viewport.width + 1 || toast.top < -1 || toast.bottom > viewport.height + 1) problems.push('知らせが画面の外に出る');
    if (board) {
        const across = Math.min(toast.right, board.right) - Math.max(toast.left, board.left);
        const down = Math.min(toast.bottom, board.bottom) - Math.max(toast.top, board.top);
        if (across > OVERLAP && down > OVERLAP) problems.push(`知らせが盤に重なる（縦 ${Math.round(down)}px）`);
    }
    return problems;
}

export const SMALL_TEXT = 9;  // 画面上の字の大きさが、これ（px）未満なら小さい

// 図の中の字（{ text, size }）から、小さいものの備考。なければ空
export function smallTextNote(texts) {
    const small = texts.filter((t) => t.size < SMALL_TEXT - 0.05).sort((a, b) => a.size - b.size);
    if (small.length === 0) return '';
    const names = [...new Set(small.map((t) => t.text))];
    return `${SMALL_TEXT}px 未満の字 ${small.length}個（最小 ${small[0].size.toFixed(1)}px：${names.slice(0, 3).map((n) => `「${n}」`).join('')}）`;
}

const RING_PAD = 3;   // 案内の枠は、押す所より、これ（px）だけ外側
const RING_SLACK = 4;

// 案内の枠（ring）が押す所の上にあるか。under は、枠の中央にある要素とその親の範囲
export function ringNote(ring, under, viewport) {
    if (!ring) return '枠が出ていない';
    if (ring.left < -RING_PAD - 1 || ring.top < -RING_PAD - 1 || ring.right > viewport.width + RING_PAD + 1 || ring.bottom > viewport.height + RING_PAD + 1) return '枠が画面の外に出る';
    const fits = under.some((r) => [r.left - ring.left, ring.right - r.right, r.top - ring.top, ring.bottom - r.bottom]
        .every((gap) => Math.abs(gap - RING_PAD) <= RING_SLACK));
    return fits ? '枠は押す所の上' : '枠が押す所からずれているか、押す所が覆われている';
}

// 案内の欄が出たときに、盤（board。なければ null）が画面の外に出ていないか
export function boardNote(board, viewport) {
    if (!board) return '盤（#board）がない';
    const out = [['下', board.bottom - viewport.height], ['上', -board.top], ['右', board.right - viewport.width], ['左', -board.left]]
        .filter(([, px]) => px > 1).map(([side, px]) => `${side}に ${Math.round(px)}px`);
    return out.length > 0 ? `盤が画面の外（${out.join('、')}）` : '盤は画面の中';
}

// 数だけが違う文（時計・残りの数など）を、同じ形とみなす
const shapeOf = (text) => text.replace(/[0-9０-９]+/g, '0');
// ヒントと関係のない文：手番の表示・考えている表示・時刻だけ
const UNRELATED = /^(.{0,12}(の番|の手番)(です)?|.{0,12}考えて(い)?ます|(残り)?[\s0-9０-９:：.]+(秒|分)?)[。.…！!]*$/;

// ヒントの前後の、読み上げの欄と #message の文（要素の順）から、変わった文を返す。なければ空
// noise は、ヒントを押す前から勝手に変わっていた文（同じ形の文は数えない）。「おすすめ」「ヒント」を含む文は、数だけの違いでも数える
export function changedText(before, after, noise = []) {
    const known = new Set([...before, ...noise].map(shapeOf));
    return addedItems(before, after, (text) => text)
        .filter((text) => text && (/おすすめ|ヒント/.test(text) || (!known.has(shapeOf(text)) && !UNRELATED.test(text))))
        .join(' / ').slice(0, 80);
}

// 押さずに待つ間に変わった文（changedText の noise に渡す）
export const changedItems = (before, after) => addedItems(before, after, (text) => text);

// after のうち、before にない分（同じものが増えた分も数える）
function addedItems(before, after, keyOf) {
    const rest = before.map(keyOf);
    return after.filter((item) => {
        const at = rest.indexOf(keyOf(item));
        if (at >= 0) rest.splice(at, 1);
        return at < 0;
    });
}

// ヒントの前後の、盤・ボタンの印（{ key, name }。key は要素の見分け、name は class か id）から、増えた印の名前
export function newMarks(before, after) {
    return addedItems(before, after, (mark) => shapeOf(mark.key)).map((mark) => mark.name);
}

// 2回押して使うヒントか。1回目のあと、ボタンの文言が確かめの形（…？）に変わったか、「もう一度押す」の知らせが出た
export function needsSecondPress(labelBefore, labelAfter, said) {
    return (labelAfter !== labelBefore && /[？?]$/.test(labelAfter)) || /もう一度押/.test(said);
}

// ヒントの直後の備考。どれで見つけたかを書く。toast は知らせの文、spoken は変わった読み上げの欄の文、marks は増えた印の名前
export function hintNote({ toast = '', spoken = '', marks = [], twice = false }) {
    const found = [];
    if (toast) found.push(`知らせ（#toast・.toast）：${toast}`);
    if (spoken && !(toast && spoken.includes(toast))) found.push(`読み上げの欄・#message：${spoken}`);
    if (marks.length > 0) {
        const counts = new Map();
        for (const name of marks) counts.set(name, (counts.get(name) ?? 0) + 1);
        found.push(`盤・ボタンの印：${[...counts].slice(0, 4).map(([name, n]) => `${name} ${n}個`).join('、')}`);
    }
    const note = found.length > 0 ? found.join('、') : '知らせも印も見つからない（canvas に描く印は調べられない）';
    return twice ? `2回押した。${note}` : note;
}

// node で終局まで打たせられなかった理由を、分かる言葉にする
export function simulationNote(reason) {
    return reason.includes('操作の記録に席がない')
        ? '全員を CPU にすると、記録が時間の経過だけになって手番がなく、途中で切れない（全員が同時に解く形のゲーム）'
        : reason;
}

export const SHEET = { columns: 8, width: 150, height: 267, label: 30, gap: 8, maxHeight: 15000 };

// 入口のページの札で、名前が切れる・☆ や ? に重なるもの（{ cut: [名前], overlap: [名前] }）を問題の文にする
export function cardProblems({ cut, overlap }) {
    const list = (names) => `${names.slice(0, 3).map((n) => `「${n}」`).join('')}${names.length > 3 ? ` ほか${names.length - 3}件` : ''}`;
    return [
        ...(cut.length > 0 ? [`札の名前が切れる：${list(cut)}`] : []),
        ...(overlap.length > 0 ? [`札の名前がボタンに重なる：${list(overlap)}`] : [])
    ];
}

// 入口のページの小さい字（layout-measure.mjs の smallTextSummary の返り値）の備考。なければ空
export function screenSmallNote(summary, limit) {
    if (!summary || summary.count === 0) return '';
    const examples = summary.examples.map((t) => `「${t.text}」`).join('');
    return `${limit}px 未満の字 ${summary.count}個（最小 ${summary.min.toFixed(1)}px：${examples}）`;
}

// 一覧の画像：count 枚を、画像の高さの上限に収まる組に分ける。返り値は各組の { start, end, width, height }
export function sheetPages(count) {
    const { columns, width, height, label, gap, maxHeight } = SHEET;
    const row = height + label + gap;
    const per = Math.floor((maxHeight - gap) / row) * columns;
    return Array.from({ length: Math.ceil(count / per) }, (_, i) => {
        const start = i * per;
        const end = Math.min(count, start + per);
        return { start, end, width: columns * (width + gap) + gap, height: Math.ceil((end - start) / columns) * row + gap };
    });
}

// 帯の外の切れた字は、数が多いので表に混ぜず、下の節に参考として出す（表として読まれないよう、箇条書きにする）
function clippedSection(rows) {
    const found = rows.filter((r) => r.clipped?.length);
    if (found.length === 0) return [];
    const list = (texts) => `${texts.slice(0, CLIP_LIMIT).map((t) => `「${t}」`).join('、')}${texts.length > CLIP_LIMIT ? ` ほか${texts.length - CLIP_LIMIT}件` : ''}`;
    return ['', '## 参考：帯の外の切れた字', '', ...found.map((r) => `- ${r.game}　${r.scene}　盤の字が切れる：${list(r.clipped)}`)];
}

// 結果の表。rows は { game, scene, image, problems: [文], note, clipped: [文] }
export function formatShots(rows) {
    const cell = (text) => String(text).replaceAll('|', '／').replace(/\s+/g, ' ');
    const missed = rows.filter((r) => r.note?.startsWith('撮れない')).length;
    return ['## 対局の途中と終局の画面', '', ...(missed ? [`撮れない場面：${missed} 件`, ''] : []), '| ゲーム | 場面 | 画像 | 問題 | 備考 |', '|---|---|---|---|---|',
        ...rows.map((r) => `| ${[r.game, r.scene, r.image || '-', r.problems?.join(' / ') || '-', r.note || '-'].map(cell).join(' | ')} |`),
        ...clippedSection(rows)].join('\n');
}

// 動きを止めて撮ったときの備考と問題。moved は止めた動きごとの最終位置との差（px）、tapped は途中で押す前と後の位置の差（押さない場面は null）
export function motionNote({ moved, tapped }) {
    if (moved.length === 0) return '';
    const kept = tapped?.filter((px) => px !== null) ?? [];
    const tap = kept.length > 0 ? `、押した前後の差 最大 ${Math.max(...kept)}px` : '';
    return `止めた動き ${moved.length}、最終位置との差 ${moved.join('・')}px${tap}`;
}

export function motionProblems({ moved, tapped }) {
    if (moved.length === 0) return ['動きが見つからない'];
    const lost = tapped?.filter((px) => px === null).length ?? 0;
    return lost > 0 ? [`押したあとに続かない動きが ${lost}`] : [];
}
