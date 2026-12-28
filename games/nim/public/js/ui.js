/**
 * 画面（タイトル・ゲーム・最後の結果・記録・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 石は、タップするとその石から右はしまでが選ばれ、指でなぞると選ぶ数が変わる。「取る」で確定する
 * 届いたイベントのうち新しいもの（取った）を、描く前に石の複製を飛ばして動きで見せる
 */

import {
    MIN_PLAYERS, MAX_PLAYERS, MIN_PILES, MAX_PILES, STONE_CHOICES, LIMIT_CHOICES, RULES, LAYOUTS, standardPiles, KAYLES_PINS, KAYLES_RANDOM,
    normalizePiles, normalizeLayout, normalizeMaxStones, normalizeRule, normalizeLimit, WYTHOFF_EXTRA
} from './game.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { loadRecords } from './records.js';
import { stoneSvg, pinSvg, titleArtSvg } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { nimValue, nimSum, isWinning, coldPair, BOTH, segmentsOf, kaylesValue, kaylesSum } from './nim-math.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, reviewStepOf, reviewLabel, reviewButtonHtml } from './review-kit.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'nim.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAME = 'CPU1';
const TAKE_MS = 640;            // 取った石が飛ぶ時間
const RESULT_DELAY_MS = 1000;   // 最後の手から、結果を出すまでの間
const RULE_NOTES = { normal: '最後の石を取った人の勝ち', misere: '最後の石を取った人の負け（最後は取らされたら負け）', odd: '全部なくなったとき、取った数の合計が奇数の人の勝ち', wythoff: '2山。片方から好きな数か、両方から同じ数。最後を取ると勝ち', kayles: '1本か隣り合う2本を倒す。倒せなくなった人の負け' };
const RULE_SHORT = { normal: 'ふつう', misere: 'ミゼア', odd: '奇数で勝ち', wythoff: 'ワイソフ', kayles: 'ケイレス' };
const moveText = ({ pile, count }, kayles = false) => (kayles ? `左から${pile + 1}${count === 2 ? `・${pile + 2}` : ''}本目`
    : pile === BOTH ? `両方から${count}個ずつ` : `山${pile + 1}から${count}個`);
