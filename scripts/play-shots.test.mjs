import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseShotArgs, chooseStop, overlapPairs, overlapTexts, barOutside, barOverButtons, spilledTexts, hiddenTexts, partlyHiddenTexts, clippedTexts, framedTexts, unframed, cutTexts, squashedButtons, describeProblems, toastProblems, formatShots, startNote, smallTextNote, ringNote, boardNote, changedText, changedItems, newMarks, needsSecondPress, hintNote, simulationNote, sheetPages, cardProblems, screenSmallNote, parseSizes, revealKind, revealLabel, revealSummary, motionNote, motionProblems, vobacaSave, unionSave, TURNING_SAVES, tapProblems } from './play-shots-rules.mjs';
import { buildSave } from './end-check-rules.mjs';
import { shootScreens } from './play-shots.mjs';
import { fakeClock, loseInput, pointIn, LOSE_INPUTS } from './play-shots-lose.mjs';
import VobacaGame from '../games/vobaca-break/public/js/game.js';
import { runCpuStep, PROFILES } from '../games/vobaca-break/public/js/cpu-player.js';
import { CARDS } from '../games/vobaca-break/public/js/cards.js';
import UnionMatch from '../games/union-arena/public/js/match.js';
import { suggest as unionSuggest } from '../games/union-arena/public/js/cpu-player.js';
import { bpOf as unionBpOf } from '../games/union-arena/public/js/game.js';
import { buttonsFor as unionButtons, onTap as unionTap } from '../games/union-arena/public/js/board.js';
import { CARDS as UNION_CARDS, DECKS as UNION_DECKS } from '../games/union-arena/public/js/cards/index.js';

const players = [{ isCPU: false }, { isCPU: true }];

test('押す所は、幅か高さが 44px に足りないものを問題にする', () => {
    assert.deepEqual(tapProblems([{ label: 'a', width: 46, height: 64 }, { label: 'b', width: 44, height: 44 }]), []);
    assert.deepEqual(tapProblems([{ label: '場札 1', width: 40, height: 60 }]), ['押す所が 44px 未満：場札 1 40×60']);
});
const turns = (n) => Array.from({ length: n }, (_, i) => ({ playerId: i % 2 }));

test('引数は、あるゲームの名前と --out・--site だけ', () => {
    assert.deepEqual(parseShotArgs(['games/go/', 'chess', 'go', '--out', 'x'], ['chess', 'go']), { games: ['go', 'chess'], out: 'x', site: null });
    assert.equal(parseShotArgs(['go', '--images'], ['go']).images, true);
    assert.throws(() => parseShotArgs(['none'], ['go']), /ゲームがありません/);
    assert.throws(() => parseShotArgs([], ['go']), /1つ以上/);
    assert.throws(() => parseShotArgs(['--x'], ['go']), /知らない引数/);
});

test('切る場所は、次がもとの人の席になる、割合に近い番の切れ目', () => {
    assert.deepEqual(chooseStop(turns(20), players, 0.5), { cut: 10, human: 0 });
    assert.deepEqual(chooseStop(turns(20), players, 0.9), { cut: 18, human: 0 });
});

test('もとの人の席の番が近くになければ、ほかの席にする', () => {
    const commands = [{ playerId: 0 }, ...Array.from({ length: 19 }, () => ({ playerId: 1 }))];
    assert.deepEqual(chooseStop(commands, players, 0.5), { cut: 1, human: 1 });
});

test('画面の自分が席0に固定のゲームは、席0の番だけから切り、人の席を替えても名前を入れ替えない', () => {
    const commands = [{ playerId: 0 }, ...Array.from({ length: 19 }, () => ({ playerId: 1 }))];
    assert.deepEqual(chooseStop([...commands, { playerId: 0 }], players, 0.5, 'pokemon-battle'), { cut: 20, human: 0 });
    const saved = { players: [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }] };
    const names = (game) => buildSave(saved, commands, { cut: 1, human: 1 }, 'normal', game).players.map((p) => p.name);
    assert.deepEqual(names('pokemon-battle'), ['あなた', 'CPU']);
    assert.deepEqual(names('go'), ['CPU', 'あなた']);
});

