/**
 * サントリーニの画面
 * - 盤は 2.5D の SVG（art.js）。押す判定はマスごとの透明な面で受け、奥の行から手前の行の順に重ねる
 * - 自分の番：職人を押して選び（1人しか選べなければ自動で選ぶ）、動ける先（点）・建てられる先（四角）を押す
 * - 神の力で「動く」と「建てる」の両方ができるときは、下のボタンで切り替える。アトラスはドームの切り替え、デメテル・ヘファイストスは「終える」
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import Game, { GODS, GOD_NAMES, GOD_POWERS, reasonFor } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import { N, xOf, yOf, upBlocked, safeSteps } from './rules.js';
import * as art from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'santorini.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const $ = (id) => document.getElementById(id);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const s = loadJson(key, null);
        return {
            count: [3, 4].includes(s?.count) ? s.count : 2,
            level: normalizeLevel(s?.level),
            gods: !!s?.gods,
            draft: !!s?.draft,
            myGod: GODS.includes(s?.myGod) ? s.myGod : 'random'
        };
    } catch {
        return { count: 2, level: 'normal', gods: false, draft: false, myGod: 'random' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// 手を送ったマスの、二度押しの2回目を受け付けない時間
const TAP_GUARD_MS = 400;

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.review = createReview({ fields: ['height', 'dome', 'supply', 'players', 'turn', 'athena', 'steps', 'phase', 'events', 'current', 'ply'] });
        this.mode = null;        // 'move' か 'build'
        this.selected = null;    // 選んだ職人のマス
        this.domeMode = false;   // アトラスのドーム
        this.turnKey = null;
        this.seenSeq = 0;
        this.resultShown = false;
        this.buildBoard();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2〜3人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'サントリーニ',
            game: 'santorini',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            minPlayers: 2,
            maxPlayers: 4,
            settings: [{ ...clockSetting(FISCHER_PRESETS), label: '持ち時間（2人のとき）' },
                { key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] },
                { key: 'gods', label: '神の力（2人のとき）', options: [{ value: false, label: 'なし' }, { value: true, label: 'あり' }, { value: 'draft', label: 'ドラフト' }] }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => this.showTitle()
        });
        this.bind();
        this.drawStaticArt();
    }

    // ---- 組み立て ----

    buildBoard() {
        const svg = $('board');
        const w = art.boardWidth(N);
        const h = art.boardHeight(N);
        svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
        svg.classList.add('board-svg');
        svg.style.setProperty('--board-ratio', String(w / h));
        art.drawGround(svg, N);
        this.layers = {};
        for (const name of ['scene', 'workers', 'hits']) this.layers[name] = art.el('g', { class: name }, svg);
        this.workerEls = new Map();
    }

    drawStaticArt() {
        $('title-art').appendChild(art.diagram({
            heights: { '0,0': 1, '1,0': 2, '2,0': 3, '0,1': 1, '1,1': 2, '2,1': 1, '0,2': 0, '1,2': 1 },
            domes: ['2,0'],
            workers: [{ x: 1, y: 1, seat: 0 }, { x: 2, y: 2, seat: 1 }]
        }));
        renderHelpPictures($('help'));
        $('help-gods').innerHTML = GODS.map(g => `<p><b>${GOD_NAMES[g]}</b>：${GOD_POWERS[g]}</p>`).join('');
        $('god-list').innerHTML = ['random', ...GODS].map(g => `<button type="button" class="god-item" role="radio" data-god="${g}">
            <b>${g === 'random' ? 'おまかせ' : GOD_NAMES[g]}</b><span>${g === 'random' ? 'CPU と重ならない神を、くじで選びます' : GOD_POWERS[g]}</span></button>`).join('');
    }

    bind() {
        $('screen-game').addEventListener('click', (event) => {
            const delta = reviewStepOf(event);
            if (delta) this.stepReview(delta);
        });
        const seg = (id, key, parse) => $(id).addEventListener('click', e => {
            const b = e.target.closest('button');
            if (!b) return;
            this.settings[key] = parse(b);
            saveSettings(this.settings);
            this.renderSettings();
        });
        seg('count', 'count', b => Number(b.dataset.count));
        seg('level', 'level', b => b.dataset.level);
        $('gods').addEventListener('click', e => {
            const b = e.target.closest('button[data-gods]');
            if (!b) return;
            this.settings.gods = b.dataset.gods !== 'off';
            this.settings.draft = b.dataset.gods === 'draft';
            saveSettings(this.settings);
            this.renderSettings();
        });
        $('draft-list').addEventListener('click', e => {
            const b = e.target.closest('[data-god]');
            if (!b || !this.myTurn) return;
            $('draft').close();
            this.send({ type: 'god', god: b.dataset.god });
        });
        $('my-god').addEventListener('click', () => $('god-picker').showModal());
        $('god-list').addEventListener('click', e => {
            const b = e.target.closest('[data-god]');
            if (!b) return;
            this.settings.myGod = b.dataset.god;
            saveSettings(this.settings);
            this.renderSettings();
            $('god-picker').close();
        });
        guardStart($('start'), peekSavedGame, () => this.startNew());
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
        // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
        $('home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('online-button').addEventListener('click', () => this.online.open());
        $('undo').addEventListener('click', () => this.undo());
        $('hint').addEventListener('click', () => this.showHint());
        const help = $('help');
        $('open-help-title').addEventListener('click', () => help.showModal());
        $('open-help-game').addEventListener('click', () => {
            this.controller?.pause?.(); // ローカル対戦だけ、読んでいる間 CPU を止める
            help.showModal();
        });
        help.addEventListener('close', () => this.controller?.resume?.());
        document.querySelectorAll('dialog').forEach(d => {
            d.querySelector('.close')?.addEventListener('click', () => d.close());
            if (d.id !== 'result') d.addEventListener('click', e => { if (e.target === d) d.close(); });
        });
        $('look').addEventListener('click', () => $('result').close());
        $('again').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
            else this.playAgain();
        });
        $('result-home').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) this.online.leave();
            else this.showTitle();
        });
        $('board').addEventListener('click', e => {
            const hit = e.target.closest('.hit');
            if (hit) this.onCell(Number(hit.dataset.cell), e.detail);
        });
        // 名前を押すと神の力を見せる
        $('screen-game').addEventListener('click', e => {
            const panel = e.target.closest('.panel[data-seat]');
            if (panel) this.showGod(Number(panel.dataset.seat));
        });
        $('actions').addEventListener('click', e => {
            const b = e.target.closest('button[data-act]');
            if (b) this.onAction(b.dataset.act);
        });
        document.addEventListener('contextmenu', e => e.preventDefault());
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.review.reset();
        this.controller?.stop();
        this.controller = null;
        this.renderSettings();
        $('resume').hidden = !peekSavedGame();
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('online-button').hidden = !this.online.available;
        $('screen-game').hidden = true;
        $('screen-title').hidden = false;
    }

    renderSettings() {
        const s = this.settings;
        document.querySelectorAll('#count button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === s.count)));
        // 時計は2人分なので、持ち時間は2人のときだけ選べる
        const clock = document.querySelector('#screen-title .clock-setting');
        if (clock) clock.hidden = s.count !== 2;
        document.querySelectorAll('#level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === s.level)));
        document.querySelectorAll('#gods button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.gods === (!s.gods ? 'off' : s.draft ? 'draft' : 'on'))));
        document.querySelectorAll('#god-list [data-god]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.god === s.myGod)));
        // 神の力は2人のときだけ
        $('gods-row').hidden = s.count !== 2;
        $('my-god-row').hidden = s.count !== 2 || !s.gods || s.draft;
        $('my-god-name').textContent = s.myGod === 'random' ? 'おまかせ' : GOD_NAMES[s.myGod];
    }

    startNew() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level, gods, draft, myGod } = this.settings;
        const players = count === 4
            // 席 0・2 が同じチーム（あなたの味方は CPU 2）
            ? [{ name: currentUser() || 'あなた' }, { name: 'CPU 1', isCPU: true }, { name: 'CPU 2', isCPU: true }, { name: 'CPU 3', isCPU: true }]
            : count === 2
            ? [{ name: currentUser() || 'あなた' }, { name: 'CPU', isCPU: true }]
            : [{ name: currentUser() || 'あなた' }, { name: 'CPU 1', isCPU: true }, { name: 'CPU 2', isCPU: true }];
        clearSavedGame();
        const options = count === 2 && gods && draft ? { gods: null, draft: true } : { gods: count === 2 && gods ? [myGod, 'random'] : null };
        this.start({ players, options, level });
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
        const controller = new LocalGameController(setup, {
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message)
        });
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    onControllerUpdate() {
        // ヒントを出している間は、今の場面のおすすめに出し直す（自分の番でなくなれば消す）
        if (this.hintCommand) this.applyHint(this.controller.hint());
        const previous = this.view;
        this.render();
        this.playUpdateSound(previous);
        this.announce(previous);
        this.recordLocalResult(previous);
    }

    onControllerError(message) {
        music.play('error');
        this.toast(message);
    }

    // 待った（CPU 戦だけ）：直前の自分の手の前に戻して、画面を描き直す
    undo() {
        if (this.controller?.isOnline || !this.controller?.undo()) return;
        this.beginGame(this.controller);
        music.play('cancel');
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        this.review.reset();
        if (this.controller !== controller) this.controller?.stop();
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        $('hint').hidden = Boolean(controller.isOnline); // ヒントはローカル対戦だけ
        const view = controller.getView();
        this.view = null;
        this.resultShown = view.over;
        this.hintCommand = null;
        this.turnKey = null;
        this.draftShown = false;
        this.seenSeq = view.eventSeq;
        this.layers.workers.replaceChildren();
        this.workerEls.clear();
        $('screen-title').hidden = true;
        $('screen-game').hidden = false;
        this.render({ still: true });
    }

    // ---- 描画 ----

    get myTurn() {
        const v = this.view;
        return !!v && !v.over && v.current === v.seat;
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // 終局に切り替わった1回だけ送る。id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(previous) {
        const v = this.view;
        const controller = this.controller;
        if (!previous || !v || controller?.isOnline || controller?.isReplay) return;
        const finished = v.over;
        const wasOver = previous.over;
        if (!finished || wasOver) return;
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.seed}`, outcome: v.winner === null || v.winner === undefined ? null : this.won(v) ? 'win' : 'loss' });
    }

    // 見る人の側が勝ったか（2対2はチームの番号で勝つ）
    won(v) {
        return v.seat !== null && v.winner === (v.teams ? v.seat % 2 : v.seat);
    }

    // 勝った側の呼び名
    winnerName(v) {
        if (!v.teams) return this.nameOf(v.winner);
        if (v.seat === null) return `${this.nameOf(v.winner)}のチーム`;
        return this.won(v) ? 'あなたのチーム' : '相手チーム';
    }

    // 1回の更新に1つの音。自分の手の音は send で鳴らす。CPU の手は知らせ、自分の番になったらチャイム
    playUpdateSound(previous) {
        const v = this.view;
        if (!previous) return;
        if (v.over) {
            if (!previous.over) music.play(this.won(v) ? 'win' : 'lose');
            return;
        }
        if (this.sending) return;
        const wasMine = !previous.over && previous.current === previous.seat;
        music.play(this.myTurn && !wasMine ? 'turn' : 'notify');
    }

    // だれかが動けずに負けたことと、アテナで上れない番になったことを知らせる
    announce(previous) {
        const v = this.view;
        if (!previous || v.over) return;
        const out = v.events.find(e => e.type === 'out' && e.seq > previous.eventSeq);
        const picked = v.events.find(e => e.type === 'god' && e.seq > previous.eventSeq && e.seat !== v.seat);
        if (picked) this.toast(`${this.nameOf(picked.seat)}は${GOD_NAMES[picked.god]}を選びました`);
        else if (out) this.toast(out.seat === v.seat ? 'あなたは動けなくなりました' : `${this.nameOf(out.seat)}は動けず、負けました`);
        else if (this.myTurn && previous.current !== v.seat && v.phase === 'turn' && upBlocked(this.ruleState(), v.seat)) this.toast('アテナの力で、この番は上れません');
    }

    send(command) {
        this.sending = true;
        const ok = this.controller.send(command);
        this.sending = false;
        if (ok && !this.view.over) music.play(command.type === 'end' ? 'select' : 'place');
        return ok;
    }

    nameOf(seat) {
        return seat === this.view.seat ? (currentUser() || 'あなた') : this.view.players[seat].name;
    }

    render({ still = false } = {}) {
        const view = this.controller.getView();
        this.view = view;
        // 見返しの間は、描く間だけ過去の局面にする（手番・勝敗などの判定は、今のビューのまま）
        this.review.record(view);
        this.view = this.review.apply(view);
        $('undo').disabled = !view.canUndo;
        $('undo').hidden = Boolean(this.controller?.isOnline); // 待ったはローカル対戦だけ
        this.updateChoice();
        this.renderTurn();
        this.renderPanels();
        this.renderBoard(still);
        this.renderActions();
        this.view = view;
        this.updateDraft();
        const review = this.review.status(view, !this.controller.isOnline);
        paintReviewButtons($('screen-game'), review);
        if (review?.reviewing) $('turn-info').textContent = reviewLabel(review);
        if (view.over && !this.resultShown) {
            this.resultShown = true;
            this.resultTimer?.();
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, 800);
        }
    }

    // ドラフトの自分の番が来たら、選ぶ窓を1回開く（閉じたあとは下のボタンから開き直せる）
    updateDraft() {
        if (this.myTurn && this.view.phase === 'draft') {
            if (!this.draftShown) this.showDraft();
            return;
        }
        this.draftShown = false;
        if ($('draft').open) $('draft').close();
    }

    showDraft() {
        const v = this.view;
        if (!this.myTurn || v.phase !== 'draft') return;
        this.draftShown = true;
        const other = v.players.find(p => p.id !== v.seat);
        $('draft-note').textContent = other.god
            ? `${this.nameOf(other.id)}は${GOD_NAMES[other.god]}を選びました：${GOD_POWERS[other.god]}`
            : '3枚から先に1枚選びます。相手は残りの2枚から選びます';
        $('draft-list').innerHTML = (v.offer ?? []).map(g => `<button type="button" class="god-item" data-god="${g}">
            <b>${GOD_NAMES[g]}</b><span>${GOD_POWERS[g]}</span></button>`).join('');
        if (!$('draft').open) $('draft').showModal();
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
        this.hintCommand = null;
        this.render({ still: true });
    }

    // 選べる操作を、動く・建てる・置く・終えるに分ける
    groups() {
        const steps = safeSteps(this.ruleState(), this.view.steps);
        return {
            place: steps.filter(a => a.type === 'place'),
            move: steps.filter(a => a.type === 'move'),
            build: steps.filter(a => a.type === 'build'),
            end: steps.some(a => a.type === 'end')
        };
    }

    // 番の段が変わったら、既定の向き（動く・建てる）と選んだ職人を決め直す
    updateChoice() {
        const v = this.view;
        const key = `${v.current}|${v.phase}|${JSON.stringify(v.turn)}|${v.players.map(p => p.workers.join(',')).join('/')}`;
        const g = this.groups();
        if (key !== this.turnKey) {
            this.turnKey = key;
            this.selected = null;
            this.domeMode = false;
            const t = v.turn;
            const fresh = t.moves === 0 && t.builds === 0 && !t.prebuilt;
            this.mode = fresh ? (g.move.length ? 'move' : 'build') : (g.build.length ? 'build' : 'move');
        }
        if (this.mode === 'move' && !g.move.length && g.build.length) this.mode = 'build';
        if (this.mode === 'build' && !g.build.length && g.move.length) this.mode = 'move';
        // 選べる職人が1人なら、自動で選ぶ
        const actors = this.actors();
        if (!actors.includes(this.selected)) this.selected = actors.length === 1 ? actors[0] : null;
    }

    // 今の向きで選べる職人
    actors() {
        const g = this.groups();
        const list = this.mode === 'move' ? g.move.map(a => a.from) : this.mode === 'build' ? g.build.map(a => a.by) : [];
        return [...new Set(list)];
    }

    targets() {
        if (this.selected === null) return [];
        const g = this.groups();
        if (this.mode === 'move') return g.move.filter(a => a.from === this.selected).map(a => a.to);
        return [...new Set(g.build.filter(a => a.by === this.selected && (!this.domeMode || a.dome || this.view.height[a.at] === 3)).map(a => a.at))];
    }

    // 規則の判定に渡す形（古いビューで athena がなくても動く）
    ruleState() {
        const v = this.view;
        return {
            turn: v.turn, height: v.height, dome: v.dome, current: v.current, athena: v.athena ?? [],
            gods: v.players.map(p => p.god), alive: v.players.map(p => p.alive), workers: v.players.map(p => p.workers)
        };
    }

    renderTurn() {
        const v = this.view;
        let text;
        if (v.over) text = `${this.winnerName(v)}の勝ち`;
        else if (!this.myTurn) text = `${this.nameOf(v.current)}の番`;
        else if (v.phase === 'draft') text = '神を選ぶ';
        else if (v.phase === 'place') text = `職人を置く（あと${2 - v.players[v.seat].workers.length}人）`;
        else {
            const god = v.players[v.seat].god;
            const t = v.turn;
            const g = this.groups();
            if (g.end && god === 'demeter') text = 'もう1回建てられる（別のマス）';
            else if (g.end && god === 'hephaestus') text = '同じマスにもう1段建てられる';
            else if (t.hermes) text = '同じ段なら続けて動ける';
            else if (this.mode === 'move') text = t.prebuilt || upBlocked(this.ruleState(), v.current) ? '動く（上れない）' : t.moves > 0 ? 'もう1回動く' : '動く';
            else text = t.moves > 0 || t.prebuilt ? '建てる' : god === 'prometheus' ? '動く前に建てる' : '動かずに建てる';
        }
        $('turn-info').textContent = text;
    }

    panelHtml(p, extra = '') {
        const v = this.view;
        const cls = ['panel', v.current === p.id && !v.over ? 'active' : '', p.alive ? '' : 'out', extra].join(' ');
        // 2対2は、神の代わりに味方か相手かを出す（色はチームで同じ）
        const team = v.teams && v.seat !== null && p.id !== v.seat ? (p.id % 2 === v.seat % 2 ? '味方' : '相手') : '';
        const god = p.god ? `<b>${GOD_NAMES[p.god]}</b>` : team;
        const supply = extra === 'me' ? `<span class="supply" title="ブロックの残り（1段・2段・3段・ドーム）">残り ${v.supply.slice(1).join('・')}</span>` : '';
        return `<div class="${cls.trim()}" data-seat="${p.id}" ${extra === 'me' ? 'id="me"' : ''}>
            <span class="dot" style="background:${art.SEAT_COLORS[v.teams ? p.id % 2 : p.id]}"></span>
            <div class="who"><span class="name">${escapeHtml(this.nameOf(p.id))}</span><span class="god">${god}${p.alive ? '' : '　負け'}${god && supply ? '　' : ''}${supply}</span></div>
        </div>`;
    }

    renderPanels() {
        const v = this.view;
        const others = [];
        for (let i = 1; i < v.players.length; i++) others.push(v.players[(v.seat + i) % v.players.length]);
        $('rivals').innerHTML = others.map(p => this.panelHtml(p)).join('');
        $('me').outerHTML = this.panelHtml(v.players[v.seat], 'me');
    }

    // 前の自分の番のあとの、ほかの人の出来事。マス → 'from'（動いた元）・'to'（動いた先・置いた先）・'built'（建てた）
    lastTurnCells() {
        const events = this.view.events.filter(e => ['move', 'build', 'place'].includes(e.type));
        const me = this.view.seat;
        let i = events.length - 1;
        // 自分の番の途中は、自分の操作を飛ばして、その前の相手の手を残す
        if (this.view.current === me) while (i >= 0 && events[i].seat === me) i--;
        const cells = new Map();
        const mark = (cell, kind) => cells.set(cell, (cells.get(cell) ?? new Set()).add(kind));
        for (; i >= 0 && events[i].seat !== me; i--) {
            const e = events[i];
            if (e.type === 'move') {
                mark(e.from, 'from');
                mark(e.to, 'to');
                if (e.forced) {
                    mark(e.forced.from, 'from');
                    mark(e.forced.to, 'to');
                }
            } else if (e.type === 'build') mark(e.at, 'built');
            else mark(e.to, 'to');
        }
        return cells;
    }

    renderBoard(still) {
        const v = this.view;
        const L = this.layers;
        // 新しく建てた段（落ちてくるように見せる）
        const fresh = new Map();
        const freshEvents = still ? [] : v.events.filter(e => e.seq > this.seenSeq && (e.type === 'move' || e.type === 'build'));
        if (!still) freshEvents.filter(e => e.type === 'build').forEach(e => fresh.set(e.at, e.dome ? 'dome' : e.height));
        this.seenSeq = v.eventSeq;
        // 職人の移動（transform の遷移 .3s）や建てた段の落下（.drop .3s）が終わるまで、CPU の手を待たせる
        if (freshEvents.length) Motion.hold(300);
        const mine = this.myTurn;
        const targets = mine ? new Set(this.targets()) : new Set();
        const actors = mine && v.phase === 'turn' ? new Set(this.actors()) : new Set();
        const places = mine && v.phase === 'place' ? new Set(this.groups().place.map(a => a.to)) : new Set();
        const last = this.lastTurnCells();
        const hinted = mine ? this.hintCell() : null;
        L.scene.replaceChildren();
        L.hits.replaceChildren();
        for (let y = 0; y < N; y++) {
            for (let x = 0; x < N; x++) {
                const c = y * N + x;
                const h = v.height[c];
                art.drawTower(L.scene, x, y, h, v.dome[c], fresh.get(c) ?? null);
                // 相手の手の印は、ドームにも、ほかの印の上にも重ねる
                const drawLast = () => last.get(c)?.forEach(kind => art.drawMark(L.scene, x, y, h, `last ${kind}`));
                if (v.dome[c]) {
                    if (targets.has(c)) art.drawMark(L.scene, x, y, h, 'build');
                    drawLast();
                    continue;
                }
                if (places.has(c)) art.drawMark(L.scene, x, y, h, 'move').classList.toggle('recommended', c === hinted);
                else if (targets.has(c)) {
                    const m = art.drawMark(L.scene, x, y, h, this.mode === 'move' ? 'move' : 'build');
                    if (this.domeMode) m.classList.add('dome-mode');
                    m.classList.toggle('recommended', c === hinted);
                } else if (c === this.selected) art.drawMark(L.scene, x, y, h, 'select');
                else if (actors.has(c)) art.drawMark(L.scene, x, y, h, 'can');
                drawLast();
            }
        }
        // 押す判定（塔の正面も含めた柱の形。手前の行が上に重なる）
        for (let y = 0; y < N; y++) {
            for (let x = 0; x < N; x++) {
                const c = y * N + x;
                const top = art.cellY(y) - v.height[c] * art.L - (v.height[c] ? 6 : 0);
                art.el('rect', { class: 'hit', 'data-cell': c, x: art.cellX(x), y: top, width: art.W, height: art.cellY(y) + art.D - top }, L.hits);
            }
        }
        // 職人
        const alive = new Set();
        // 2対2は、同じチームの2人が同じ職人を持つので、チームごとに1回だけ描く
        (v.teams ? v.players.slice(0, 2) : v.players).forEach(p => p.workers.forEach((c, i) => {
            const key = `${p.id}-${i}`;
            alive.add(key);
            let g = this.workerEls.get(key);
            const isNew = !g;
            if (!g) {
                g = art.createWorker(p.id, L.workers);
                this.workerEls.set(key, g);
            }
            g.classList.toggle('still', still || isNew);
            g.classList.toggle('selected', mine && c === this.selected);
            art.placeWorker(g, xOf(c), yOf(c), v.height[c]);
        }));
        for (const [key, g] of this.workerEls) {
            if (!alive.has(key)) {
                g.remove();
                this.workerEls.delete(key);
            }
        }
        // 奥の職人から描く（手前の職人が上に重なる）
        [...this.workerEls.values()]
            .sort((a, b) => parseFloat(a.style.transform.split(',')[1]) - parseFloat(b.style.transform.split(',')[1]))
            .forEach(g => L.workers.appendChild(g));
    }

    renderActions() {
        const actions = $('actions');
        // 終局のあと：結果を閉じたあとも開き直せるように、「結果」と「もう一度」を出す
        // 見返しの間も出すので、今の局面で判定する
        if (this.controller?.getView().over) {
            actions.innerHTML = `<button type="button" class="btn secondary small" data-act="result">結果</button>${this.controller?.lobby?.spectator ? '' : '<button type="button" class="btn primary small" data-act="again" data-result-guard>もう一度</button>'}`;
            return;
        }
        if (this.myTurn && this.view.phase === 'draft') {
            actions.innerHTML = '<button type="button" class="btn primary small" data-act="draft">神を選ぶ</button>';
            return;
        }
        if (!this.myTurn || this.view.phase !== 'turn') {
            actions.innerHTML = '';
            return;
        }
        const g = this.groups();
        const parts = [];
        if (g.move.length && g.build.length) {
            parts.push(`<div class="segmented small" role="radiogroup" aria-label="動く・建てる">
                <button type="button" role="radio" data-act="mode-move" aria-checked="${this.mode === 'move'}">動く</button>
                <button type="button" role="radio" data-act="mode-build" aria-checked="${this.mode === 'build'}">建てる</button></div>`);
        }
        if (this.mode === 'build' && g.build.some(a => a.dome)) {
            parts.push(`<button type="button" class="toggle" data-act="dome" aria-pressed="${this.domeMode}">ドーム</button>`);
        }
        if (g.end) parts.push(`<button type="button" class="btn secondary small${this.hintCommand?.type === 'end' ? ' recommended' : ''}" data-act="end">終える</button>`);
        actions.innerHTML = parts.join('');
    }

    // ---- 操作 ----

    onAction(act) {
        if (act === 'result') return this.showResult();
        if (act === 'again') return $('again').click(); // 結果の窓の「もう一度」と同じ
        if (!this.myTurn) return;
        if (act === 'draft') return this.showDraft();
        if (act === 'mode-move' || act === 'mode-build') {
            this.mode = act === 'mode-move' ? 'move' : 'build';
            this.selected = null;
            music.play('select');
            this.render();
        } else if (act === 'dome') {
            this.domeMode = !this.domeMode;
            music.play('select');
            this.render();
        } else if (act === 'end') {
            this.send({ type: 'end' });
        }
    }

    // detail は click の回数（読み上げ・キーボードの操作は 0）
    onCell(c, detail = 0) {
        if (!this.myTurn) return;
        // 建てた・動いたマスをすぐもう一度押すと、能力で2段目が建つ・建てた所へ動くので、その2回目は捨てる
        if (detail > 0 && this.placed?.cell === c && performance.now() < this.placed.until) return;
        const act = (command) => {
            this.placed = { cell: c, until: performance.now() + TAP_GUARD_MS };
            this.send(command);
        };
        const v = this.view;
        const g = this.groups();
        if (v.phase === 'place') {
            if (g.place.some(a => a.to === c)) act({ type: 'place', to: c });
            return;
        }
        // 選べる職人を押したら、選び直す
        if (this.actors().includes(c) && !(this.selected !== null && this.targets().includes(c))) {
            this.selected = c;
            music.play('select');
            this.render();
            return;
        }
        // 動く前に建てると負ける所は、理由を出す（その職人の建て方がすべてそうなら、職人を押したときも）
        if (this.mode === 'build') {
            const trapped = v.steps.filter(a => a.type === 'build' && !g.build.some(b => b.by === a.by && b.at === a.at));
            const buildable = g.build.some(b => b.by === this.selected && b.at === c);
            if (!buildable && trapped.some(a => a.at === c)) return this.refuse('ここに建てると、この職人が動けなくなります');
            if (trapped.some(a => a.by === c) && !this.actors().includes(c)) return this.refuse('この職人は、先に建てると動けなくなります');
        }
        if (this.selected === null) {
            if (v.players[v.seat].workers.includes(c)) this.toast(this.mode === 'move' ? 'その職人は動けません' : 'その職人は建てられません');
            return;
        }
        if (this.mode === 'move') {
            const step = g.move.find(a => a.from === this.selected && a.to === c);
            if (step) act(step);
            else this.explain({ type: 'move', from: this.selected, to: c });
            return;
        }
        const options = g.build.filter(a => a.by === this.selected && a.at === c);
        const step = options.find(a => !!a.dome === this.domeMode) ?? options[0];
        if (step) act(step);
        else this.explain({ type: 'build', by: this.selected, at: c });
    }

    // できないマスを押したときに、規則の側の理由を出す
    explain(command) {
        this.refuse(reasonFor(this.ruleState(), command));
    }

    refuse(text) {
        music.play('error');
        this.toast(text);
    }

    // ---- ダイアログ・知らせ ----

    showGod(seat) {
        const p = this.view?.players[seat];
        if (!p?.god) return;
        $('god-info-name').textContent = `${this.nameOf(seat)}：${GOD_NAMES[p.god]}`;
        $('god-info-text').textContent = GOD_POWERS[p.god];
        $('god-info').showModal();
    }

    showResult() {
        const v = this.view;
        if (!v?.over || $('screen-game').hidden) return;
        const won = this.won(v);
        $('result-title').textContent = won && !v.teams ? 'あなたの勝ち' : `${this.winnerName(v)}の勝ち`;
        const reason = v.result.reason;
        $('result-detail').textContent = reason === 'climb' ? '3段目に上りました'
            : reason === 'pan' ? '2段以上下りました（パン）'
            : v.seat === null ? (v.teams ? '負けた側のチームが動けなくなりました' : 'ほかの人が動けなくなりました')
            : v.teams ? `${this.won(v) ? '相手' : 'あなたの'}チームが動けなくなりました`
            : won ? 'ほかの人が動けなくなりました' : v.players[v.seat].alive ? '' : 'あなたは動けなくなりました';
        $('result').showModal();
    }

    // ---- ヒント ----

    // おすすめの1歩を、職人と行き先を選んだ状態にして印を付ける（画面だけ。記録には入れない）
    showHint() {
        const command = this.myTurn ? this.controller?.hint() : null;
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.applyHint(command);
        music.play('select');
        this.render();
        const text = command.type === 'god' ? GOD_NAMES[command.god] : { place: '白い枠のマスに職人を置く', move: '白い枠のマスへ動く', build: command.dome ? '白い枠のマスにドームを建てる' : '白い枠のマスに建てる', end: '番を終える' }[command.type] ?? '';
        this.toast(`おすすめ：${text}`);
    }

    applyHint(command) {
        this.hintCommand = command;
        if (command?.type === 'move') {
            this.mode = 'move';
            this.selected = command.from;
        } else if (command?.type === 'build') {
            this.mode = 'build';
            this.selected = command.by;
            this.domeMode = !!command.dome;
        }
    }

    // おすすめの行き先のマス（選んでいる職人がおすすめと同じときだけ）
    hintCell() {
        const c = this.hintCommand;
        if (!c) return null;
        if (c.type === 'place') return c.to;
        if (c.type === 'move' && this.mode === 'move' && this.selected === c.from) return c.to;
        if (c.type === 'build' && this.mode === 'build' && this.selected === c.by) return c.at;
        return null;
    }

    toast(message) {
        const t = $('toast');
        t.textContent = message;
        // 盤とおすすめの印を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('board').getBoundingClientRect();
        t.style.top = board.height ? `${Math.max(8, board.top - t.offsetHeight - 8)}px` : '';
        t.style.bottom = board.height ? 'auto' : '';
        t.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
    }
}

// 持ち時間の選択・対局の時計・時間切れの表示・遊び方は clock-ui.js
export default withClockUI(UI, { game: 'santorini', seats: '#screen-game .panel[data-seat]', notify: () => music.play('notify') });