const FIRST = { you: 'あなた', cpu: 'CPU' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reducedMotion = () => !Motion.enabled(); // 動きを減らす設定のとき
const limitLabel = (limit) => (limit > 0 ? `${limit}個まで` : '上限なし');
const segment = (items, current, attr) => items.map(([value, label]) =>
    `<button data-${attr}="${value}" role="radio" aria-checked="${value === current}" class="${value === current ? 'on' : ''}">${label}</button>`).join('');

// 山の並びの説明（「3・4・5」）。ランダムのときは決まっていないので、山の数だけ
export const layoutText = ({ piles, layout, maxStones, rule }) => {
    if (rule === 'kayles') return layout === 'standard' ? `1列（${KAYLES_PINS}本）` : `1列・ランダム（${KAYLES_RANDOM[0]}〜${KAYLES_RANDOM[1]}本、1本抜け）`;
    const count = rule === 'wythoff' ? 2 : piles;
    return layout === 'standard'
        ? `${count}山（${standardPiles(piles, rule).join('・')}）`
        : `${count}山・ランダム（各1〜${rule === 'wythoff' ? maxStones + WYTHOFF_EXTRA : maxStones}個）`;
};

function loadSettings(key = SETTINGS_KEY) {
    const fallback = { level: 'normal', first: 'you', piles: 3, layout: 'standard', maxStones: 7, rule: 'normal', limit: 0, practice: false };
    try {
        const saved = loadJson(key, {}) ?? {};
        return {
            level: normalizeLevel(saved.level),
            first: saved.first === 'cpu' ? 'cpu' : 'you',
            piles: normalizePiles(saved.piles),
            layout: normalizeLayout(saved.layout),
            maxStones: normalizeMaxStones(saved.maxStones),
            rule: normalizeRule(saved.rule),
            limit: normalizeLimit(saved.limit),
            practice: saved.practice === true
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
        this.controller = null;
        this.view = null;
        // 終局のあとの見返し（名前の欄と石の山を描くのに使う、手で変わる項目）
        this.review = createReview({ fields: ['piles', 'lastMove', 'players', 'turn', 'winners'] });
        this.lastSeq = 0;
        this.lastRecord = null;
        this.resultTimer = null;
        this.timers = [];
        this.selection = null;     // 選んでいる石：{ pile, count }
        this.both = false;         // ワイソフ：両方の山から同じ数を選ぶ
        this.hintMove = null;      // ヒントのおすすめ：{ pile, count }
        this.drag = null;
        this.bindStatic();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ニム',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'rule', label: 'ルール', options: Object.entries(RULE_SHORT).map(([value, label]) => ({ value, label })) },
                { key: 'piles', label: '山の数', options: Array.from({ length: MAX_PILES - MIN_PILES + 1 }, (_, i) => ({ value: MIN_PILES + i, label: `${MIN_PILES + i}山` })) },
                { key: 'layout', label: '配置', options: Object.entries(LAYOUTS).map(([value, label]) => ({ value, label })) },
                { key: 'maxStones', label: '石の数（ランダム）', options: STONE_CHOICES.map(value => ({ value, label: `〜${value}個` })) },
                { key: 'limit', label: '取れる数', options: LIMIT_CHOICES.map(value => ({ value, label: limitLabel(value) })) },
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) },
                clockSetting(FISCHER_PRESETS)
            ],
            onStart: (controller) => this.begin(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => this.showTitle()
        });
        this.renderTitleArt();
        renderHelpPictures($('#help'));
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
                onUpdate: () => this.onUpdate(),
                onError: (message) => {
                    music.play('error');
                    this.toast(message);
                },
                onRecord: (record) => { this.lastRecord = record; }
            });
        } catch (error) {
            // 保存が壊れていたら消して、タイトルに戻る
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.begin(controller);
    }

    // 待った（CPU 戦だけ）：直前の自分の手の前に戻して、画面を描き直す
    undo() {
        if (this.controller?.isOnline || !this.controller?.undo()) return;
        this.resultTimer?.();
        this.resultTimer = null;
        this.lastRecord = null;   // 取り消した結果の記録（連勝など）を、次の結果の窓に出さない
        this.clearTimers();
        $('#result').close();
        this.begin(this.controller);
        music.play('cancel');
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    begin(controller) {
        if (this.controller !== controller) this.stopGame();
        // オンラインの再戦は同じコントローラーで始まるので、前の結果の窓をここで閉じる
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = this.controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は動かさない
        this.selection = null;
        this.hintMove = null;
        this.both = false;
        this.review.reset();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.afterRender();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { level, first, piles, layout, maxStones, rule, limit } = this.settings;
        const me = { name: currentUser() || 'あなた', isCPU: false };
        const cpu = { name: CPU_NAME, isCPU: true };
        this.startGame({ players: first === 'you' ? [me, cpu] : [cpu, me], options: { piles, layout, maxStones, rule, limit }, level });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY), practice: chosen.practice };
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    stopGame() {
        this.resultClosed = false;
        this.recordFinished();
        this.controller?.stop();
        this.controller = null;
        this.lastRecord = null;
        this.resultTimer?.();
        this.resultTimer = null;
        this.clearTimers();
        this.selection = null;
        this.hintMove = null;
        this.drag = null;
        $('#fx').innerHTML = '';
        if ($('#result').open) $('#result').close();
    }

    // ---- 固定の部品 ----

    bindStatic() {
        window.addEventListener('pagehide', () => this.recordFinished());
        const choose = (selector, attr, key) => $(selector).addEventListener('click', (event) => {
            const button = event.target.closest(`button[data-${attr}]`);
            if (button) this.changeSetting({ [key]: button.dataset[attr] });
        });
        choose('#level', 'level', 'level');
        choose('#rule', 'rule', 'rule');
        choose('#first', 'first', 'first');
        choose('#layout', 'layout', 'layout');
        $('#stones').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-stones]');
            if (button) this.changeSetting({ maxStones: Number(button.dataset.stones) });
        });
        $('#limit').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-limit]');
            if (button) this.changeSetting({ limit: Number(button.dataset.limit) });
        });
        $('#practice').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-practice]');
            if (button) this.changeSetting({ practice: button.dataset.practice === 'on' });
        });
        $('#piles-down').addEventListener('click', () => this.changeSetting({ piles: this.settings.piles - 1 }));
        $('#piles-up').addEventListener('click', () => this.changeSetting({ piles: this.settings.piles + 1 }));
        $('#open-config').addEventListener('click', () => $('#config').showModal());
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startGame(saved);
            else {
                notifyBrokenSave();
                this.showTitle();
            }
        });
        // 結果の窓を閉じたら（盤を見る・戻る操作）、操作の欄に「結果」と「もう一度」を出す
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result').addEventListener('close', () => {
            if (!this.controller || $('#result').open || !(this.view?.phase === 'end')) return;
            this.resultClosed = true;
            this.renderActions(this.view);
        });
        // 終局のあとの見返しの ‹ ›
        $('#screen-game').addEventListener('click', (event) => {
            const delta = reviewStepOf(event);
            if (delta) this.stepReview(delta);
        });
        $('#actions').addEventListener('click', (event) => {
            const act = event.target.closest('[data-end]')?.dataset.end;
            if (act === 'result') $('#result').showModal();
            else if (act === 'again') $('#again').click();
        });
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            document.querySelectorAll('dialog[open]').forEach(d => d.close());
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle())); // オンラインは確かめてから部屋を出る
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#undo').addEventListener('click', () => this.undo());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#open-records').addEventListener('click', () => this.showRecords());

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled || !this.myTurn()) return;
            if (button.dataset.act === 'clear') return this.select(null);
            if (button.dataset.act === 'both') {
                this.both = !this.both;
                return this.select(null);
            }
            if (button.dataset.act === 'take' && this.selection) this.take();
        });

        // 石を選ぶ：タップでその石から右はしまで、なぞると数が変わる
        const piles = $('#piles');
        piles.addEventListener('pointerdown', (event) => this.onPointerDown(event));
        piles.addEventListener('pointermove', (event) => this.onPointerMove(event));
        const end = () => this.onPointerUp();
        piles.addEventListener('pointerup', end);
        piles.addEventListener('pointercancel', () => { this.drag = null; });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    changeSetting(change) {
        const next = { ...this.settings, ...change };
        next.level = normalizeLevel(next.level);
        next.first = next.first === 'cpu' ? 'cpu' : 'you';
        next.piles = normalizePiles(next.piles);
        next.layout = normalizeLayout(next.layout);
        next.maxStones = normalizeMaxStones(next.maxStones);
        next.rule = normalizeRule(next.rule);
        next.limit = normalizeLimit(next.limit);
        next.practice = next.practice === true;
        this.settings = next;
        saveSettings(next);
        this.renderSetup();
    }

    renderSetup() {
        const { level, first, piles, layout, maxStones, rule, limit, practice } = this.settings;
        $('#level').innerHTML = segment(Object.entries(LEVELS), level, 'level');
        $('#rule').innerHTML = segment(Object.entries(RULE_SHORT), rule, 'rule');
        $('#rule-note').textContent = RULE_NOTES[rule];
        $('#first').innerHTML = segment(Object.entries(FIRST), first, 'first');
        const two = rule === 'wythoff';
        const kayles = rule === 'kayles';
        const fixed = two || kayles;   // 山の数と取れる数を選べない
        $('#config-summary').textContent = `${layoutText(this.settings)}・${kayles ? '2本まで' : limitLabel(two ? 0 : limit)}`;
        $('#piles-value').textContent = kayles ? '1列' : `${two ? 2 : piles}山`;
        $('#piles-down').disabled = fixed || piles <= MIN_PILES;
        $('#piles-up').disabled = fixed || piles >= MAX_PILES;
        $('#layout').innerHTML = segment(Object.entries(LAYOUTS), layout, 'layout');
        $('#stones-row').hidden = layout !== 'random' || kayles;
        $('#stones').innerHTML = segment(STONE_CHOICES.map(n => [n, `〜${n}個`]), maxStones, 'stones');
        $('#limit').innerHTML = segment(LIMIT_CHOICES.map(n => [n, n > 0 ? `${n}個まで` : 'なし']), fixed ? 0 : limit, 'limit');
        $('#limit').querySelectorAll('button').forEach(b => { b.disabled = fixed; });
        $('#practice').innerHTML = segment([['off', 'なし'], ['on', 'ニム和を見る']], practice ? 'on' : 'off', 'practice');
        $('#config-preview').innerHTML = layout === 'standard' && kayles
            ? `<div class="prev-pins">${Array.from({ length: KAYLES_PINS }, () => `<span>${pinSvg()}</span>`).join('')}</div>`
            : layout === 'standard'
            ? standardPiles(piles, rule).map(n => `<div class="prev-row">${Array.from({ length: n }, (_, i) => `<span class="prev-stone">${stoneSvg(n * 3 + i)}</span>`).join('')}</div>`).join('')
            : `<p class="muted">${kayles ? '始めるたびに、ピンの本数と抜けている1本の場所がランダムに決まります' : '始めるたびに、山の数と石の数がランダムに決まります'}</p>`;
        $('#config-note').textContent = practice ? '練習：自分の番に、各山のニム和と勝ちの手を表示します（CPU 対戦のみ）' : '';
        const records = loadRecords();
        $('#best-line').textContent = records.plays === 0 ? '' : `${records.wins}勝 / ${records.plays}回`;
    }

    renderTitleArt() {
        $('#title-art').innerHTML = titleArtSvg();
    }

    // ---- 石を選ぶ ----

    myTurn() {
        const view = this.view;
        return !!view && view.phase !== 'end' && view.turn === view.you;
    }

    stoneAt(event) {
        return event.target.closest?.('.stone');
    }

    // pile の idx 番目の石を選ぶ：その石から右はしまで（上限があれば、右はしから上限の数まで）
    pickStone(pile, idx) {
        const n = this.view.piles[pile];
        // 両方から取るときは、少ないほうの山の数まで
        const both = this.both && Math.min(...this.view.piles) > 0;
        const max = both ? Math.min(...this.view.piles) : this.view.limit > 0 ? Math.min(n, this.view.limit) : n;
        this.select({ pile: both ? BOTH : pile, count: Math.max(1, Math.min(max, n - idx)) });
    }

    // ケイレス：隣のピンをもう1本タップすると2本になる。同じ1本をもう一度タップすると外す
    pickPin(i) {
        const s = this.selection;
        if (s && s.count === 1 && s.pile === i) return this.select(null);
        if (s && s.count === 1 && Math.abs(s.pile - i) === 1) return this.select({ pile: Math.min(s.pile, i), count: 2 });
        this.select({ pile: i, count: 1 });
    }

    onPointerDown(event) {
        const stone = this.stoneAt(event);
        if (!stone || !this.myTurn()) return;
        const pile = Number(stone.dataset.pile);
        if (this.view.kayles) {
            this.pickPin(pile);
            this.drag = { kayles: true, pile, moved: false, id: event.pointerId };
            return;
        }
        const before = this.selection;
        this.pickStone(pile, Number(stone.dataset.idx));
        // 選んだものと同じところをもう一度タップしたら、選びを外す（なぞった場合は外さない）
        const same = before && before.pile === this.selection.pile && before.count === this.selection.count;
        this.drag = { pile, moved: false, same, id: event.pointerId };
    }

    onPointerMove(event) {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.id) return;
        if (drag.kayles) return this.dragPins(drag, event.clientX);
        const row = document.querySelector(`.stones[data-pile="${drag.pile}"]`);
        const stones = row ? [...row.querySelectorAll('.stone')] : [];
        if (stones.length === 0) return;
        // 指のいる x に、いちばん近い石
        let best = 0;
        let bestDistance = Infinity;
        stones.forEach((el, i) => {
            const rect = el.getBoundingClientRect();
            const distance = Math.abs(rect.left + rect.width / 2 - event.clientX);
            if (distance < bestDistance) { best = i; bestDistance = distance; }
        });
        const before = this.selection;
        this.pickStone(drag.pile, best);
        if (!before || before.count !== this.selection.count) drag.moved = true;
    }

    // ケイレス：なぞった先が隣のピンなら2本
    dragPins(drag, x) {
        let best = null;
        let bestDistance = Infinity;
        document.querySelectorAll('#piles .stone').forEach(el => {
            const rect = el.getBoundingClientRect();
            const distance = Math.abs(rect.left + rect.width / 2 - x);
            if (distance < bestDistance) { best = Number(el.dataset.pile); bestDistance = distance; }
        });
        if (best === null || Math.abs(best - drag.pile) > 1 || (best === drag.pile && !drag.moved)) return;
        drag.moved = true;
        this.select({ pile: Math.min(best, drag.pile), count: best === drag.pile ? 1 : 2 });
    }

    onPointerUp() {
        const drag = this.drag;
        this.drag = null;
        if (drag && !drag.moved && drag.same) this.select(null);
    }

    // 選びを変える（null で外す）。石の見た目と、ボタンと、説明を更新する
    select(selection) {
        const changed = JSON.stringify(selection) !== JSON.stringify(this.selection);
        this.selection = selection;
        if (selection) this.hintMove = this.hintMove && this.hintMove.pile === selection.pile && this.hintMove.count === selection.count ? this.hintMove : null;
        if (changed && selection) music.play('select');
        this.markStones();
        this.renderActions();
        $('#status').textContent = this.statusText();
    }

    markStones() {
        const view = this.view;
        const practiceHint = this.practiceMove();
        document.querySelectorAll('#piles .stone').forEach(el => {
            const pile = Number(el.dataset.pile);
            const idx = Number(el.dataset.idx);
            const from = view.piles[pile];
            const inSel = (m) => m && (view.kayles ? pile >= m.pile && pile < m.pile + m.count : (m.pile === pile || m.pile === BOTH) && idx >= from - m.count);
            el.classList.toggle('sel', Boolean(inSel(this.selection)));
            el.classList.toggle('rec', Boolean(inSel(this.hintMove) || inSel(practiceHint)));
        });
    }

    take() {
        const { pile, count } = this.selection;
        this.selection = null;
        this.hintMove = null;
        this.controller?.send({ type: 'take', pile, count });
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.selection = null;
        this.hintMove = null;
        this.drag = null;
        const takes = fresh.filter(e => e.type === 'take');
        // 描き直す前の画面から、取られる石を複製して飛ばす（一度に1手のときだけ）
        const animated = takes.length === 1 && !reducedMotion();
        if (animated) this.flyStones(takes[0]);
        this.playSound(fresh);
        this.render();
        if (animated) Motion.hold(TAKE_MS);
        this.afterRender();
    }

    // 新しい出来事から効果音を鳴らす。自分の手は capture、相手の手は notify、自分の番になったら turn、終わりは勝ち負け
    playSound(fresh) {
        const view = this.view;
        if (fresh.length === 0) return;
        const end = fresh.find(e => e.type === 'end');
        const take = fresh.find(e => e.type === 'take');
        if (end) return this.sfx(end.winners.includes(view.you) ? 'win' : 'lose', take ? 450 : 300);
        if (take) this.sfx(take.seat === view.you ? 'capture' : 'notify');
        const turn = fresh.find(e => e.type === 'turn');
        if (turn?.seat === view.you && !take) this.sfx('turn');
        else if (turn?.seat === view.you) this.sfx('turn', 450);
    }

    sfx(name, delay = 0) {
        if (delay <= 0 || reducedMotion()) return music.play(name);
        this.timers.push(setTimeout(() => music.play(name), delay));
    }

    // ---- ヒント ----

    showHint() {
        const command = this.controller?.hint();
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintMove = { pile: command.pile, count: command.count };
        this.select({ pile: command.pile, count: command.count });
        this.hintMove = { pile: command.pile, count: command.count };
        this.markStones();
        this.both = command.pile === BOTH;
        this.renderActions();
        $('#actions .take')?.classList.add('recommended');
        this.toast(`おすすめ：${moveText(command, this.view.kayles)}`);
    }

    // 練習モード：自分の番なら、勝ちの手（ローカル対戦だけ）
    practiceMove() {
        if (!this.settings.practice || this.controller?.isOnline || !this.myTurn()) return null;
        const command = this.controller?.hint?.();
        return command ? { pile: command.pile, count: command.count } : null;
    }

    // ---- 動き ----

    later(ms, fn) {
        this.timers.push(setTimeout(fn, Motion.ms(ms)));
    }

    clearTimers() {
        this.timers.forEach(timer => { clearTimeout(timer); clearInterval(timer); });
        this.timers = [];
    }

    // 取られる石の複製を、取った人の名前の行へ飛ばす
    flyStones(event) {
        const both = event.pile === BOTH;
        const target = document.querySelector(`.prow[data-seat="${event.seat}"] .p-taken`)?.getBoundingClientRect();
        const rows = both ? [...document.querySelectorAll('.stones')] : [document.querySelector(`.stones[data-pile="${event.pile}"]`)];
        const stones = this.view.kayles
            ? [...document.querySelectorAll('#piles .stone')].filter(el => Number(el.dataset.pile) >= event.pile && Number(el.dataset.pile) < event.pile + event.count)
            : rows.flatMap((row, i) => (row ? [...row.querySelectorAll('.stone')].slice(both ? event.left[i] : event.left) : []));
        if (stones.length === 0) return;
        const layer = $('#fx');
        stones.forEach((el, i) => {
            const rect = el.getBoundingClientRect();
            const ghost = el.cloneNode(true);
            ghost.className = `ghost${el.classList.contains('sel') ? ' sel' : ''}`;
            ghost.removeAttribute('data-pile');
            Object.assign(ghost.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
            layer.append(ghost);
            const dx = target ? target.left + target.width / 2 - (rect.left + rect.width / 2) : 0;
            const dy = target ? target.top + target.height / 2 - (rect.top + rect.height / 2) : -120;
            const spin = (i % 2 ? 1 : -1) * (90 + i * 25);
            const animation = ghost.animate([
                { transform: 'translate(0, 0) scale(1) rotate(0)', opacity: 1 },
                { transform: `translate(${dx * 0.25}px, ${dy * 0.25 - 26}px) scale(1.15) rotate(${spin * 0.3}deg)`, opacity: 1, offset: 0.3 },
                { transform: `translate(${dx}px, ${dy}px) scale(.25) rotate(${spin}deg)`, opacity: 0.2 }
            ], { duration: Motion.ms(TAKE_MS - 120), delay: Motion.ms(i * 55), easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' });
            animation.finished.then(() => ghost.remove()).catch(() => ghost.remove());
        });
        // 取った人の取った数を、着いたころに光らせる
        this.later(TAKE_MS - 160 + stones.length * 55, () => this.pop(document.querySelector(`.prow[data-seat="${event.seat}"] .p-taken`)));
    }

    pop(el) {
        el?.animate([{ transform: 'scale(.7)', opacity: 0.5 }, { transform: 'scale(1.3)', opacity: 1, offset: 0.55 }, { transform: 'scale(1)' }], { duration: Motion.ms(420), easing: 'ease-out' });
    }

    // 描いたあと：終わったら結果を出す
    afterRender() {
        if (this.view.phase === 'end' && !$('#result').open) {
            this.resultTimer?.();
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // ---- 描く ----

    render() {
        if (!this.view) return;
        // ply を持たないビュー（古いサーバー）は、見返しに残さない
        if (this.view.ply !== undefined) this.review.record(this.reviewable(this.view));
        $('#undo').disabled = !this.view.canUndo;
        $('#undo').hidden = Boolean(this.controller?.isOnline); // 待ったはローカル対戦だけ
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        this.renderTop();
        this.renderBoard();
        this.renderPiles();
        this.renderNimsum();
        this.renderActions();
        $('#status').textContent = this.statusText();
    }

    // 見返しの部品は over で終局を見分ける
    reviewable(view) {
        return { ...view, over: view.phase === 'end' };
    }

    // 名前の欄と石の山を描くビュー（見返しの間は、過去の局面）
    shownView() {
        return this.review.apply(this.reviewable(this.view));
    }

    reviewStatus() {
        return this.review.status(this.reviewable(this.view), !this.controller?.isOnline);
    }

    // delta 手進む（負なら戻る）。表示だけを変え、音や演出は出し直さない
    stepReview(delta) {
        const controller = this.controller;
        if (!controller || this.view?.phase !== 'end') return;
        this.review.step(delta, controller.isOnline ? null
            : () => replayViews(Game, controller.game.persist(), game => this.reviewable(createGameView(game, null))));
        this.render();
    }

    renderTop() {
        const view = this.view;
        $('#round-info').innerHTML = view.phase === 'end' ? '<b>終了</b>'
            : `<b>${RULE_SHORT[view.config.rule]}</b><small>${view.kayles ? '2本まで' : limitLabel(view.limit)}・${view.round}巡目</small>`;
        $('#rule-line').textContent = RULE_NOTES[view.config.rule];
    }

    renderBoard() {
        const view = this.shownView();
        $('#board').innerHTML = view.players.map(p => {
            const cls = [
                view.turn === p.id ? 'cur' : '',
                p.id === view.you ? 'mine' : '',
                view.winners.includes(p.id) ? 'win' : ''
            ].join(' ');
            return `<div class="prow ${cls}" data-seat="${p.id}">
                <span class="p-name">${escapeHtml(p.name)}</span>
                <span class="p-state">${view.phase === 'end' ? (view.winners.includes(p.id) ? '勝ち' : '') : view.turn === p.id ? (view.kayles ? '倒す番' : '取る番') : ''}</span>
                <span class="p-taken-label">${view.kayles ? '倒したピン' : '取った石'}</span><b class="p-taken">${p.taken}</b>${view.odd ? `<span class="p-parity">${p.taken % 2 ? '奇数' : '偶数'}</span>` : ''}</div>`;
        }).join('');
    }

    renderPiles() {
        const view = this.shownView();
        const widest = Math.max(...view.initial);
        const root = $('#piles');
        root.style.setProperty('--n', widest);
        root.style.setProperty('--rows', view.kayles ? 1 : view.piles.length);
        root.classList.toggle('kayles', Boolean(view.kayles));
        const last = view.lastMove;
        if (view.kayles) {
            const pins = view.piles.map((up, i) => (up
                ? `<button type="button" class="stone" data-pile="${i}" data-idx="0" aria-label="左から${i + 1}本目のピン" ${this.myTurn() ? '' : 'tabindex="-1"'}>${pinSvg()}</button>`
                : '<i class="slot"></i>')).join('');
            const left = view.piles.filter(Boolean).length;
            root.innerHTML = `<div class="pile${left === 0 ? ' empty' : ''}"><div class="stones">${pins}</div><b class="pile-count">残り${left}本</b></div>`;
            this.markStones();
            return;
        }
        root.innerHTML = view.piles.map((n, pile) => {
            const stones = Array.from({ length: view.initial[pile] }, (_, idx) => (idx < n
                ? `<button type="button" class="stone" data-pile="${pile}" data-idx="${idx}" aria-label="山${pile + 1}の${idx + 1}個目の石" ${this.myTurn() ? '' : 'tabindex="-1"'}>${stoneSvg(pile * 7 + idx)}</button>`
                : '<i class="slot"></i>')).join('');
            const trail = last && (last.pile === pile || last.pile === BOTH) ? ' last' : '';
            return `<div class="pile${trail}${n === 0 ? ' empty' : ''}">
                <span class="pile-no">${pile + 1}</span>
                <div class="stones" data-pile="${pile}">${stones}</div>
                <b class="pile-count">${n}</b></div>`;
        }).join('');
        this.markStones();
    }

    // 練習モード：山ごとの値（2進数）とニム和
    renderNimsum() {
        const view = this.view;
        const el = $('#nimsum');
        const on = this.settings.practice && !this.controller?.isOnline && view.phase !== 'end';
        el.hidden = !on;
        if (!on) return;
        if (view.kayles) {
            const segments = segmentsOf(view.piles);
            const total = kaylesSum(view.piles);
            const advice = total !== 0 ? '勝てる手があります（水色の印）' : '勝てる手はありません。相手のミスを待ちます';
            el.innerHTML = `<small>続きの本数 ${segments.join('・')} → 値 ${segments.map(kaylesValue).join('・')}・ニム和 <b>${total}</b>・${advice}</small>`;
            return;
        }
        const values = view.piles.map(n => nimValue(n, view.limit));
        const sum = nimSum(view.piles, view.limit);
        const bits = Math.max(1, ...values.map(v => v.toString(2).length), sum.toString(2).length);
        const bin = (v) => v.toString(2).padStart(bits, '0');
        const winning = isWinning(view.piles, { misere: view.misere, limit: view.limit, odd: view.odd, parity: view.players[view.turn].taken % 2 });
        const note = winning ? '勝てる手があります（水色の印）' : '勝てる手はありません。相手のミスを待ちます';
        if (view.wythoff) {
            const [a, b] = coldPair(Math.abs(view.piles[0] - view.piles[1]));
            el.innerHTML = `<small>${isWinning(view.piles, { wythoff: true }) ? '勝てる手があります（水色の印）' : '勝てる手はありません。相手のミスを待ちます'}・差が同じ負けの形は ${a}と${b}</small>`;
            return;
        }
        // 奇数で勝ちはニム和では決まらないので、勝てる手の有無だけを出す
        if (view.odd) {
            el.innerHTML = `<small>${note}</small>`;
            return;
        }
        el.innerHTML = `<div class="ns-line">${values.map(v => `<span class="ns-bits">${bin(v)}</span>`).join('<i>⊕</i>')}<i>＝</i><span class="ns-bits sum${sum === 0 ? ' zero' : ''}">${bin(sum)}</span></div>
            <small>ニム和 <b>${sum}</b>${view.limit > 0 ? `（山の値は石の数を${view.limit + 1}で割った余り）` : ''}・${note}${view.misere ? '（ミゼア：終盤だけ逆）' : ''}</small>`;
    }

    statusText() {
        const view = this.view;
        if (view.phase === 'end') {
            const review = this.reviewStatus();
            return review?.reviewing ? reviewLabel(review) : '';
        }
        const player = view.players[view.turn];
        if (!this.myTurn()) return `${player.name}が考えています`;
        if (this.selection) return `${moveText(this.selection, view.kayles)}。「${view.kayles ? '倒す' : '取る'}」で決める`;
        if (view.kayles) return 'ピンをタップ（隣り合う2本まで）';
        if (view.wythoff && this.both) return '両方の山から同じ数を選びます';
        return view.limit > 0 ? `石をなぞって選びます（1回に${view.limit}個まで）` : '石をなぞって選びます（右はしから、いくつでも）';
    }

    // 終局の盤を見ている間の、操作の欄（観戦者には「もう一度」を出さない）
    renderEndActions() {
        const spectator = [this.view.you, this.view.seat].includes(null);
        const again = spectator ? '' : '<button type="button" class="btn primary" data-end="again">もう一度</button>';
        const review = this.reviewStatus();
        const arrow = (delta) => (review ? reviewButtonHtml(delta, review) : '');
        $('#actions').innerHTML = `${arrow(-1)}<button type="button" class="btn secondary" data-end="result">結果</button>${again}${arrow(1)}`;
    }

    renderActions() {
        // 終局の盤を見ている間は、「結果」と「もう一度」を出す
        if (this.view?.phase !== 'end') this.resultClosed = false;
        else if (this.resultClosed) return this.renderEndActions();
        const view = this.view;
        let html = '';
        if (this.myTurn()) {
            const sel = this.selection;
            const bothButton = view.wythoff
                ? `<button class="btn secondary both${this.both ? ' on' : ''}" data-act="both" aria-pressed="${this.both}" ${Math.min(...view.piles) > 0 ? '' : 'disabled'}>両方から</button>` : '';
            html = `<button class="btn secondary clear" data-act="clear" ${sel ? '' : 'disabled'}>選びなおす</button>${bothButton}
                <button class="btn primary take" data-act="take" ${sel ? '' : 'disabled'}><span>${view.kayles ? '倒す' : '取る'}</span>${sel ? `<small>${moveText(sel, view.kayles)}</small>` : ''}</button>`;
        } else if (view.phase !== 'end') {
            const name = escapeHtml(view.players[view.turn].name);
            html = `<span class="act-label">${name}の番<span class="thinking" aria-hidden="true"><i></i><i></i><i></i></span></span>`;
        }
        $('#actions').innerHTML = html;
        if (this.myTurn() && this.hintMove) $('#actions .take')?.classList.add('recommended');
    }

    // ---- 結果と記録 ----

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    // 勝敗は結果の窓で記録する（終局の直後は待ったで取り消せる）。窓が出る前に離れるときは、ここで記録する
    recordFinished() {
        if (this.view?.phase === 'end') this.recordLocalResult(this.view);
    }

    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !controller.game) return;
        if (controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({
            game: GAME,
            id: `${GAME}-${controller.game.options.seed}`,
            outcome: outcomeFromWinners(view.winners, view.you, view.players.length)
        });
    }

    showResult() {
        const view = this.view;
        if (!view || view.phase !== 'end' || $('#result').open || this.resultClosed) return;
        this.recordLocalResult(view);
        const youWon = view.winners.includes(view.you);
        const last = view.lastMove ? view.players[view.lastMove.seat].name : '';
        $('#result-title').textContent = youWon ? 'あなたの勝ち' : `${view.winners.map(id => view.players[id].name).join('と')}の勝ち`;
        const records = this.lastRecord?.records;
        const mode = `${RULE_SHORT[view.config.rule]}・${layoutText(view.config)}${view.kayles ? '' : `・${limitLabel(view.limit)}`}`;
        $('#result-record').innerHTML = !records ? `${mode}・${view.round}巡で決着`
            : this.lastRecord.bestStreak ? `<b class="new-best">${records.streak}連勝（最高記録）</b>` : `${mode}・通算 ${records.plays}回${records.wins}勝`;
        $('#result-list').innerHTML = `<li class="note-row">${view.timedOut != null ? `${escapeHtml(view.players[view.timedOut].name)}の時間切れ` : view.odd ? '取った数の合計が奇数の人の勝ち' : `${escapeHtml(last)}が最後の${view.kayles ? 'ピンを倒した' : '石を取った'}${view.misere ? '（ミゼアなので負け）' : ''}`}</li>${view.results.map(r => `<li class="${view.winners.includes(r.seat) ? 'winner' : ''} ${r.seat === view.you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(view.players[r.seat].name)}</span>
            <span class="r-label">${view.kayles ? '倒したピン' : '取った石'}</span><b class="r-score">${r.total}</b></li>`).join('')}`;
        $('#result').showModal();
    }

    showRecords() {
        const records = loadRecords();
        $('#records-summary').textContent = records.plays === 0
            ? 'まだ記録はありません'
            : `${records.plays}回遊んで${records.wins}勝。連勝 ${records.streak}（最高 ${records.bestStreak}）`;
        $('#records-list').innerHTML = records.recent.map((r, i) => {
            const shape = r.rule === 'kayles' ? `1列${r.layout === 'random' ? '（ランダム）' : ''}` : `${r.rule === 'wythoff' ? 2 : r.piles}山${r.layout === 'random' ? '（ランダム）' : ''}・${limitLabel(r.limit)}`;
            const mode = `${RULE_SHORT[r.rule]}・${shape}・${LEVELS[normalizeLevel(r.level)]}`;
            return `<li><span class="rank">${i + 1}</span><b class="${r.won ? 'won' : 'lost'}">${r.won ? '勝ち' : '負け'}</b><span class="muted">${escapeHtml(r.date ?? '')}</span><span class="muted mode">${escapeHtml(mode)}</span></li>`;
        }).join('');
        $('#records').showModal();
    }

    banner(text, kind = '') {
        const el = $('#banner');
        el.textContent = text;
        el.classList.remove('show');
        el.classList.toggle('bad', kind === 'bad');
        el.classList.toggle('gold', kind === 'gold');
        void el.offsetWidth; // 続けて出すときも、動きを始めからにする
        el.classList.add('show');
        clearTimeout(this.bannerTimer);
        this.bannerTimer = setTimeout(() => el.classList.remove('show'), 1600);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
    }
}

// 持ち時間の選択・対局の時計・時間切れの表示・遊び方は clock-ui.js
export default withClockUI(UI, { game: 'nim', seats: '#board .prow[data-seat]', notify: () => music.play('notify') });