test('決められないときは理由', () => {
    assert.ok(chooseStop(turns(10), [players[0]], 0.5).reason);
    assert.ok(chooseStop([], players, 0.5).reason);
    assert.ok(chooseStop([{}, {}, {}], players, 0.5).reason);
});

test('測った値を問題の文にする', () => {
    const viewport = { width: 375, height: 548 };
    assert.deepEqual(describeProblems({ scrollWidth: 375, buttons: [], texts: [] }, viewport), []);
    const found = describeProblems({ scrollWidth: 400, buttons: [{ axis: 'x', label: 'パス' }, { axis: 'y', label: '投了' }], texts: [['黒', '白']] }, viewport);
    assert.equal(found.length, 4);
    assert.match(found[3], /「黒」と「白」/);
});

test('知らせが盤に重なるか、画面の外に出れば拾う', () => {
    const viewport = { width: 375, height: 548 };
    const board = { left: 10, right: 365, top: 100, bottom: 455 };
    const toast = (top, left = 80) => ({ left, right: left + 200, top, bottom: top + 36 });
    assert.deepEqual(toastProblems({ toast: toast(56), board }, viewport), []);
    assert.deepEqual(toastProblems({ toast: toast(84), board }, viewport), ['知らせが盤に重なる（縦 20px）']);
    assert.deepEqual(toastProblems({ toast: toast(200), board: null }, viewport), []);
    assert.deepEqual(toastProblems({ toast: toast(56, 200), board }, viewport), ['知らせが画面の外に出る']);
});

test('帯の絵だけのボタンのうち、ほかより細くつぶれたものを拾う', () => {
    const icons = (...widths) => widths.map((width, i) => ({ label: `b${i}`, width }));
    assert.deepEqual(squashedButtons(icons(26, 38, 38, 38)), ['b0']);
    assert.deepEqual(squashedButtons(icons(34, 38, 38, 38)), []);
    assert.deepEqual(squashedButtons(icons(20, 38)), []);
});

test('押せない場面があっても、次の restart の場面から続ける', async () => {
    const page = {
        open: async () => {}, renew: () => {}, motion: async () => {},
        evaluate: async (expression) => !String(expression).includes('#nothing'),
        waitFor: async (work) => work()
    };
    const shots = [];
    const rows = [];
    await shootScreens(page, [
        { scene: '一', name: 'a', click: '#nothing' },
        { scene: '二', name: 'b', click: '#ok' },
        { scene: '三', name: 'c', click: '#ok', restart: true }
    ], { add: (scene, note) => rows.push({ game: 'x', scene, note }), shot: async (scene, name) => shots.push(name), size: null });
    assert.deepEqual(shots, ['a-missing', 'c']);
    assert.deepEqual(rows.map((r) => r.scene), ['二']);
    assert.ok(formatShots(rows).includes('撮れない場面：1 件'));
});

test('表では、区切りの記号と改行を消す', () => {
    const table = formatShots([{ game: 'go', scene: '50%', image: 'a.png', problems: ['x|y\nz'], note: '' }]);
    assert.ok(table.includes('| go | 50% | a.png | x／y z | - |'));
});

const box = (el, left, extra = {}) => ({ el, path: [el, 0], block: el, text: `t${el}`, left, top: 0, right: left + 40, bottom: 20, ...extra });

test('文字の範囲が縦横とも3px以上重なる組を拾う', () => {
    const rects = [box(1, 0), box(2, 37)];
    assert.deepEqual(overlapPairs(rects), [{ a: 0, b: 1, x: 38.5, y: 10 }]);
    assert.deepEqual(overlapTexts(rects, overlapPairs(rects)), [['t1', 't2']]);
    assert.deepEqual(overlapPairs([box(1, 0), box(2, 38)]), []);
    assert.deepEqual(overlapPairs([box(1, 0), box(2, 0, { top: 16, bottom: 36 })]), []);
});

test('同じ要素・親子・同じ文の中は拾わない', () => {
    assert.deepEqual(overlapPairs([box(1, 0), box(1, 10)]), []);
    assert.deepEqual(overlapPairs([box(1, 0), box(2, 10, { path: [2, 1, 0] })]), []);
    assert.deepEqual(overlapPairs([box(1, 0), box(2, 10, { block: 1 })]), []);
});

