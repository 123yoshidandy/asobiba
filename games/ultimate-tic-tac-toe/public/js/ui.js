/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 盤は3×3の小盤が3×3で並んだ大盤（board-svg.js）。次に打てる小盤が金色に光る。打てるマスを押すと印を置く。ヒントは金の輪と★
 * - 取った小盤には大きな印がかぶさり、引き分けの小盤は灰色になる
 * - 小盤を3つ並べたら、並んだ小盤を金の輪で囲んで知らせる
 */

import { X, O, markOf, boardName, emptyCells, computeOwners, bigWinner, normalizeRule, isPlayableBoard } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, markSvg, MARK_NAME, MARK_SHAPE } from './art.js';
import { boardSvg } from './board-svg.js';
import { pic } from './help-pictures.js';
import { music } from './music.js';
import { BLIND_LABELS, normalizeBlind, blindChoices, nextBlind, activeBlind, stoneVisible } from './blind.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'ultimate-tic-tac-toe.settings';
const RULE_OPTIONS = [{ value: 'normal', label: 'ふつう' }, { value: 'open', label: '取った盤にも置ける' }, { value: 'heavy', label: '真ん中は2枚分' }];
const RESULT_DELAY_MS = 1300;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき

function loadSettings() {
    const defaults = { mode: 'cpu', level: 'normal', color: 1, blind: 'off', rule: 'normal' };
    try {
        const saved = loadJson(SETTINGS_KEY, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            blind: normalizeBlind(saved.blind),
            rule: normalizeRule(saved.rule),
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2].includes(saved.color) ? saved.color : defaults.color
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// タイトルの絵：朱が左上・真ん中・右下の小盤を取った盤（小盤ごとの9文字。X 朱・O 藍）
const TITLE_BOARDS = {
    0: 'XOOOXO..X', 1: 'OXO..X.O.', 2: 'O.X.O....',
    3: '.XO.....O', 4: 'XXXOO....', 5: 'X....O...',
    6: '.O.......', 7: 'X.O.XO...', 8: 'OXXXXOOXO'
};

const titleCells = () => {
    const cells = emptyCells();
    Object.entries(TITLE_BOARDS).forEach(([b, text]) => [...text].forEach((ch, c) => { cells[Number(b) * 9 + c] = ch === 'X' ? X : ch === 'O' ? O : 0; }));
    return cells;
};

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hintCmd = null;
        this.view = null;
        this.lastSeq = 0;
        this.review = createReview({ fields: ['cells', 'owners', 'current', 'forced', 'counts', 'lastMove', 'winLine', 'ply'] });
        this.anim = -1;          // 打ったばかりのマス
        this.resultTimer = null;
        this.resultShown = false;
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: '超三目並べ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [clockSetting(FISCHER_PRESETS), { key: 'rule', label: '決まり', options: RULE_OPTIONS }, cpuLevelSetting()],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => {
                this.stopGame();
                this.showTitle();
            }
        });
        this.bindStatic();
        // 動きを減らす設定：CSS の動きの長さに倍率（1 か 0）を掛ける
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
        this.renderTitleArt();
        this.renderHelp();
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.stopGame();
        $('#screen-game').hidden = true;
        $('#screen-title').hidden = false;
        $('#resume').hidden = !peekSavedGame();
        $('#start').className = $('#resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('#online-button').hidden = !this.online.available;
        this.renderSetup();
    }

    startGame(setup) {
        let controller;
        try {
            controller = new LocalGameController(setup, {
                onUpdate: () => this.onControllerUpdate(),
                onError: (message) => this.onControllerError(message)
            });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    onControllerUpdate() {
        // ヒントを出している間は、今の場面のおすすめに出し直す
        if (this.hintCmd) this.hintCmd = this.controller.hint();
        this.render();
    }

    onControllerError(message) {
        music.play('error');
        this.toast(message);
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id は始めた時刻から作る（同じ対戦を2回数えない）。2人で1台を使う対戦は送らない
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || this.hotseat(view) || !controller.game.options.startedAt) return;
        const outcome = view.winner === null ? 'draw' : view.winner === view.you ? 'win' : 'loss';
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.startedAt}`, outcome });
    }

    // 同じ端末で2人が交代で打つ遊び方か（オンラインは、それぞれの端末で自分の席だけを打つ）
    hotseat(view) {
        return !this.controller?.isOnline && view.players.every(p => !p.isCPU);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.hintCmd = null;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.review.reset();
        this.anim = -1;
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        const { mode, level, color, rule } = this.settings;
        const players = mode === 'two'
            ? [{ name: 'プレイヤー1', isCPU: false }, { name: 'プレイヤー2', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        this.startGame({ players, options: { startedAt: Date.now(), ...(rule !== 'normal' ? { rule } : {}) } });
    }

    // 「もう一度」は、終わった対局と同じ人数・相手・強さ・先後で始める（タイトルの選びは変えない）
    playAgain() {
        if (!this.controller) return this.newGame();
        this.startGame(this.controller.rematchSetup());
    }

    stopGame() {
        this.review.reset();
        this.controller?.stop();
        this.controller = null;
        this.hintCmd = null;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        $('#screen-game').addEventListener('click', (event) => {
            const delta = reviewStepOf(event);
            if (delta) this.stepReview(delta);
        });
        const pick = (selector, key, parse = (v) => v) => $(selector).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        pick('#mode', 'mode');
        pick('#blind', 'blind');
        $('#blind-toggle').addEventListener('click', () => this.cycleBlind());
        pick('#cpu-level', 'level');
        pick('#color', 'color', Number);
        pick('#rule', 'rule');
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startGame(saved);
            else {
                notifyBrokenSave();
                this.showTitle();
            }
        });
        $('#again').addEventListener('click', () => {
            if (this.controller?.isOnline) {
                $('#result').close();
                this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
                return;
            }
            this.playAgain();
        });
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#result-board').addEventListener('click', () => $('#result').close());
        // 盤の画面の「もう一度」は、結果の窓のボタンと同じ処理
        $('#again-board').addEventListener('click', () => $('#again').click());
        $('#result-open').addEventListener('click', () => this.showResult());
        // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#undo').addEventListener('click', () => this.undo());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            // 窓の中の余白では閉じない。外側（背景）を押したときだけ閉じる
            dialog.addEventListener('click', event => {
                if (event.target !== dialog) return;
                const box = dialog.getBoundingClientRect();
                if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
            });
        });
        $('#board').addEventListener('click', (event) => {
            const cell = event.target.closest('[data-sq]');
            if (cell) this.onCell(Number(cell.dataset.sq));
        });
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn;
    }

    onCell(sq) {
        if (!this.myTurn()) return;
        const v = this.view;
        if (v.cells[sq]) {
            music.play('error');
            this.toast('そのマスには印があります');
            return;
        }
        if (!v.moves.includes(sq)) {
            music.play('error');
            this.toast(v.forced >= 0 ? `${boardName(v.forced)}に打ちます（光っている小盤）` : 'その小盤には打てません');
            return;
        }
        this.hintCmd = null;
        this.controller?.send({ type: 'place', sq });
    }

    undo() {
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
    }

    // ---- 目隠し ----

    // いまの場面で使う目隠し（終わったら全部見せる。オンラインでは使わない）
    blindNow(view) {
        return activeBlind(this.settings.blind, { over: view.over, online: Boolean(this.controller?.isOnline), twoPlayers: this.hotseat(view) });
    }

    cycleBlind() {
        if (!this.view || this.controller?.isOnline) return;
        const two = this.hotseat(this.view);
        this.settings.blind = nextBlind(activeBlind(this.settings.blind, { twoPlayers: two }), two);
        saveSettings(this.settings);
        music.play('select');
        this.render();
        this.toast(BLIND_LABELS[this.settings.blind]);
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, level, color, rule } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        // 2人で1台では「相手を隠す」は選べない
        if (mode === 'two' && this.settings.blind === 'rival') this.settings.blind = 'latest';
        mark('#blind', this.settings.blind);
        document.querySelectorAll('#blind button').forEach(b => { b.disabled = !blindChoices(mode === 'two').includes(b.dataset.value); });
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#rule', rule);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 盤全体の小さな絵。朱が、左上から右下の斜めに小盤を3つ取った場面
    renderTitleArt() {
        const cells = titleCells();
        const owners = computeOwners(cells);
        $('#title-art').innerHTML = boardSvg({ cells, owners, winBoards: bigWinner(owners)?.line ?? [], label: '朱が小盤を斜めに3つ取った大盤' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>3×3 の小さな盤（<b>小盤</b>）が、3×3 で並んだ大きな盤です。小盤を取り、取った小盤を、大盤で三目に並べた方が勝ちです。朱（×）と藍（○）が交互に、小盤のマスへ印を置きます。小盤の中で三目（縦・横・斜めに3つ）を作るとその小盤を<b>取れます</b>。朱が先手です。</p>
            ${pic('goal')}
            <h3>打つ小盤</h3>
            <p>打ったマスの、<b>小盤の中の位置</b>が、次の人が打つ<b>大盤の中の位置</b>になります。例えば、小盤の右上に打ったら、次の人は大盤の右上の小盤に打ちます。次に打てる小盤は、金色に光ります。最初の1手だけは、どこに打ってもかまいません。</p>
            ${pic('send')}
            <h3>小盤を取る</h3>
            <p>小盤の中で自分の印を3つ並べると、その小盤を取ります。取った小盤には大きな印がかぶさり、もう打てません。</p>
            ${pic('take')}
            <h3>どこでも打てる</h3>
            <p>送り先の小盤が、すでに取られているか、埋まっているときは、決まっていない<b>どの小盤にでも</b>打てます。</p>
            ${pic('free')}
            <h3>引き分け</h3>
            <p>小盤が三目なしで埋まると、引き分けの小盤になります。どちらの取り分にもならず、もう打てません。決まっていない小盤がなくなっても、大盤で三目が出ていなければ、ゲームは引き分けです。</p>
            ${pic('drawn')}
            <h3>決まりを選ぶ</h3>
            <p>タイトル画面（オンラインはロビー）で選びます（はじめは、ふつう）。<b>取った盤にも置ける</b>では、どこにでも打てる番に、取った小盤の空きマスも選べます（持ち主は変わりません）。取った小盤へ送られたときは、そこにも、ほかの小盤にも置けます。</p>
            <p><b>真ん中は2枚分</b>では、三目が出ないまま終わったとき、取った小盤の数の多いほうの勝ちです。真ん中の小盤は2枚に数えます。同じなら引き分けです。</p>
            <h3>コツ</h3>
            <p>どのマスに打つかは、「次に相手がどの小盤に打つか」を決めることでもあります。相手が小盤を取れる小盤へ送り込まないように。逆に、相手を取られた小盤へ送れば、相手に好きな小盤を選ばせてしまいます。</p>
            ${pic('danger')}
            <h3>操作</h3>
            <p>光っている小盤の、置けるマスを押すと、印を置きます。最後に置いた印には白い輪が付きます。上の帯の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。電球は、おすすめの手を教えます。待ったとヒントは、ひとりや2人で1台のときだけです。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。</p>
            <h3 data-tab="目隠し">目隠し</h3>
            <p>タイトル画面か、対局中の目のボタンで選びます。<b>直前だけ見える</b>は、直前の手の印だけが見えます。<b>相手を隠す</b>（CPU 戦だけ）は、自分の印は見えたまま、相手は直前の手だけが見えます。取った小盤の大きな印は見えます。終わると全部見えます。見え方だけの設定で、CPU は盤面を見て打ちます。オンライン対戦では使えません。</p>
            <h3>CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。やさしいはほとんど思いつきで置きます。ふつうは、自分の手と相手の返しの2手を読みますが、ときどき見落とします。つよいは、たくさんの試合を最後まで試して、勝ちの多い手を選びます。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        this.review.record(view);
        this.playEvents(view, prev);
        this.renderPlayers(view);
        this.renderStatus(view);
        this.renderBoard(view);
        $('#undo').disabled = !view.canUndo;
        // ヒントと「一手戻す」はローカル対戦だけ
        $('#undo').hidden = Boolean(this.controller.isOnline);
        $('#blind-toggle').hidden = Boolean(this.controller.isOnline) || view.over;
        $('#blind-toggle').setAttribute('aria-pressed', String(this.settings.blind !== 'off'));
        $('#hint').hidden = Boolean(this.controller.isOnline) || view.over;
        // 終局のあとは、使えなくなるヒントの代わりに「もう一度」「結果」を出す（結果を閉じて盤を見ても戻れる）
        $('#again-board').hidden = !view.over || Boolean(this.controller.lobby?.spectator);
        $('#result-open').hidden = !view.over;
        if (!view.over) this.resultShown = false;
        if (view.over && !$('#result').open && !this.resultTimer && !this.resultShown) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
        // 終局のあとの見返し
        const review = this.review.status(view, !this.controller.isOnline);
        paintReviewButtons($('#screen-game'), review);
        if (review?.reviewing) $('#status').textContent = reviewLabel(review);
    }

    // delta 手進む（負なら戻る）。盤などの表示だけを変え、音や演出は出し直さない
    stepReview(delta) {
        const controller = this.controller;
        if (!controller || !this.view?.over) return;
        this.review.step(delta, controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null)));
        // 見返し始めたら、結果の窓はあとから出さない
        this.resultTimer?.();
        this.resultTimer = null;
        this.resultShown = true;
        this.hintCmd = null;
        this.render();
    }

    // 席の呼び名（CPU 戦は「あなた」「CPU」、2人で遊ぶときは「プレイヤー1」「プレイヤー2」）
    nameOf(seat) {
        return this.view.players[seat].name;
    }

    renderPlayers(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const xSeat = view.xSeat ?? 0;
        $('#players').innerHTML = [0, 1].map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            // オンラインでは、自分の欄がどれか分かるようにする（観戦は you が null）
            const mine = Boolean(this.controller?.isOnline) && view.you === seat;
            const mark = markOf(seat, xSeat);
            const taken = mark === X ? view.counts.boards.x : view.counts.boards.o;
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${markSvg(mark)}<span class="who"><span class="name">${mine ? 'あなた・' : ''}${escapeHtml(this.nameOf(seat))}</span><span class="goal">取った小盤 ${taken}</span></span></div>`;
        }).join('');
    }

    // 次に打つ小盤の案内文
    guideText(view) {
        return view.forced >= 0 ? `${boardName(view.forced)}に打つ` : '好きな小盤に打てる';
    }

    renderStatus(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        let text = '';
        if (!view.over) {
            const guide = this.guideText(view);
            if (view.myTurn) text = this.hotseat(view) ? `${this.nameOf(view.current)}の番：${guide}` : `あなたの番：${guide}`;
            else if (view.players[view.current].isCPU) text = `CPU が考えています（${guide}）`;
            else text = `${this.nameOf(view.current)}の番：${guide}`;
        }
        $('#status').textContent = text;
    }

    // 次に打てる小盤（光らせる）。送り先が決まっていればその1つ、どこでもよければ決まっていない小盤の全部
    targetBoards(view) {
        if (view.over) return new Set();
        if (view.forced >= 0) return new Set([view.forced]);
        return new Set(view.owners.map((o, b) => (isPlayableBoard(view.cells, view.owners, b, view.rule) ? b : -1)).filter(b => b >= 0));
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const open = new Set(this.myTurn() ? view.moves : []);
        const hint = this.hintCmd?.type === 'place' && this.myTurn() ? this.hintCmd.sq : -1;
        const turnMark = markOf(view.current, view.xSeat ?? 0);
        const blind = this.blindNow(view);
        const own = markOf(view.you ?? 0, view.xSeat ?? 0);
        const shown = view.cells.map((c, sq) => (stoneVisible(blind, { mine: c === own, latest: view.lastMove?.sq === sq }) ? c : 0));
        // 目隠しでは、置ける印の出方で相手の印が分からないように、光る小盤の見えないマスはどれも同じにする
        const targets = this.targetBoards(view);
        const hover = blind === 'off' || !this.myTurn() ? open : new Set(shown.flatMap((c, sq) => (!c && targets.has(Math.floor(sq / 9)) ? [sq] : [])));
        $('#board').innerHTML = boardSvg({
            cells: shown,
            owners: view.owners,
            open: hover,
            targets: this.targetBoards(view),
            turn: turnMark,
            winBoards: view.winLine ?? [],
            last: view.over ? -1 : (view.lastMove?.sq ?? -1),
            hint,
            anim: this.anim,
            className: open.size ? 'mine' : '',
            label: '大盤'
        });
        this.anim = -1;
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        // 待ったで記録が縮むと、出来事の番号も戻る。戻った分は、新しい出来事として数えない
        const top = view.events.at(-1)?.seq ?? 0;
        if (top < this.lastSeq) this.lastSeq = top;
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = top || this.lastSeq;
        if (!prev || !fresh.length) return;
        const place = [...fresh].reverse().find(e => e.type === 'place');
        // 音：自分の手は「置く」、CPU の手のあとは自分の番（2人で遊ぶときは、どちらの手も自分の手）。小盤を取ったら「取る」。終わったら勝ち負け
        const twoPlayers = this.hotseat(view);
        const ending = view.over && !prev.over;
        if (place) {
            const mine = twoPlayers || place.seat === view.you;
            const name = place.taken !== undefined ? 'capture' : mine ? 'place' : (this.myTurn() ? 'turn' : 'notify');
            music.play(ending ? 'place' : name);
        }
        if (ending) {
            const result = view.winner === null ? 'draw' : twoPlayers || view.winner === view.you ? 'win' : 'lose';
            const controller = this.controller; // ホームに戻る・次を始める・待ったのあとは、結果の音を鳴らさない
            setTimeout(() => { if (this.controller === controller && this.view?.over) music.play(result === 'draw' ? 'notify' : result); }, 350);
            this.recordLocalResult(view);
        }
        if (place && !reduceMotion()) {
            this.anim = place.sq;
            // 印が出るまで、CPU の手を待たせる
            Motion.hold(300);
        }
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const twoPlayers = this.hotseat(v);
        const { x, o } = v.counts.boards;
        if (v.winner === null) {
            $('#result-title').textContent = '引き分け';
            $('#result-text').innerHTML = `<span class="score">${markSvg(X)}${x}<span class="score-sep">対</span>${markSvg(O)}${o}</span>`;
            $('#result-note').textContent = '決まっていない小盤がなくなりました（数字は取った小盤）';
        } else {
            const winnerMark = markOf(v.winner, v.xSeat ?? 0);
            $('#result-title').textContent = twoPlayers ? `${this.nameOf(v.winner)}（${MARK_NAME[winnerMark]}${MARK_SHAPE[winnerMark]}）の勝ち`
                : v.winner === v.you ? 'あなたの勝ち' : this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
            const counted = v.rule === 'heavy' && !v.winLine?.length;
            $('#result-text').innerHTML = `<span class="score">${markSvg(winnerMark)}${counted ? '取った小盤が多い（真ん中は2枚分）' : '小盤を3つ並べた'}</span>`;
            $('#result-note').textContent = `取った小盤：朱 ${x}・藍 ${o}`;
        }
        $('#result').showModal();
    }

    // ---- ヒント ----

    // おすすめの手に印を付ける（画面だけ。記録には入れず、自分が打ったら消す）
    showHint() {
        const command = this.myTurn() ? this.controller?.hint() : null;
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintCmd = command;
        music.play('select');
        this.render();
        this.toast('おすすめの手に★を付けました');
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        // 盤（とヒントの印）を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('#board').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}

// 持ち時間の選択・対局の時計・時間切れの表示・遊び方は clock-ui.js
export default withClockUI(UI, { game: 'ultimate-tic-tac-toe', notify: () => music.play('notify') });
