/**
 * バックギャモンの画面
 * - 盤は自分が下に来る向きで描く（自分のインナーボードが右下）
 * - 自分の番：動かせる駒の上の輪が光る。駒を押すと、行き先に使う目の数（2つ以上を続けて使う行き先は「3+5」）が出る
 *   1歩ずつ盤に反映し、「取り消し」で1歩ずつ戻せる。目を使い切ったら「決定」で番の手をまとめて送る
 * - 相手の手やダイスは、ゲームの出来事を順に再生して見せる（駒が滑る、打たれた駒がバーへ動く）
 */

import { normalizeLevel } from './cpu-player.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import { createBoard, legalPlays, nextSteps, playSteps, applyStep, diceList, startOf, aceyStart, mirror, pipCount, NARDI, KIND_NAMES } from './rules.js';
import Game, { MATCH_LENGTHS } from './game.js';
import { destinations, stuckReason, foldRivalTurn, describeTurn, originsOf } from './assist.js';
import * as art from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, reviewStepOf, reviewLabel, reviewButtonHtml } from './review-kit.js';
import { mountLevelNote } from './cpu-levels.js';

const SETTINGS_KEY = 'backgammon.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const STEP_MS = 340;
const $ = (id) => document.getElementById(id);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// 出来事を読むための間。「動きを減らす」でも縮めない（省くのは駒の動きだけ）
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function loadSettings(key = SETTINGS_KEY) {
    const fallback = { level: 'normal', matchLength: 3, cube: true, short: false, nardi: false, acey: false, plakoto: false };
    try {
        const s = loadJson(key, null);
        return {
            level: normalizeLevel(s?.level),
            matchLength: MATCH_LENGTHS.includes(s?.matchLength) ? s.matchLength : fallback.matchLength,
            cube: s?.cube !== false,
            short: s?.short === true,
            nardi: s?.nardi === true,
            acey: s?.acey === true && s?.nardi !== true,
            plakoto: s?.plakoto === true && s?.nardi !== true && s?.acey !== true
        };
    } catch {
        return fallback;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

class UI {
    constructor() {
        this.settings = loadSettings();
        mountLevelNote(globalThis.document?.querySelector('#level'));
        this.controller = null;
        this.view = null;
        this.queue = [];
        this.animating = false;
        this.shown = null;     // 描いている盤とダイス（動きの再生中は、ビューより前の状態）
        this.turn = null;      // 自分の番の途中の状態 { key, start, dice, legal, steps }
        this.selected = null;
        this.rivalTurn = null; // 相手の直前の手 { dice, moves, fresh }（assist.js）
        this.resultShownFor = 0;
        // 終局のあとの見返し（番ごと。盤とダイスは lastTurn に入っている）
        this.review = createReview({ fields: ['lastTurn', 'board', 'dice', 'turn', 'cube', 'gameNo', 'turnNo'], plyOf: (v) => v.turnNo });
        this.reviewing = null; // 見返している局面のビュー（見返していなければ null）
        this.buildBoard();
        this.buildTitleArt();
        renderHelpPictures($('help'));
        this.bind();
        // 動きの速さ：CSS の動きの長さに倍率を掛け、「なし」なら動かさない
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'バックギャモン',
            game: 'backgammon',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] },
                { key: 'matchLength', label: 'マッチ（何点先取か）', options: [{ value: 1, label: '1点' }, { value: 3, label: '3点' }, { value: 5, label: '5点' }, { value: 7, label: '7点' }] },
                { key: 'nardi', label: 'ルール', options: [{ value: false, label: 'バックギャモン' }, { value: true, label: 'ナルディ' }] },
                { key: 'acey', label: 'エイシー・ドゥーシー', options: [{ value: false, label: 'なし' }, { value: true, label: 'あり' }] },
                { key: 'plakoto', label: 'プラコト（押さえる遊び方）', options: [{ value: false, label: 'なし' }, { value: true, label: 'あり' }] },
                { key: 'cube', label: 'キューブ（ナルディ等はなし）', options: [{ value: true, label: 'あり' }, { value: false, label: 'なし' }] },
                { key: 'short', label: '駒の数', options: [{ value: false, label: '15個' }, { value: true, label: '8個（短い対局）' }] },
                clockSetting(FISCHER_PRESETS)
            ],
            onStart: (controller) => this.begin(controller),
            onUpdate: () => this.update(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => {
                document.querySelectorAll('dialog[open]').forEach(d => d.close());
                this.showTitle();
            }
        });
    }

    // ---- 組み立て ----

    buildBoard() {
        const svg = $('board');
        svg.setAttribute('viewBox', `0 0 ${art.WIDTH} ${art.HEIGHT}`);
        svg.classList.add('board-svg');
        document.documentElement.style.setProperty('--board-ratio', String(art.WIDTH / art.HEIGHT));
        art.addDefs();
        art.drawBoard(svg);
        this.layers = {};
        for (const name of ['dests', 'cube', 'dice', 'checkers', 'marks', 'float', 'hits']) this.layers[name] = art.el('g', { class: name }, svg);
        for (let k = 0; k <= 26; k++) {
            art.el('rect', { class: 'hit', 'data-point': k, ...art.hitRect(k) }, this.layers.hits);
        }
    }

    buildTitleArt() {
        const svg = art.el('svg', { viewBox: `0 0 ${art.WIDTH} ${art.HEIGHT}`, class: 'board-svg' });
        art.drawBoard(svg);
        const layer = art.el('g', {}, svg);
        art.drawCheckers(layer, createBoard(), 0);
        art.drawDice(art.el('g', {}, svg), [5, 3], [false, false], 0, 0);
        $('title-art').appendChild(svg);
    }

    bind() {
        const seg = (id, read) => $(id).addEventListener('click', e => {
            const b = e.target.closest('button');
            if (!b || b.disabled) return;
            read(b);
            saveSettings(this.settings);
            this.renderSettings();
        });
        seg('level', b => { this.settings.level = b.dataset.level; });
        seg('match', b => { this.settings.matchLength = Number(b.dataset.match); });
        seg('cube', b => { this.settings.cube = b.dataset.cube === 'on'; });
        seg('checkers', b => { this.settings.short = b.dataset.short === 'on'; });
        seg('rule', b => {
            this.settings.nardi = b.dataset.rule === 'nardi';
            this.settings.acey = b.dataset.rule === 'acey';
            this.settings.plakoto = b.dataset.rule === 'plakoto';
        });
        guardStart($('start'), peekSavedGame, () => this.startNew());
        $('online-button').addEventListener('click', () => this.online.open());
        $('resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (!saved) {
                notifyBrokenSave();
                this.showTitle();
                return;
            }
            try {
                this.start(saved);
            } catch (error) {
                // 前の版で保存した、いまは再現できない記録：捨てて、タイトルに戻る
                console.error(error);
                clearSavedGame();
                this.showTitle();
            }
        });
        // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
        $('home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        const help = $('help');
        $('open-help-title').addEventListener('click', () => help.showModal());
        $('open-help-game').addEventListener('click', () => {
            this.controller?.pause();
            help.showModal();
        });
        help.addEventListener('close', () => this.controller?.resume());
        $('hint').addEventListener('click', () => this.showHint());
        $('open-log').addEventListener('click', () => this.showLog());
        document.querySelectorAll('dialog').forEach(d => {
            d.querySelector('.close')?.addEventListener('click', () => d.close());
            if (d.id !== 'result') d.addEventListener('click', e => { if (e.target === d) d.close(); });
        });
        $('look').addEventListener('click', () => $('result').close());
        $('result-next').addEventListener('click', () => {
            $('result').close();
            this.controller?.send({ type: 'next' });
        });
        $('again').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) return this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
            this.playAgain();
        });
        $('result-home').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) return this.online.leave();
            this.showTitle();
        });
        $('board').addEventListener('click', e => {
            const hit = e.target.closest('.hit');
            if (hit) this.onPoint(Number(hit.dataset.point));
        });
        $('actions').addEventListener('click', e => {
            const delta = reviewStepOf(e);
            if (delta) return this.stepReview(delta);
            const b = e.target.closest('button');
            if (b && !b.disabled) this.onAction(b.dataset.action);
        });
        document.addEventListener('contextmenu', e => e.preventDefault());
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.controller?.stop();
        this.controller = null;
        this.queue = [];
        this.renderSettings();
        $('resume').hidden = !peekSavedGame();
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('online-button').hidden = !this.online.available;
        $('screen-game').hidden = true;
        $('screen-title').hidden = false;
    }

    renderSettings() {
        const s = this.settings;
        document.querySelectorAll('#level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === s.level)));
        document.querySelectorAll('#match button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.match) === s.matchLength)));
        document.querySelectorAll('#checkers button').forEach(b => b.setAttribute('aria-checked', String((b.dataset.short === 'on') === s.short)));
        // 1点勝負ではキューブに意味がないので、選べなくする
        document.querySelectorAll('#cube button').forEach(b => {
            b.disabled = s.matchLength === 1 || s.nardi || s.acey || s.plakoto;
            b.setAttribute('aria-checked', String(!b.disabled && (b.dataset.cube === 'on') === s.cube));
        });
        const rule = s.nardi ? 'nardi' : s.acey ? 'acey' : s.plakoto ? 'plakoto' : 'standard';
        document.querySelectorAll('#rule button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.rule === rule)));
        $('nardi-note').hidden = !(s.nardi || s.acey || s.plakoto);
    }

    startNew() {
        saveStartSettings(START_KEY, this.settings);
        clearSavedGame();
        const s = this.settings;
        this.start({ players: [{ name: currentUser() || 'あなた' }, { name: 'CPU', isCPU: true }], options: { matchLength: s.matchLength, cube: s.cube, short: s.short, nardi: s.nardi, acey: s.acey, plakoto: s.plakoto }, level: s.level });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.startNew();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.startNew();
        } finally {
            this.settings = chosen;
        }
    }

    start(setup) {
        this.begin(new LocalGameController(setup, {
            onUpdate: () => this.update(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            isBusy: () => this.animating
        }));
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    begin(controller) {
        if (this.controller !== controller) this.controller?.stop();
        // オンラインの再戦は同じコントローラーで始まるので、前の結果の窓をここで閉じる
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.hintKey = null; // 前の対局のヒントの印を残さない
        this.hintAction = null;
        const view = controller.getView();
        this.view = view;
        this.queue = [];
        this.animating = false;
        this.seenSeq = view.eventSeq;
        this.turn = null;
        this.selected = null;
        // 続きから・途中からの参加でも、届いた出来事から相手の直前の手を出す
        this.rivalTurn = view.events.reduce((turn, e) => foldRivalTurn(turn, e, view.seat), null);
        this.resultShownFor = view.result ? view.gameNo : 0;
        this.shown = { board: view.board, dice: view.dice, diceSeat: view.turn };
        this.review.reset();
        this.reviewing = null;
        $('screen-title').hidden = true;
        $('screen-game').hidden = false;
        this.sync();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    // ---- ビューの更新と、出来事の再生 ----

    get seat() {
        return this.view.seat;
    }

    nameOf(seat) {
        return seat === this.seat ? (currentUser() || 'あなた') : this.view.players[seat].name;
    }

    update() {
        if (!this.controller) return;
        const view = this.controller.getView();
        this.view = view;
        this.record(view);
        this.queue.push(...view.events.filter(e => e.seq > this.seenSeq));
        this.seenSeq = view.eventSeq;
        if (!this.animating) Motion.track(this.playQueue(), 20000); // 出来事の再生が終わるまで CPU を待たせる
    }

    async playQueue() {
        this.animating = true;
        this.renderActions();
        const controller = this.controller;
        try {
            while (this.queue.length && this.controller === controller) await this.playEvent(this.queue.shift());
        } catch (error) {
            console.error(error);
        }
        // 開き直した対局の再生の印は、前の対局の残りで下ろさない
        if (this.controller !== controller) return;
        this.animating = false;
        this.sync();
    }

    async playEvent(e) {
        const me = this.seat;
        const shown = this.shown;
        const controller = this.controller;
        this.playSound(e);
        // 相手の手は、駒を動かして見せたあとに欄へ出す
        if (e.type !== 'play' || e.seat === me) this.rivalTurn = foldRivalTurn(this.rivalTurn, e, me);
        switch (e.type) {
        case 'newGame':
            shown.board = createBoard(this.view.options.acey ? aceyStart(this.view.options.short) : startOf(this.view.options.short, this.view.options.nardi || this.view.options.plakoto), this.view.options.plakoto);
            shown.dice = null;
            this.draw();
            if (e.crawford) this.toast('このゲームはダブルできません（クロフォード）', 2400);
            await wait(250);
            break;
        case 'opening':
            shown.dice = e.dice;
            shown.diceSeat = e.seat;
            this.draw();
            this.toast(`最初の振り　${this.nameOf(me)} ${e.dice[me]}・${this.nameOf(1 - me)} ${e.dice[1 - me]}　${this.nameOf(e.seat)}が先手`, 2200);
            await wait(e.seat === me ? 200 : 900);
            break;
        case 'roll':
            shown.dice = e.dice;
            shown.diceSeat = e.seat;
            this.draw();
            if (e.seat !== me) await wait(450);
            break;
        case 'noMove':
            shown.dice = e.dice;
            shown.diceSeat = e.seat;
            this.draw();
            this.toast(`${this.nameOf(e.seat)}は動かせません（${e.dice[0]}・${e.dice[1]}）`, 1600);
            await wait(1300);
            break;
        case 'play':
            if (e.seat === me) {
                shown.board = this.afterMoves(e.before, me, e.moves);
            } else {
                shown.board = e.before;
                shown.dice = e.dice;
                shown.diceSeat = e.seat;
                this.draw();
                for (const m of e.moves) await this.animateStep(e.seat, m.from, m.die);
                if (this.controller !== controller) return; // 動かしている間に、ホームや別の対局へ移った
                this.rivalTurn = foldRivalTurn(this.rivalTurn, e, me);
                this.renderPanels();
                await wait(150);
            }
            break;
        case 'bonus':
            this.toast(`${this.nameOf(e.seat)}：1と2！ 好きなゾロ目を選びます`, 1800);
            await wait(e.seat === me ? 200 : 900);
            break;
        case 'choose':
            shown.dice = e.dice;
            shown.diceSeat = e.seat;
            this.draw();
            if (e.seat !== me) {
                this.toast(`${this.nameOf(e.seat)}は ${e.dice[0]} のゾロ目を選びました`, 1600);
                await wait(700);
            }
            break;
        case 'double':
            if (e.seat !== me) this.toast(`${this.nameOf(e.seat)}がダブルを提案しました`, 1800);
            break;
        case 'take':
            if (e.seat !== me) this.toast(`${this.nameOf(e.seat)}が受けました（キューブ ${e.value}）`, 1800);
            await wait(400);
            break;
        case 'drop':
            break;
        case 'gameEnd':
            this.draw();
            await wait(700);
            break;
        default:
            break;
        }
    }

    // 効果音：出来事ごとに1つ。自分のロールはさいころ、相手の手は自分の番か知らせ、ゲームの終わりは勝ち・負け
    // 自分の駒の移動は、手元で動かしたときに鳴らす（onPoint）
    playSound(e) {
        const me = this.seat;
        const next = () => (this.queue.length === 0 && this.view.current === me && !this.view.result ? 'turn' : 'notify');
        if (e.type === 'gameEnd') music.play(e.winner === null ? 'notify' : e.winner === me ? 'win' : 'lose');
        else if (e.type === 'opening' || (e.type === 'roll' && e.seat === me)) music.play('dice');
        else if (e.type === 'noMove') music.play(e.seat === me ? 'notify' : next());
        else if (['play', 'double', 'take', 'drop'].includes(e.type) && e.seat !== me) music.play(next());
    }

    afterMoves(before, owner, moves) {
        let board = before;
        for (const m of moves) board = applyStep(board, owner, m.from, m.die, this.rule).board;
        return board;
    }

    // 1歩を動かして見せる。打たれた相手の駒も、同時にバーへ動かす
    async animateStep(owner, from, die) {
        const before = this.shown.board;
        const { board: after, to, hit } = applyStep(before, owner, from, die, this.rule);
        const bottom = this.seat;
        const [fromIndex, fromCount] = art.stackAt(before, owner, from, before[owner][from] - 1, before[owner][from]);
        const [toIndex, toCount] = art.stackAt(after, owner, to, after[owner][to] - 1, after[owner][to]);
        const fly = [{ owner, from, to, fromIndex, fromCount, toIndex, toCount }];
        if (hit) {
            const o = 1 - owner;
            const p = 25 - to;
            fly.push({ owner: o, from: p, to: 25, fromIndex: 0, fromCount: 1, toIndex: after[o][25] - 1, toCount: after[o][25] });
        }
        art.drawCheckers(this.layers.checkers, before, bottom, { hide: fly });
        const layer = this.layers.float;
        layer.replaceChildren();
        const nodes = fly.map(f => {
            const [x, y] = art.checkerXY(bottom, f.owner, f.from, f.fromIndex, f.fromCount);
            const g = art.drawChecker(layer, f.owner, 0, 0);
            g.removeAttribute('transform');
            g.style.transform = `translate(${x}px, ${y}px)`;
            return { f, g };
        });
        this.layers.marks.replaceChildren();
        this.layers.dests.replaceChildren();
        layer.getBoundingClientRect();
        await new Promise(requestAnimationFrame);
        nodes.forEach(({ f, g }) => {
            const [x, y] = art.checkerXY(bottom, f.owner, f.to, f.toIndex, f.toCount);
            g.style.transform = `translate(${x}px, ${y}px)`;
        });
        // 相手の手は、駒が動かなくても1歩ずつ読めるように待つ。自分の手は待たせない
        await wait(owner === this.seat ? Motion.ms(STEP_MS) : STEP_MS);
        layer.replaceChildren();
        this.shown.board = after;
        art.drawCheckers(this.layers.checkers, after, bottom);
    }

    // 見返しに局面を積む（turnNo を持たない古いサーバーのビューは残さない）
    record(view) {
        if (view.turnNo !== undefined) this.review.record(view);
    }

    // delta 手進む（負なら戻る）。表示だけを変え、音や演出は出し直さない
    stepReview(delta) {
        const controller = this.controller;
        if (!controller || !this.view?.over || this.animating) return;
        this.review.step(delta, controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null)));
        this.sync();
    }

    // 見返している局面の盤とダイス
    reviewShown(frame) {
        const t = frame.lastTurn;
        return t ? { board: t.board, dice: t.dice, diceSeat: t.seat } : { board: frame.board, dice: frame.dice, diceSeat: frame.turn };
    }

    // ビューに合わせて描く（動きの再生が終わったあと）
    sync() {
        const v = this.view;
        this.record(v);
        this.reviewing = this.review.status(v, false)?.reviewing ? this.review.apply(v) : null;
        this.shown = this.reviewing ? this.reviewShown(this.reviewing) : { board: v.board, dice: v.dice, diceSeat: v.turn };
        this.prepareTurn();
        if (this.turn) this.shown.board = this.currentBoard();
        this.draw();
        this.renderPanels();
        this.renderTurnInfo();
        this.renderActions();
        $('hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        if (v.result && (v.phase === 'between' || v.phase === 'over') && this.resultShownFor !== v.gameNo) {
            this.resultShownFor = v.gameNo;
            this.recordLocalResult(v);
            this.showResult();
        }
    }

    // 自分が動かす番なら、番の途中の状態を用意する（同じ番の間は、動かした歩を保つ）
    prepareTurn() {
        const v = this.view;
        if (v.phase !== 'move' || v.current !== this.seat) {
            this.turn = null;
            this.selected = null;
            return;
        }
        const key = `${v.gameNo}:${v.eventSeq}`;
        if (this.turn?.key === key) return;
        this.turn = { key, start: v.board, dice: v.dice, legal: legalPlays(v.board, this.seat, v.dice, v.options.nardi), steps: [] };
        this.selected = null;
    }

    currentBoard() {
        const t = this.turn;
        return playSteps(t.start, this.seat, t.dice, t.steps, !!this.rule).board;
    }

    // ナルディなら、歩をなぞるときの決まり
    get rule() {
        return this.view?.options.nardi ? NARDI : null;
    }

    get interactive() {
        return !!this.turn && !this.animating;
    }

    // 次に動かせる1歩
    nextList() {
        const t = this.turn;
        return nextSteps(t.start, this.seat, t.dice, t.steps, t.legal);
    }

    // ---- 描画 ----

    draw() {
        const L = this.layers;
        const s = this.shown;
        const bottom = this.seat;
        art.setNardi(this.view.options.nardi);
        // まだ入れていない駒の押す範囲は、エイシー・ドゥーシーだけ
        L.hits.querySelector('[data-point="26"]').style.display = this.view.options.acey ? '' : 'none';
        art.drawCheckers(L.checkers, s.board, bottom);
        L.dice.replaceChildren();
        if (s.dice) {
            const list = diceList(s.dice);
            const used = list.map(() => false);
            if (this.turn && !this.animating) {
                for (const [, die] of this.turn.steps) {
                    const i = list.findIndex((d, j) => d === die && !used[j]);
                    if (i >= 0) used[i] = true;
                }
            }
            art.drawDice(L.dice, s.dice, used, s.diceSeat, bottom);
        }
        L.cube.replaceChildren();
        if (this.view.options.cube && this.view.options.matchLength > 1) art.drawCube(L.cube, this.reviewing ? (this.reviewing.lastTurn?.cube ?? this.reviewing.cube) : this.view.cube, bottom);
        this.drawMarks();
    }

    drawMarks() {
        const L = this.layers;
        L.marks.replaceChildren();
        L.dests.replaceChildren();
        const board = this.shown.board;
        const bottom = this.seat;
        const ringAt = (owner, i, cls) => {
            const n = board[owner][i];
            if (!n) return;
            const [x, y] = art.boardXY(bottom, board, owner, i, n - 1, n);
            art.el('circle', { class: cls, cx: x, cy: y, r: art.R + 1 }, L.marks);
        };
        // 見返し：その番で動かした駒の着いた点に輪を付ける
        const reviewed = this.reviewing?.lastTurn;
        if (reviewed) {
            for (const p of new Set(reviewed.moves.map(m => m.to))) if (p > 0) ringAt(reviewed.seat, p, 'last-from');
        }
        // 相手の直前の手：着いた駒の輪と、動き出した点の薄い印
        if (!this.animating && !this.reviewing && this.rivalTurn?.fresh) {
            const rival = 1 - bottom;
            for (const p of new Set(this.rivalTurn.moves.map(m => m.to))) if (p > 0) ringAt(rival, p, 'last-from');
            for (const p of originsOf(this.rivalTurn)) {
                // その点に今ある駒（どちらの色でも）の、次の位置に置く
                const mine = p < 25 ? mirror(p, !!this.rule) : 0;   // 下の人の番号に直した点
                const owner = mine && board[bottom][mine] ? bottom : rival; // バー（25）は相手の駒だけ
                const i = owner === bottom ? mine : p;
                const n = board[owner][i];
                const [x, y] = art.boardXY(bottom, board, owner, i, n, n + 1);
                art.el('circle', { class: 'last-origin', cx: x, cy: y, r: art.R - 4 }, L.marks);
            }
        }
        if (!this.interactive) return;
        const list = this.nextList();
        const sources = [...new Set(list.map(x => x.from))];
        // 動かせる駒が1か所だけなら（バーからの入りなど）、選んでおく
        if (this.selected === null && sources.length === 1) this.selected = sources[0];
        if (this.selected !== null && !sources.includes(this.selected)) this.selected = null;
        sources.forEach(p => { if (p !== this.selected) ringAt(bottom, p, 'movable'); });
        if (this.selected === null) return;
        ringAt(bottom, this.selected, 'selected');
        const t = this.turn;
        this.dests = destinations(t.start, bottom, t.dice, t.steps, this.selected, t.legal);
        for (const [to, steps] of this.dests) {
            const after = playSteps(t.start, bottom, t.dice, [...t.steps, ...steps], !!this.rule).board;
            const n = after[bottom][to];
            if (to > 0) art.el('polygon', { class: 'dest', points: art.pointShape(to) }, L.dests);
            const [x, y] = art.boardXY(bottom, after, bottom, to, n - 1, n);
            // ゾロ目を3回以上使う行き先は、印に入る長さの「目×回数」で書く
            const used = steps.map(([, d]) => d);
            const label = used.length > 2 && used.every(d => d === used[0]) ? `${used[0]}×${used.length}` : used.join('+');
            art.drawTarget(L.marks, x, y, label);
        }
    }

    renderPanels() {
        const v = this.view;
        const me = v.players[v.seat];
        const rival = v.players[1 - v.seat];
        const html = (p) => `<span class="stone ${p.id === 0 ? 'light' : 'dark'}"></span>
            <span class="name">${escapeHtml(this.nameOf(p.id))}</span>
            <span class="pips">ピップ <b>${this.reviewing ? pipCount(this.shown.board[p.id]) : p.pips}</b></span>
            <span class="points"><b>${p.score}</b>点</span>`;
        const last = this.rivalTurn && !this.reviewing ? `<span class="last-turn">${escapeHtml(describeTurn(this.rivalTurn))}</span>` : '';
        $('rival').innerHTML = html(rival) + last;
        $('me').innerHTML = html(me);
        // 持ち時間の時計は clock-ui.js がこの欄に足す（描き直すたびに、すぐ足し直す）
        $('rival').dataset.seat = rival.id;
        $('me').dataset.seat = me.id;
        this.tickClocks?.();
        const turn = v.phase === 'between' || v.over ? null : v.current;
        $('rival').classList.toggle('active', turn === rival.id);
        $('me').classList.toggle('active', turn === me.id);
        const o = v.options;
        $('match-info').textContent = (o.matchLength === 1 ? '1点勝負' : `${o.matchLength}点先取`) + (o.nardi ? '・ナルディ' : '') + (o.acey ? '・エイシー' : '') + (o.plakoto ? '・プラコト' : '') + (o.short ? '・短い' : '') + (v.crawford ? '・クロフォード' : '');
    }

    renderTurnInfo() {
        const v = this.view;
        const me = this.seat;
        let text;
        if (this.reviewing) text = reviewLabel(this.review.status(v));
        else if (v.over) text = `${this.nameOf(v.winner)}の勝ち`;
        else if (v.phase === 'between') text = v.result.winner === null ? '引き分け' : `${this.nameOf(v.result.winner)}が${v.result.points}点`;
        else if (v.phase === 'double') text = v.current === me ? `ダブルの提案（${v.cube.value * 2}点に）` : `${this.nameOf(v.current)}が考え中`;
        else if (v.current !== me) text = `${this.nameOf(v.current)}の番`;
        else if (v.phase === 'roll') text = 'ダブルかロール';
        else if (v.phase === 'choose') text = '好きなゾロ目を選ぶ';
        else if (this.turn && this.turn.steps.length === this.turn.legal.max) text = '決定で番を終える';
        else text = this.selected !== null ? '行き先を選ぶ' : '動かす駒を選ぶ';
        $('turn-info').textContent = text;
    }

    renderActions() {
        const v = this.view;
        const me = this.seat;
        const best = this.hintAction && this.hintKey === `${v.gameNo}:${v.eventSeq}` ? this.hintAction : null;
        const button = (action, label, cls, disabled = false) => `<button class="btn small ${cls}${action === best ? ' recommended' : ''}" data-action="${action}"${disabled ? ' disabled' : ''}>${label}</button>`;
        let html = '';
        if (!this.animating) {
            // 終局のあと：結果を閉じたあとも開き直せるように、「結果」と「もう一度」を出す
            if (v.over) {
                const review = this.review.status(v, !this.controller.isOnline);
                const arrow = (delta) => (review ? reviewButtonHtml(delta, review) : '');
                html = arrow(-1) + button('result', '結果', 'secondary') + (this.controller?.lobby?.spectator ? '' : button('again', 'もう一度', 'primary')) + arrow(1);
            }
            else if (v.phase === 'between') html = button('next', '次のゲーム', 'primary');
            else if (v.phase === 'double' && v.current === me) html = button('drop', `降りる（−${v.cube.value}）`, 'danger') + button('take', `受ける（${v.cube.value * 2}点）`, 'primary');
            else if (v.phase === 'roll' && v.current === me) html = button('double', `ダブル（${v.cube.value * 2}）`, 'secondary', !v.canDouble) + button('roll', 'ロール', 'primary');
            else if (v.phase === 'choose' && v.current === me) html = [1, 2, 3, 4, 5, 6].map(n => button(`choose-${n}`, `${n}${n}`, 'secondary choose')).join('');
            else if (this.turn) {
                const t = this.turn;
                html = button('undo', '取り消し', 'secondary', !t.steps.length) + button('confirm', '決定', 'primary', t.steps.length !== t.legal.max);
            }
        }
        if ($('actions').innerHTML !== html) $('actions').innerHTML = html;
    }

    // ---- 操作 ----

    async onPoint(p) {
        if (!this.interactive) return;
        if (this.selected !== null && this.dests?.has(p)) {
            const steps = this.dests.get(p);
            this.selected = null;
            let board = this.currentBoard();
            let hit = false;
            for (const [from, die] of steps) {
                const step = applyStep(board, this.seat, from, die, this.rule);
                hit ||= step.hit;
                board = step.board;
            }
            music.play(hit ? 'capture' : 'place');
            this.animating = true;
            this.renderActions();
            const controller = this.controller;
            try {
                for (const [from, die] of steps) {
                    await this.animateStep(this.seat, from, die);
                    if (this.controller !== controller) return;
                    this.turn?.steps.push([from, die]);
                }
            } finally {
                if (this.controller === controller) this.animating = false;
            }
            // 動かしている間に時間切れなどで局面が進んだら、そちらを出す
            if (this.queue.length || !this.turn) return Motion.track(this.playQueue(), 20000);
            this.afterLocalChange();
            return;
        }
        const sources = new Set(this.nextList().map(x => x.from));
        const was = this.selected;
        this.selected = sources.has(p) && this.selected !== p ? p : null;
        const t = this.turn;
        // 自分の駒を押したのに動かせない（または、大きい目しか使えない）ときは、理由を出す
        const reason = p === was ? null : stuckReason(t.start, this.seat, t.dice, t.steps, p, t.legal);
        if (reason) this.toast(reason);
        if (this.selected !== null) music.play('select');
        else if (was !== null) music.play('cancel');
        this.afterLocalChange();
    }

    afterLocalChange() {
        this.shown.board = this.currentBoard();
        this.draw();
        this.renderTurnInfo();
        this.renderActions();
    }

    onAction(action) {
        const c = this.controller;
        if (!c) return;
        if (action === 'result') return this.showResult();
        if (action === 'undo' && this.turn?.steps.length) {
            music.play('cancel');
            this.turn.steps.pop();
            this.selected = null;
            this.afterLocalChange();
        } else if (action === 'confirm' && this.turn) {
            const steps = this.turn.steps.map(s => s.slice());
            this.turn = null;
            this.selected = null;
            if (!c.send({ type: 'play', steps })) this.sync();
        } else if (action === 'again') {
            this.playAgain();
        } else if (action.startsWith('choose-')) {
            c.send({ type: 'choose', value: Number(action.slice(7)) });
        } else if (['roll', 'double', 'take', 'drop', 'next'].includes(action)) {
            c.send({ type: action });
        }
    }

    // ---- 結果・知らせ ----

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || !(view.phase === 'over')) return;
        if (controller.humanSeat < 0) return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winner === null ? [] : [view.winner], controller.humanSeat, 2) });
    }

    showResult() {
        const v = this.view;
        if (!v.result || $('screen-game').hidden) return;
        const r = v.result;
        const drawn = r.winner === null;
        const loser = drawn ? null : 1 - r.winner;
        const matchOver = v.over;
        const multi = v.options.matchLength > 1;
        $('result-title').textContent = drawn ? '引き分け' : matchOver && multi ? `マッチは${this.nameOf(r.winner)}の勝ち` : `${this.nameOf(r.winner)}の勝ち`;
        $('result-detail').textContent = drawn ? '両方の元の駒が押さえられました（点は入りません）' : r.kind === 'mother' ? `${this.nameOf(loser)}の元の駒を押さえて ${r.points}点` : r.kind === 'timeout' ? `${this.nameOf(loser)}の時間切れ` : r.kind === 0
            ? `${this.nameOf(loser)}が降りました（${r.points}点）`
            : `${KIND_NAMES[r.kind]}${r.cube > 1 ? `・キューブ ${r.cube}` : ''}で ${r.points}点`;
        const [me, rival] = v.seat === null ? v.players : [v.players[v.seat], v.players[1 - v.seat]]; // 観戦は席順
        $('result-score').innerHTML = multi ? `${escapeHtml(me.name)} <b>${me.score}</b> − <b>${rival.score}</b> ${escapeHtml(rival.name)}（${v.options.matchLength}点先取）` : '';
        $('result-score').hidden = !multi;
        $('result-next').hidden = matchOver;
        $('again').hidden = !matchOver;
        $('result').showModal();
    }

    // ヒント：CPU（ふつう）が選ぶ操作。駒の動きは点の番号（自分から見た番号）で出し、ボタンの操作は印を付ける
    showHint() {
        const v = this.view;
        const command = this.controller?.hint();
        if (!v || !command) return this.toast('自分の番になったら、おすすめを出せます');
        this.hintKey = `${v.gameNo}:${v.eventSeq}`;
        this.hintAction = command.type === 'play' ? 'confirm' : command.type === 'choose' ? `choose-${command.value}` : command.type;
        this.renderActions();
        if (command.type === 'choose') return this.toast(`おすすめ：${command.value} のゾロ目`, 2600);
        if (command.type !== 'play') {
            const names = { roll: 'ロール', double: 'ダブルを提案する', take: '受ける', drop: '降りる' };
            return this.toast(`おすすめ：${names[command.type] ?? command.type}`, 2600);
        }
        if (!command.steps.length) return this.toast('おすすめ：動かせないので決定', 2600);
        const point = (p) => (p === 26 ? '外' : p === 25 ? 'バー' : p <= 0 ? '上がり' : p);
        const moves = command.steps.map(([from, die]) => `${point(from)}→${point(Math.max(0, (from === 26 ? 25 : from) - die))}`).join('、');
        const undo = this.turn?.steps.length ? '（取り消してから）' : '';
        this.toast(`おすすめ${undo}：${moves}`, 4000);
    }

    showLog() {
        const v = this.view;
        if (!v) return;
        const point = (p) => (p === 26 ? '外' : p === 25 ? 'バー' : p <= 0 ? '上がり' : p);
        const text = (e) => {
            const who = escapeHtml(this.nameOf(e.seat));
            switch (e.type) {
                case 'newGame': return `第${e.gameNo}ゲーム${e.crawford ? '（クロフォード）' : ''}`;
                case 'opening': return `最初の振り：${e.dice[0]}・${e.dice[1]}、${who}が先手`;
                case 'roll': return `${who}：${e.dice[0]}・${e.dice[1]}`;
                case 'noMove': return `${who}：動かせない`;
                case 'choose': return `${who}：${e.dice[0]}のゾロ目を選ぶ`;
                case 'play': return `${who}：${e.moves.map(m => `${point(m.from)}→${point(m.to)}${m.hit ? '（ヒット）' : ''}${m.pin ? '（押さえ）' : ''}`).join('、')}`;
                case 'double': return `${who}：ダブル（${e.value}点に）`;
                case 'take': return `${who}：受ける`;
                case 'drop': return `${who}：降りる`;
                case 'gameEnd': return e.kind === 'draw' ? '引き分け（両方の元の駒が押さえられた）' : e.kind === 'timeout' ? `${escapeHtml(this.nameOf(e.winner))}の勝ち（相手の時間切れ）` : `${escapeHtml(this.nameOf(e.winner))}が${e.points}点`;
                default: return '';
            }
        };
        const items = v.events.map(text).filter(Boolean);
        $('log-list').innerHTML = items.length ? items.map(t => `<li>${t}</li>`).join('') : '<li>まだ記録はありません</li>';
        $('log').showModal();
        $('log-list').scrollTop = $('log-list').scrollHeight;
    }

    toast(message, ms = 2000) {
        const t = $('toast');
        t.textContent = message;
        t.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => t.classList.remove('show'), ms);
    }
}

// 持ち時間の選択・対局の時計・時間切れの表示・遊び方は clock-ui.js
export default withClockUI(UI, { game: 'backgammon', seats: '#rival[data-seat], #me[data-seat]', notify: () => music.play('notify') });