test('重なる文字の知らせは3件まで', () => {
    const texts = [['a', 'b'], ['c', 'd'], ['e', 'f'], ['g', 'h']];
    const [problem] = describeProblems({ scrollWidth: 0, buttons: [], texts }, { width: 375 });
    assert.equal(problem, '文字が重なる：「a」と「b」、「c」と「d」、「e」と「f」 ほか1件');
});

test('帯の文字は、画面の上か親の枠から上下に出たものだけを拾う', () => {
    const rect = (text, top, bottom) => ({ label: '#topbar', text, top, bottom, frameTop: 0, frameBottom: 44 });
    const found = barOutside([rect('中', 12, 30), rect('少し', -2, 16), rect('上', -12, 6), rect('下', 36, 58)]);
    assert.deepEqual(found.map((f) => f.text), ['上', '下']);
});

test('切り取る要素の切れだけを、内側の1件にする', () => {
    const item = (el, extra) => ({ el, path: [el], label: `.e${el}`, text: `t${el}`, clips: true, scrollWidth: 100, clientWidth: 100, centered: false, left: 0, textLeft: 0, ...extra });
    const found = cutTexts([
        item(1, { scrollWidth: 140 }),
        item(2, { path: [2, 1], scrollWidth: 120 }),
        item(3, { scrollWidth: 140, clips: false }),
        item(4, { centered: true, textLeft: -20 }),
        item(5, { scrollWidth: 101 })
    ]);
    assert.deepEqual(found, [{ label: '.e2', text: 't2' }, { label: '.e4', text: 't4' }]);
});

test('帯の問題の文', () => {
    const [outside, cut] = describeProblems({ scrollWidth: 0, buttons: [], texts: [], outside: [{ label: 'header', text: '点' }], cut: [{ label: '#status', text: 'あなたの番' }] }, { width: 375 });
    assert.equal(outside, '帯の文字が上下にはみ出す：header「点」');
    assert.equal(cut, '帯の文字が切れる：#status「あなたの番」');
});

test('帯の文字が、自分を含まないボタンの上に乗っていれば拾う', () => {
    const buttons = [{ left: 100, right: 134, top: 0, bottom: 34 }];
    const text = (name, left, right, inside = []) => ({ label: '#opp', text: name, left, right, top: 8, bottom: 26, inside });
    const found = barOverButtons([text('乗る', 90, 112), text('触れるだけ', 80, 102), text('離れる', 40, 60), text('ボタンの中', 104, 130, [0])], buttons);
    assert.deepEqual(found, [{ label: '#opp', text: '乗る' }]);
    const base = { scrollWidth: 375, buttons: [], texts: [] };
    assert.deepEqual(describeProblems({ ...base, covered: found }, { width: 375, height: 548 }), ['帯の文字がボタンに重なる：#opp「乗る」']);
    assert.deepEqual(describeProblems(base, { width: 375, height: 548 }), []);
});

test('portal は --site と一緒に受け付ける', () => {
    assert.deepEqual(parseShotArgs(['portal', 'go', '--site', '_site'], ['go']).games, ['portal', 'go']);
    assert.throws(() => parseShotArgs(['portal'], ['go']), /--site/);
});

test('入口のページの札と小さい字の文', () => {
    assert.deepEqual(cardProblems({ cut: [], overlap: [] }), []);
    assert.deepEqual(cardProblems({ cut: ['a', 'b', 'c', 'd'], overlap: ['e'] }), ['札の名前が切れる：「a」「b」「c」 ほか1件', '札の名前がボタンに重なる：「e」']);
    assert.equal(screenSmallNote(null, 11), '');
    assert.equal(screenSmallNote({ count: 2, min: 8, examples: [{ text: 'x' }] }, 11), '11px 未満の字 2個（最小 8.0px：「x」）');
});

test('場面の指定は空白かカンマ区切り。空なら指定なし', () => {
    assert.deepEqual(parseShotArgs(['go', '--scenes', 'title, help title'], ['go']).scenes, ['title', 'help']);
    assert.equal('scenes' in parseShotArgs(['go', '--scenes', ''], ['go']), false);
    assert.throws(() => parseShotArgs(['go', '--scenes', 'x'], ['go']), /知らない場面/);
    assert.throws(() => parseShotArgs(['go', '--scenes'], ['go']), /値がありません/);
});

test('開始のボタン・盤・枠の位置の備考', () => {
    const viewport = { width: 360, height: 640 };
    const rect = (top, bottom) => ({ left: 10, right: 100, top, bottom });
    assert.equal(startNote(rect(500, 544), viewport), '開始のボタンは画面の中');
    assert.equal(startNote(rect(620, 664), viewport), '開始のボタンが画面の外（下に 24px）');
    assert.equal(startNote(null, viewport), '開始のボタンが見つからない');
    assert.equal(boardNote(rect(100, 700), viewport), '盤が画面の外（下に 60px）');
    assert.equal(boardNote(rect(100, 500), viewport), '盤は画面の中');
    const ring = { left: 7, right: 103, top: 97, bottom: 143 };
    assert.equal(ringNote(ring, [rect(100, 140)], viewport), '枠は押す所の上');
    assert.match(ringNote(ring, [rect(0, 640)], viewport), /ずれている/);
    assert.match(ringNote({ ...ring, bottom: 700 }, [], viewport), /画面の外/);
});

test('小さい字と、変わった知らせの文', () => {
    assert.equal(smallTextNote([{ text: 'a', size: 9 }]), '');
    assert.equal(smallTextNote([{ text: 'a', size: 8 }, { text: 'b', size: 6.25 }]), '9px 未満の字 2個（最小 6.3px：「b」「a」）');
    assert.equal(changedText(['あなたの番', ''], ['あなたの番', '3を置く']), '3を置く');
    assert.equal(changedText(['a', 'a'], ['a', '']), '');
});

test('一覧の画像は、高さの上限で分ける', () => {
    assert.deepEqual(sheetPages(0), []);
    assert.equal(sheetPages(9)[0].height, 2 * 305 + 8);
    const pages = sheetPages(800);
    assert.equal(pages.length, 3);
    assert.equal(pages.at(-1).end, 800);
    assert.ok(pages.every((p) => p.height <= 15000));
});

test('ヒントの前後で増えた印と、2回押しの見分け', () => {
    const mark = (key, name = '.recommended') => ({ key, name });
    assert.deepEqual(newMarks([mark('a', '.hint')], [mark('a', '.hint'), mark('b'), mark('b')]), ['.recommended', '.recommended']);
    assert.deepEqual(newMarks([mark('a')], [mark('a')]), []);
    assert.equal(needsSecondPress('ヒント', '+10秒？', ''), true);
    assert.equal(needsSecondPress('ヒント', 'ヒント', 'もう一度押すとヒント（1点減ります）'), true);
    assert.equal(needsSecondPress('ヒント', 'ヒント（残り2）', '3を置く'), false);
});

test('ヒントの備考は、どれで見つけたかを書く', () => {
    assert.equal(hintNote({ toast: '右上', spoken: '右上' }), '知らせ（#toast・.toast）：右上');
    assert.equal(hintNote({ marks: ['.recommended', '.recommended'], twice: true }), '2回押した。盤・ボタンの印：.recommended 2個');
    assert.equal(hintNote({ spoken: '3を置く' }), '読み上げの欄・#message：3を置く');
    assert.match(hintNote({}), /見つからない/);
    assert.match(simulationNote('操作の記録に席がない'), /同時に解く/);
    assert.equal(simulationNote('途中で止まる'), '途中で止まる');
});

test('画面の大きさの指定は、決めた範囲の整数だけ', () => {
    assert.deepEqual(parseShotArgs(['go', '--size', '390x844  360x640 390x844'], ['go']).sizes, [{ width: 390, height: 844 }, { width: 360, height: 640 }]);
    assert.equal('sizes' in parseShotArgs(['go', '--size', ''], ['go']), false);
    assert.throws(() => parseShotArgs(['go', '--size'], ['go']), /値がありません/);
    for (const bad of ['390', '390x', '199x844', '390x299', '2001x844', '390x2001', '390.5x844', '390x844;ls']) assert.throws(() => parseSizes(bad), /画面の大きさ/, bad);
});

test('演出の種類は、自分の札と、相手のイベントとスキルを1枚ずつ', () => {
    assert.equal(revealKind({ classes: 'rv-panel karasuno enter', text: 'あなた キャラ' }), 'own');
    assert.equal(revealKind({ classes: 'rv-panel nekoma event', text: 'CPU イベント' }), 'foe:event');
    assert.equal(revealKind({ classes: 'rv-panel nekoma skill', text: 'CPU スキル' }), 'foe:skill');
    assert.equal(revealKind({ classes: 'rv-panel nekoma enter', text: 'CPU キャラ' }), null);
    assert.equal(revealKind({ classes: 'rv-panel karasuno skill', text: 'あなた スキル' }, ['own']), null);
});

test('撮れなかった演出の備考に、手数と回数と理由を出す', () => {
    assert.equal(revealLabel({ classes: 'rv-panel x enter', text: 'CPU' }), 'foe:ほか');
    assert.equal(revealSummary({ moves: 3, seen: { own: 2 }, reason: '終局' }), '打った手 3、見えた演出：own 2回、終わった理由：終局');
    assert.ok(revealSummary({ moves: 0, seen: {}, reason: '時間切れ' }).includes('なし'));
});

test('バボカの撮影用の保存は、狙った場面で止まる', () => {
    const stops = {
        board: ['enter'], boardRev: ['enter'], cost: ['skill'], recall: ['choose', 'recall'], bottom: ['choose', 'bottom'],
        option: ['choose', 'option'], pay: ['choose', 'pay'], reveal: ['choose', 'reveal'],
        recover: ['choose', 'recover'], draw: ['choose', 'draw'], drop: ['choose', 'drop'], tax: ['enter'], mixed: ['enter']
    };
    for (const [name, [wait, kind]] of Object.entries(stops)) {
        const { players: seats, options, commands } = vobacaSave(name);
        const { match } = VobacaGame.replay(seats, options, commands);
        assert.deepEqual([match.turn, match.wait, match.choice?.kind], [0, wait, kind], name);
    }
});

test('バボカの単品の場面：帯は手札が増えると捨てる番、大きい表示は相手がこれから単品を出す', () => {
    const replay = (name) => {
        const { players: seats, options, commands } = vobacaSave(name);
        return VobacaGame.replay(seats, options, commands);
    };
    assert.ok(replay('tax').match.now.tax > 0);
    const game = replay('boosterPlay');
    const seen = game.plays.at(-1)?.seq ?? 0;
    runCpuStep(game, 1, PROFILES.easy);
    const play = game.plays.at(-1);
    assert.equal(play.seq, seen + 1);
    assert.ok(play.cards.some((code) => CARDS[code].no.startsWith('HV-P')));
});

test('ユニオンアリーナの撮影用の保存は、狙った場面で止まる', () => {
    const replay = (name) => UnionMatch.replay(unionSave(name), { cards: UNION_CARDS, decks: UNION_DECKS });

    const board = replay('board');
    const me = board.state.players[0];
    const field = [...me.front, ...me.energy];
    assert.deepEqual([board.actor(), board.state.pending], [0, null]);
    assert.ok(field.some((card) => card.under?.length), 'レイドの重なり');
    assert.ok(field.some((card) => card.rested), 'レスト');
    assert.ok(me.front.some((card) => !card.rested), 'アクティブ');
    assert.ok(field.some((card) => UNION_CARDS[card.id].type === 'character' && unionBpOf(board.state, card) !== UNION_CARDS[card.id].bp), 'BP の増減');

    for (const name of ['enter', 'event']) {
        const match = replay(name);
        assert.deepEqual([match.actor(), match.state.pending], [1, null], name);
        const action = unionSuggest(match, 1, 'easy');
        assert.equal(action.type, 'play', name);
        assert.ok(match.applyCommand(1, action));
        assert.equal(match.plays.at(-1).kind, name);
    }

    const trigger = replay('trigger');
    const { pending } = trigger.state;
    assert.deepEqual([pending.player, pending.kind, pending.count], [0, 'life', 1]);
    assert.ok(trigger.applyCommand(0, { type: 'answer', choice: pending.id, picks: [pending.options[0]] }));
    assert.deepEqual([trigger.state.pending.player, trigger.state.pending.kind], [1, 'trigger']);
});

test('ヒントと関係のない変化は、「出た」と数えない', () => {
    assert.equal(changedText(['残り 0:59', ''], ['残り 0:58', '']), '');
    assert.equal(changedText([''], ['CPU1の番です']), '');
    assert.equal(changedText([''], ['CPU2が考えています…']), '');
    assert.equal(changedText(['山 12枚'], ['山 11枚']), '');
    assert.equal(changedText(['おすすめ：E10'], ['おすすめ：E11']), 'おすすめ：E11');
    assert.deepEqual(changedItems(['波 1', 'x'], ['波 2', 'x']), ['波 2']);
    assert.equal(changedText(['波 2'], ['波 3', '右へ'], ['波 2']), '右へ');
    assert.deepEqual(newMarks([{ name: '.advice', key: 'P advice 残り3' }], [{ name: '.advice', key: 'P advice 残り2' }]), []);
});

test('分かれ目の撮影用の保存は、そのまま再生できて、投了できる', async () => {
    for (const [game, save] of Object.entries(TURNING_SAVES)) {
        const { default: Game } = await import(`../games/${game}/public/js/game.js`);
        const replayed = Game.replay(save.players, save.options, save.commands);
        assert.equal(replayed.commands.length, save.commands.length, game);
        assert.ok(replayed.applyCommand(save.commands.length % 2, { type: 'resign' }), game);
    }
});

test('ユニオンアリーナの動きの撮影：札を押すと、決めた番号のボタンで札が出る・移動する', () => {
    for (const [name, uid, button, label] of [['play', 16, 1, 'エナジーへ出す'], ['move', 11, 0, '移動（1体）']]) {
        const view = UnionMatch.replay(unionSave(name), { cards: UNION_CARDS, decks: UNION_DECKS }).view(0);
        const ctx = { view, cards: UNION_CARDS, sel: {}, can: true };
        unionTap(uid, ctx);
        assert.equal(unionButtons(ctx)[button].label, label);
    }
});

test('動きを止めた撮影の備考と問題', () => {
    assert.deepEqual(motionProblems({ moved: [], tapped: null }), ['動きが見つからない']);
    assert.equal(motionNote({ moved: [], tapped: null }), '');
    assert.equal(motionNote({ moved: [52, 0], tapped: [0, 1] }), '止めた動き 2、最終位置との差 52・0px、押した前後の差 最大 1px');
    assert.deepEqual(motionProblems({ moved: [52], tapped: [null] }), ['押したあとに続かない動きが 1']);
    assert.deepEqual(motionProblems({ moved: [52], tapped: null }), []);
});

// 実時間で進む分は呼ばない（setInterval は控えるだけ）の、ページの代わり
const fakeWindow = () => ({ performance: { now: () => 0 }, Date: { now: () => 1000 }, setTimeout: () => 0, setInterval: () => 0 });

test('lose の時計：タイマーは早い順に、描画の予約はコマごとに呼ぶ', () => {
    const page = fakeWindow();
    fakeClock(page);
    const seen = [];
    page.setTimeout(() => seen.push('b'), 40);
    page.setTimeout((name) => seen.push(name), 10, 'a');
    const cleared = page.setTimeout(() => seen.push('x'), 20);
    page.clearTimeout(cleared);
    let frames = 0;
    const frame = () => { frames++; page.requestAnimationFrame(frame); };
    page.requestAnimationFrame(frame);
    assert.equal(page.__clock.advance(160), 160);
    assert.deepEqual(seen, ['a', 'b']);
    assert.equal(frames, 10);
    assert.equal(page.performance.now(), 160);
    assert.equal(page.Date.now(), 1160);
});

test('lose の時計：くり返しのタイマーは、止めるまで呼ぶ', () => {
    const page = fakeWindow();
    fakeClock(page);
    let count = 0;
    const id = page.setInterval(() => count++, 100);
    page.__clock.advance(1000);
    assert.equal(count, 10);
    page.clearInterval(id);
    page.__clock.advance(1000);
    assert.equal(count, 10);
});

test('lose の押し方：決めていないゲームは何もしない。位置は枠の中の割合', () => {
    assert.equal(loseInput('hedgehog-road'), null);
    assert.equal(loseInput('pinball'), LOSE_INPUTS.pinball);
    assert.deepEqual(pointIn({ left: 10, top: 20, width: 100, height: 200 }, [0.5, 0.25]), { x: 60, y: 70 });
});

const clip = (more = {}) => ({ x: 'hidden', y: 'hidden', left: 0, right: 50, top: 0, bottom: 20, ...more });
const word = (text, more = {}) => ({ text, left: 0, right: 60, top: 2, bottom: 18, clips: [clip()], ...more });

test('帯の外の字は、端が 2px より出るか、行の中ほどが外にあるものを拾う', () => {
    assert.deepEqual(clippedTexts([word('ビンゴの名手')]), ['ビンゴの名手']);
    assert.deepEqual(clippedTexts([word('収まる', { right: 52 })]), []);
    // 行の高さより字の箱が少し大きいだけのもの
    assert.deepEqual(clippedTexts([word('行', { right: 40, top: -3, bottom: 23 })]), []);
    // line-clamp で消えた行
    assert.deepEqual(clippedTexts([word('3行目の説明文', { right: 40, top: 22, bottom: 38 })]), ['3行目の説明文']);
    // 内側の親は収まっていても、外側の欄の端で欠ける
    assert.deepEqual(clippedTexts([word('CPU2', { clips: [clip({ right: 100 }), clip()] })]), ['CPU2']);
});

test('送れる欄の中、読み上げ専用の要素、丸ごと横の外にある字は拾わない', () => {
    assert.deepEqual(clippedTexts([word('送れる', { clips: [clip({ x: 'auto', y: 'auto' }), clip()] })]), []);
    assert.deepEqual(clippedTexts([word('読み上げ', { clips: [clip({ right: 1, bottom: 1 })] })]), []);
    assert.deepEqual(clippedTexts([word('次の札', { left: 60, right: 90 })]), []);
});

test('同じ文は1回にまとめ、短い文と数字を先に並べる', () => {
    assert.deepEqual(clippedTexts([word('長い長い説明の文'), word('CPU2'), word('長い長い説明の文'), word('12 / 345')]), ['CPU2', '12 / 345', '長い長い説明の文']);
});

test('切れた字は、表の列を変えずに、下の節に10件まで出す', () => {
    const rows = [{ game: 'bingo', scene: '50%', image: 'a.png', clipped: Array.from({ length: 12 }, (_, i) => `名${i}`) }, { game: 'x', scene: 's', clipped: [] }];
    const text = formatShots(rows);
    assert.match(text, /\| bingo \| 50% \| a\.png \| - \| - \|/);
    assert.match(text, /## 参考：帯の外の切れた字\n\n- bingo　50%　盤の字が切れる：「名0」.*「名9」 ほか2件$/);
    assert.ok(!formatShots([rows[1]]).includes('参考'));
});

test('ボタンの字は、箱から 2px より出たものを、問題の文にする', () => {
    const box = { left: 0, right: 40, top: 0, bottom: 44 };
    const word = (text, more = {}) => ({ label: '#bingo', text, left: 4, right: 36, top: 12, bottom: 32, box, ...more });
    assert.deepEqual(spilledTexts([word('収まる'), word('端', { right: 42, top: -2 })]), []);
    assert.deepEqual(spilledTexts([word('ビンゴ！', { top: -5 }), word('ビンゴ！', { bottom: 49 })]), [{ label: '#bingo', text: 'ビンゴ！' }]);
    assert.deepEqual(describeProblems({ scrollWidth: 320, buttons: [], texts: [], inButtons: [word('ギア', { left: -3 })] }, { width: 320, height: 568 }),
        ['ボタンの字が箱からはみ出す：#bingo「ギア」']);
});

test('隠れて読めない文は、点の半分以上が覆われたものだけを拾う。窓・知らせ・演出・手札の隣・送れる帯は数えない', () => {
    const cover = (extra) => ({ window: false, notice: false, moving: false, fanned: false, scrollable: false, ...extra });
    const item = (text, points) => ({ label: '#guide', text, points });
    assert.deepEqual(hiddenTexts([item('覆われた案内', [cover(), cover(), null, null])]), [{ label: '#guide', text: '覆われた案内' }]);
    assert.deepEqual(hiddenTexts([item('少しだけ', [cover(), null, null, null]), item('覆いなし', [null, null])]), []);
    for (const key of ['window', 'notice', 'moving', 'fanned', 'scrollable']) {
        assert.deepEqual(hiddenTexts([item(key, [cover({ [key]: true }), cover({ [key]: true })])]), [], key);
    }
    assert.deepEqual(describeProblems({ scrollWidth: 320, buttons: [], texts: [], hidden: [item('金を選ぶ', [cover()])] }, { width: 320, height: 568 }),
        ['文が隠れて読めない：#guide「金を選ぶ」']);
});

test('一時的な手のまとめと、閉じられるはじめの案内は、隠れた文の知らせに数えない', async () => {
    const { readFileSync } = await import('node:fs');
    const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
    const notices = read('./play-shots.mjs').match(/const NOTICES = '(.*)';/)[1].split(', ');
    assert.ok(notices.includes('.round-recap') && notices.includes('.fs-card') && notices.includes('.fs-ring'));
    assert.match(read('../packages/ui-parts/src/round-recap.js'), /className = 'round-recap'/);
    assert.match(read('../packages/ui-parts/src/first-steps.js'), /className = 'fs-card'/);
    assert.match(read('../packages/ui-parts/src/first-steps.js'), /className = 'fs-ring'/);
});

test('覆いが2割以上で半分未満の文は、短い文も数字も、別の見出しで出す', () => {
    const cover = { window: false, notice: false, moving: false, fanned: false, scrollable: false };
    const item = (text, covered) => ({ label: 'b', text, points: Array.from({ length: 10 }, (_, i) => (i < covered ? cover : null)) });
    assert.deepEqual(partlyHiddenTexts([item('4', 2), item('CPU3の番です', 4)]), [{ label: 'b', text: '4' }, { label: 'b', text: 'CPU3の番です' }]);
    assert.deepEqual(partlyHiddenTexts([item('1割', 1), item('半分', 5)]), []);
    const piece = { ...cover, piece: true };
    assert.deepEqual(partlyHiddenTexts([{ label: 'b', text: '駒の下', points: [piece, piece, null, null, null, null, null, null, null, null] }]), []);
    assert.deepEqual(describeProblems({ scrollWidth: 320, buttons: [], texts: [], hidden: [item('4', 2)] }, { width: 320, height: 568 }), ['文の一部が隠れる：b「4」']);
});

const boxed = (text, more = {}, frame = {}) => ({ label: '.t', text, left: 10, right: 50, top: 0, bottom: 20, moving: false, clips: [{ x: 'hidden', y: 'hidden', left: 0, right: 60, top: 0, bottom: 20, ellipsis: false, clamp: false, ...frame }], ...more });
const names = (items) => framedTexts(items).map((item) => item.text);

test('枠の外へ縦か横に2割以上出た字を拾う', () => {
    assert.deepEqual(names([boxed('収まる'), boxed('少し', { top: 2, bottom: 22 }), boxed('下が欠ける', {}, { bottom: 12 }), boxed('上が欠ける', {}, { top: 8 }), boxed('右が欠ける', {}, { right: 40 })]),
        ['下が欠ける', '上が欠ける', '右が欠ける']);
});

test('送れる欄、省略した向き、演出中、閉じた欄、丸ごと外の字は拾わない', () => {
    assert.deepEqual(names([
        boxed('送れる', {}, { bottom: 12, y: 'auto' }),
        boxed('三点', {}, { right: 30, ellipsis: true }),
        boxed('行数', {}, { bottom: 12, clamp: true }),
        boxed('演出', { moving: true }, { bottom: 12 }),
        boxed('閉じた', {}, { bottom: 0 }),
        boxed('待機', { left: 70, right: 110 }),
    ]), []);
});

test('枠で切れた字は問題の列に出し、隠れた文と参考の節には重ねない', () => {
    const framed = [{ label: '.a', text: '狩り場' }, { label: '.b', text: '森' }];
    const hidden = [{ label: '.b', text: '森', points: [{}, {}] }];
    const problems = describeProblems({ scrollWidth: 100, buttons: [], texts: [], hidden, framed }, { width: 100, height: 100 });
    assert.deepEqual(problems, ['文が隠れて読めない：.b「森」', '枠で字が切れる：.a「狩り場」']);
    assert.deepEqual(unframed(['狩り場', '説明'], framed), ['説明']);
});
