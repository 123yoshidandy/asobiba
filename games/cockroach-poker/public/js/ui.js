/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import { KINDS, KIND_ORDER } from './kinds.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import { MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml, kindTag, critter, icon } from './art.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const GAME = 'cockroach-poker';
const SETTINGS_KEY = 'cockroach-poker.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4', 'CPU5'];
const RESULT_DELAY_MS = 1400;
const FLY_MS = 520;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 速さが「なし」（動きを減らす設定を含む）
const countOf = (list, item) => list.filter(x => x === item).length;

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return {
            count: [2, 3, 4, 5, 6].includes(saved.count) ? saved.count : 4,
            level: normalizeLevel(saved.level)
        };
    } catch {
        return { count: 4, level: 'normal' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// 操作の欄の中身が入れ替わった直後の二度押し（「見て回す」のあとに、そのまま宣言が決まる）を受けない時間
const ACTION_GUARD_MS = 450;

// 終わった回を1行で。name は席の呼び方
function lastRoundText(h, name) {
    const last = h.chain.at(-1);
    return `${name(last.from)}「${KINDS[last.claim].name}」→${name(h.answerer)}は「${h.said ? '本当' : 'うそ'}」→${h.correct ? '当たり' : '外れ'}、${name(h.taker)}が引き取り（実物は${KINDS[h.card].name}）`;
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.lastSeq = 0;
        this.pick = { card: null, target: null }; // 渡す・回すときに選んでいるもの
        this.pickKey = null;                      // 選んでいる場面（変わったら選び直す）
        this.resultTimer = null;
        $('#symbols').innerHTML = symbolsSvg();
        this.bindStatic();
        // 動きの速さ：CSS の動きの長さに倍率を掛け、「なし」なら動かさない
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'おばけポーカー',
            game: 'cockroach-poker',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1100,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [cpuLevelSetting()],
            onStart: (controller) => this.begin(controller),
            onUpdate: () => this.render(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => this.showTitle()
        });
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
                onUpdate: () => this.render(),
                onError: (message) => {
                    music.play('error');
                    this.toast(message);
                }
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

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    begin(controller) {
        if (this.controller !== controller) this.stopGame();
        // オンラインの再戦は同じコントローラーで始まるので、前の結果の窓をここで閉じる
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.hint = null; // 前の対局のヒントの印を残さない
        this.view = null;
        this.pickKey = null;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は動かさない
        this.render();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false },
            ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true, cpuLevel: level }))];
        this.startGame({ players, options: {} });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        $('#fx').innerHTML = '';
    }

    bindStatic() {
        $('#player-count').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-count]');
            if (!button) return;
            this.settings.count = Number(button.dataset.count);
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('#cpu-level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (!button) return;
            this.settings.level = button.dataset.level;
            saveSettings(this.settings);
            this.renderSetup();
        });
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
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            document.querySelectorAll('dialog[open]').forEach(d => d.close());
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        // 結果の窓は、閉じても（盤を見る・Esc・戻る）、操作の欄から開き直せる
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result').addEventListener('close', () => {
            const view = this.view;
            if ($('#result').open || !view || view.loser === null) return;
            this.lookedAt = this.controller;
            this.renderEndActions();
        });
        $('#actions').addEventListener('click', (event) => {
            const act = event.target.closest('[data-end]')?.dataset.end;
            if (act === 'result') $('#result').showModal();
            if (act === 'again') $('#again').click();
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle())); // オンラインは確かめてから部屋を出る
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => {
            this.controller?.pause?.();
            $('#help').showModal();
        });
        $('#open-log').addEventListener('click', () => this.showLog());
        ['#help', '#log'].forEach(id => $(id).addEventListener('close', () => {
            if (!$('#help').open && !$('#log').open) this.controller?.resume?.();
        }));
        $('#hint').addEventListener('click', () => this.showHint());

        // ダイアログは外側のタップと「閉じる」で閉じる（終わりは、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#opponents').addEventListener('click', (event) => {
            const tile = event.target.closest('[data-player]');
            if (!tile || !tile.classList.contains('targetable')) return;
            const target = Number(tile.dataset.player);
            this.pick.target = this.pick.target === target ? null : target;
            music.play(this.pick.target === null ? 'cancel' : 'select');
            this.render();
        });
        $('#my-hand').addEventListener('click', (event) => {
            const slot = event.target.closest('[data-kind]');
            if (!slot || !this.myPrompt('give') || slot.classList.contains('empty')) return;
            const kind = slot.dataset.kind;
            this.pick.card = this.pick.card === kind ? null : kind;
            music.play(this.pick.card === null ? 'cancel' : 'select');
            this.render();
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button');
            if (!button || button.disabled) return;
            const { claim, answer } = button.dataset;
            // キーボードからの操作（detail が 0）は、二度押しにならないので待たせない
            if ((claim || answer) && event.detail > 0 && performance.now() < this.actionGuardUntil) return;
            if (claim) return this.declare(claim);
            if (answer === 'peek') return this.send({ type: 'peek' });
            if (answer) this.send({ type: 'answer', truth: answer === 'true' });
        });
    }

    send(command) {
        this.controller?.send(command);
    }

    // ヒント：CPU（ふつう）が選ぶ操作。渡すカードと相手を選んだ状態にし、押すボタンに印を付ける
    showHint() {
        const v = this.view;
        const c = v && suggest(v);
        if (!c) return this.toast('自分の番になったら、おすすめを出せます');
        const name = (seat) => (seat === v.you ? (currentUser() || 'あなた') : v.players[seat].name);
        let text;
        if (c.type === 'give' || c.type === 'pass') {
            this.pick = { card: c.type === 'give' ? c.card : this.pick.card, target: c.target };
            text = `${name(c.target)}に「${KINDS[c.claim].name}」と言って${c.type === 'give' ? '渡す' : '回す'}`;
        } else if (c.type === 'peek') {
            text = '見て回す';
        } else {
            text = `「${c.truth ? '本当' : 'うそ'}」と答える`;
        }
        const mark = c.type === 'give' || c.type === 'pass' ? `[data-claim="${c.claim}"]` : `[data-answer="${c.type === 'peek' ? 'peek' : String(c.truth)}"]`;
        this.hint = { key: this.pickKey, mark };
        this.render();
        this.toast(`おすすめ：${text}`);
    }

    // 自分が操作する番か
    myPrompt(phase) {
        const v = this.view;
        return !!v && v.phase === phase && v.answering.includes(v.you);
    }

    // 言う種類を決めて、渡すか回す
    declare(claim) {
        const { card, target } = this.pick;
        if (this.myPrompt('give') && card && target !== null) this.send({ type: 'give', card, target, claim });
        else if (this.myPrompt('pass') && target !== null) this.send({ type: 'pass', target, claim });
    }

    // 渡せる相手（親は自分以外の全員、回すときは見ていない人）
    targetSeats(view) {
        if (this.myPrompt('give')) return view.players.filter(p => p.id !== view.you).map(p => p.id);
        if (this.myPrompt('pass')) return view.passTargets;
        return [];
    }

    // ---- タイトル ----

    renderSetup() {
        document.querySelectorAll('#player-count button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === this.settings.count)));
        document.querySelectorAll('#cpu-level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
    }

    renderTitleArt() {
        const fan = ['frog', 'rat', 'cockroach', 'spider', 'bat'];
        $('#title-art').innerHTML = fan.map((kind, i) => `<div class="fan" style="--i:${i - 2}">${cardHtml(kind)}</div>`).join('');
    }

    renderHelp() {
        $('#help-kinds').innerHTML = KIND_ORDER.map(kind => `<li>${kindTag(kind)}</li>`).join('');
        renderHelpPictures($('#help'));
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const prev = this.view;
        const view = this.controller.getView();
        this.view = view;
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        $('#hint').hidden = Boolean(this.controller.isOnline); // ヒントはローカル対戦だけ
        this.syncPick(view);
        $('#rule').textContent = view.removedCount
            ? `同じ種類${view.limit}枚で負け・除いた${view.removedCount}枚`
            : `同じ種類${view.limit}枚で負け`;
        this.renderOpponents(view);
        this.renderStage(view);
        this.renderMe(view);
        this.renderActions(view);
        this.playEvents(view, prev);
        if ($('#log').open) this.renderLog();
        if (view.loser !== null && !$('#result').open && !this.resultTimer) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // 場面が変わったら選び直す。相手が1人しかいなければ、その人を選んでおく
    syncPick(view) {
        const key = `${view.roundNumber}:${view.phase}:${view.round?.chain.length ?? 0}`;
        if (key !== this.pickKey) {
            this.pickKey = key;
            this.pick = { card: null, target: null };
        }
        const targets = this.targetSeats(view);
        if (!targets.includes(this.pick.target)) this.pick.target = null;
        if (targets.length === 1) this.pick.target = targets[0];
        if (this.pick.card && !view.players[view.you].hand.includes(this.pick.card)) this.pick.card = null;
    }

    // 前に置いたカードの一覧（種類ごとの枚数。負けに近いものは色を変える）
    tableHtml(view, p, { all = false } = {}) {
        return KIND_ORDER.map(kind => {
            const n = countOf(p.table, kind);
            if (!n && !all) return '';
            const level = n >= view.limit - 1 ? 'danger' : n === view.limit - 2 ? 'warn' : '';
            return `<span class="chip ${n ? level : 'zero'}" style="--kc:${KINDS[kind].color}" title="${KINDS[kind].name}">${critter(kind)}<b>${n}</b></span>`;
        }).join('');
    }

    renderOpponents(view) {
        const others = view.players.filter(p => p.id !== view.you);
        const r = view.round;
        const targets = new Set(this.targetSeats(view));
        const acting = new Set(view.answering);
        $('#opponents').dataset.count = String(others.length);
        $('#opponents').innerHTML = others.map(p => {
            const cls = [
                p.id === view.current && view.loser === null ? 'current' : '',
                acting.has(p.id) ? 'thinking' : '',
                targets.has(p.id) ? 'targetable' : '',
                this.pick.target === p.id ? 'chosen' : '',
                r && r.to === p.id ? 'holding' : '',
                r && r.seen.includes(p.id) ? 'seen' : '',
                view.loser === p.id ? 'lost' : ''
            ].join(' ');
            return `<button class="opponent ${cls}" data-player="${p.id}">
                <span class="op-head"><span class="op-name">${escapeHtml(p.name)}</span><span class="op-hand">${backHtml('tiny')}${p.handCount}</span></span>
                <span class="op-table">${this.tableHtml(view, p)}</span>
                ${r && r.seen.includes(p.id) ? `<span class="seen-mark" title="見た">${icon('eye')}</span>` : ''}
            </button>`;
        }).join('');
    }

    renderStage(view) {
        const r = view.round;
        const name = (seat) => (seat === view.you ? escapeHtml(currentUser() || 'あなた') : escapeHtml(view.players[seat].name));
        let main = '';
        if (r) {
            const flow = `${name(r.from)}<span class="arrow">→</span>${name(r.to)}`;
            const card = r.card ? cardHtml(r.card, { cls: 'stage-card' }) : backHtml('stage-card');
            // 回している途中は、それまでの宣言も出す（人と宣言だけ。札の中身は出さない）
            const shown = r.chain.slice(-3);
            const chain = r.chain.length > 1
                ? `<div class="st-line">${r.chain.length > shown.length ? '…' : ''}${shown.map(c => `${name(c.from)}「${KINDS[c.claim].name}」→`).join('')}${name(r.to)}</div>`
                : '';
            main = `${chain || `<div class="st-flow">${flow}</div>`}
                <div class="st-play">${card}<div class="st-claim"><span>これは</span>${kindTag(r.claim)}</div></div>`;
        } else if (this.myPrompt('give') && this.pick.card) {
            // 渡そうとしているカードと相手
            const to = this.pick.target === null ? '？' : name(this.pick.target);
            main = `<div class="st-flow">あなた<span class="arrow">→</span>${to}</div>
                <div class="st-play">${cardHtml(this.pick.card, { cls: 'stage-card' })}</div>`;
        } else if (view.history.length) {
            // 前の回の結果
            const h = view.history.at(-1);
            const last = h.chain.at(-1);
            main = `<div class="st-flow">${name(last.from)}「${KINDS[last.claim].name}」<span class="arrow">→</span>${name(h.answerer)}「${h.said ? '本当' : 'うそ'}」</div>
                <div class="st-play">${cardHtml(h.card, { cls: 'stage-card' })}
                <div class="st-result ${h.correct ? 'hit' : 'miss'}">${h.correct ? '当たり' : '外れ'}<small>${name(h.taker)}が引き取り</small></div></div>`;
        }
        // 次の札が出たり、渡す札を選んだりしても、前の回の結果は残す
        const before = view.history.at(-1);
        const prevLine = before && (r || (this.myPrompt('give') && this.pick.card))
            ? `<div class="st-line st-prev">前の回：${lastRoundText(before, name)}</div>`
            : '';
        let note = '';
        const me = view.you;
        const actor = view.answering[0];
        if (view.loser !== null) note = '';
        else if (view.phase === 'give') {
            if (actor !== me) note = `${name(actor)}が親`;
            else if (!this.pick.card) note = '渡すカードを選ぶ';
            else if (this.pick.target === null) note = '渡す相手を選ぶ';
            else note = '何と言って渡す？';
        } else if (view.phase === 'respond') {
            if (actor !== me) note = `${name(actor)}が考えています`;
            else if (view.passTargets.length) note = '本当？ うそ？';
            else note = view.players.length === 2 ? '2人では回せません。本当？ うそ？' : '全員が見た札です。答えてください';
        }
        else if (view.phase === 'pass') {
            if (actor !== me) note = `${name(actor)}がカードを見ました`;
            else note = this.pick.target === null ? '回す相手を選ぶ' : '何と言って回す？';
        }
        $('#stage').innerHTML = `<div class="st-main">${main}</div>${prevLine}<div class="st-note">${note}</div>`;
    }

    renderMe(view) {
        const me = view.players[view.you];
        const giving = this.myPrompt('give');
        $('#my-table').innerHTML = `<span class="label">あなた</span>${this.tableHtml(view, me, { all: true })}`;
        $('#my-hand').innerHTML = KIND_ORDER.map(kind => {
            const n = countOf(me.hand, kind);
            const cls = [!n ? 'empty' : '', giving && n ? 'pickable' : '', this.pick.card === kind ? 'picked' : ''].join(' ');
            return `<button class="slot ${cls}" data-kind="${kind}" style="--kc:${KINDS[kind].color}" aria-label="${KINDS[kind].name} ${n}枚" ${n ? '' : 'tabindex="-1"'}>
                ${critter(kind)}<b>${n}</b></button>`;
        }).join('');
        $('#me').classList.toggle('current', view.current === me.id && view.loser === null);
    }

    // 終局して結果の窓を閉じたあと（盤を見る）は、操作の欄に「結果」と「もう一度」を出す。出したら true
    renderEndActions() {
        const view = this.view;
        if (!view || view.loser === null) {
            this.lookedAt = null;
            return false;
        }
        if (!this.lookedAt || this.lookedAt !== this.controller) return false;
        const again = view.you === null ? '' : '<button type="button" class="btn primary small" data-end="again">もう一度</button>';
        $('#actions').innerHTML = `<span class="end-actions"><button type="button" class="btn secondary small" data-end="result">結果</button>${again}</span>`;
        return true;
    }

    renderActions(view) {
        if (this.renderEndActions()) return;
        let html = '';
        if (view.loser !== null) {
            html = '';
        } else if (this.myPrompt('give') || this.myPrompt('pass')) {
            const ready = this.myPrompt('give') ? !!this.pick.card && this.pick.target !== null : this.pick.target !== null;
            html = `<div class="claim-grid">${KIND_ORDER.map(kind => `<button class="claim" data-claim="${kind}" style="--kc:${KINDS[kind].color}" ${ready ? '' : 'disabled'}>
                ${critter(kind)}<span>${KINDS[kind].name}</span></button>`).join('')}</div>`;
        } else if (this.myPrompt('respond')) {
            const canPeek = view.passTargets.length > 0;
            html = `<div class="answer">
                <button class="btn truth" data-answer="true">本当</button>
                <button class="btn danger" data-answer="false">うそ</button>
                ${canPeek ? `<button class="btn secondary" data-answer="peek">${icon('eye')}見て回す</button>` : ''}
            </div>`;
        }
        const mode = `${this.pickKey}:${html.includes('claim-grid') ? 'claim' : html ? 'answer' : ''}`;
        if (mode !== this.actionMode) {
            this.actionMode = mode;
            this.actionGuardUntil = performance.now() + ACTION_GUARD_MS;
        }
        $('#actions').innerHTML = html;
        if (this.hint && this.hint.key === this.pickKey) $(`#actions ${this.hint.mark}`)?.classList.add('recommended');
    }

    // ---- 記録・終わり ----

    showLog() {
        if (!this.view) return;
        this.renderLog();
        this.controller?.pause?.();
        $('#log').showModal();
        const list = $('#log-list');
        list.scrollTop = list.scrollHeight;
    }

    renderLog() {
        $('#log-list').innerHTML = this.view.logs.slice(-200).map(text => `<li>${escapeHtml(text)}</li>`).join('');
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.loser === null) return;
        if (view.players.filter(player => !player.isCPU).length !== 1) return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: view.loser === view.you ? 'loss' : 'win' });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        this.recordLocalResult(this.view);
        const v = this.view;
        if (!v || v.loser === null) return;
        const loser = v.players[v.loser];
        $('#result-title').textContent = v.loser === v.you ? 'あなたの負け' : v.you === null ? `${loser.name}の負け` : `${loser.name}の負け　あなたの勝ち`;
        const set = KIND_ORDER.find(k => countOf(loser.table, k) >= v.limit);
        $('#result-reason').textContent = v.reason === 'set' && set
            ? `${v.loser === v.you ? (currentUser() || 'あなた') : loser.name}の前に${KINDS[set].name}が${v.limit}枚`
            : `${v.loser === v.you ? (currentUser() || 'あなた') : loser.name}は手札がなく、渡せません`;
        const final = v.history.at(-1);
        if (final) {
            const plain = (seat) => (seat === v.you ? (currentUser() || 'あなた') : v.players[seat].name);
            $('#result-reason').textContent += `\n最後の回：${lastRoundText(final, plain)}`;
        }
        const ranked = [...v.players].sort((a, b) => (a.id === v.loser) - (b.id === v.loser) || a.table.length - b.table.length);
        $('#result-list').innerHTML = ranked.map(p => `
            <li class="${p.id === v.loser ? 'loser' : ''}"><span class="name">${escapeHtml(p.name)}</span><span class="op-table">${this.tableHtml(v, p)}</span></li>`).join('');
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        $('#result').showModal();
    }

    // ---- 出来事の演出 ----

    // 効果音：新しいできごとを見て、1回の更新に1つだけ鳴らす
    // 負けた1人が決まったら、自分なら負け。ほかの人なら、2人では勝ち、3人以上は負けなかった人どうしの同点なので知らせ
    // 札を引き取ったら払う音、自分の指摘が当たったら取る音、自分が渡す・回すのは置く音、のぞくのは引く音。
    // 自分に回ってきたら自分の番の音、ほかは知らせ
    playSounds(view, fresh) {
        const me = view.you;
        const end = fresh.find(e => e.type === 'end');
        if (end) {
            if (end.seat === me) return music.play('lose');
            return music.play(view.players.length > 2 ? 'notify' : 'win');
        }
        const reveal = fresh.find(e => e.type === 'reveal');
        if (reveal) {
            if (reveal.taker === me) return music.play('pay');
            return music.play(reveal.seat === me ? 'capture' : 'notify');
        }
        const last = fresh.at(-1);
        if (last.seat === me && last.type !== 'turn') return music.play(last.type === 'peek' ? 'draw' : 'place');
        if ((last.type === 'turn' && last.seat === me) || ((last.type === 'give' || last.type === 'pass') && last.target === me)) return music.play('turn');
        music.play('notify');
    }

    playEvents(view, prev) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = view.events.at(-1)?.seq ?? this.lastSeq;
        if (!prev || !fresh.length) return;
        this.playSounds(view, fresh);
        fresh.forEach(e => {
            if (e.type === 'give' || e.type === 'pass') this.fly(e.seat, e.target);
            if (e.type === 'reveal') {
                this.fly(null, e.taker, e.card);
                const who = e.seat === view.you ? (currentUser() || 'あなた') : view.players[e.seat].name;
                this.toast(`${KINDS[e.card].name}でした。${who}の${e.correct ? '当たり' : '外れ'}`);
            }
        });
    }

    // 席の場所（自分は手札のあたり、null は真ん中の場）
    seatRect(seat) {
        if (seat === null) return $('#stage .stage-card')?.getBoundingClientRect() ?? $('#stage').getBoundingClientRect();
        if (seat === this.view.you) return $('#my-table').getBoundingClientRect();
        return $(`[data-player="${seat}"]`)?.getBoundingClientRect() ?? null;
    }

    // カードを from の席から to の席へ飛ばす（kind があれば表）
    fly(from, to, kind = null) {
        if (reduceMotion()) return;
        const a = this.seatRect(from);
        const b = this.seatRect(to);
        if (!a || !b) return;
        const holder = document.createElement('div');
        holder.className = 'flying';
        holder.innerHTML = kind ? cardHtml(kind, { cls: 'fly-card' }) : backHtml('fly-card');
        const x0 = a.left + a.width / 2;
        const y0 = a.top + a.height / 2;
        const x1 = b.left + b.width / 2;
        const y1 = b.top + b.height / 2;
        holder.style.left = `${x0}px`;
        holder.style.top = `${y0}px`;
        $('#fx').appendChild(holder);
        const lift = Math.min(60, Math.hypot(x1 - x0, y1 - y0) * 0.25);
        const flight = holder.animate([
            { transform: 'translate(-50%, -50%) scale(1)' },
            { transform: `translate(calc(-50% + ${(x1 - x0) / 2}px), calc(-50% + ${(y1 - y0) / 2 - lift}px)) scale(1.08)`, offset: 0.5 },
            { transform: `translate(calc(-50% + ${x1 - x0}px), calc(-50% + ${y1 - y0}px)) scale(.8)` }
        ], { duration: Motion.ms(FLY_MS), easing: 'ease-in-out' });
        Motion.track(flight, Motion.ms(FLY_MS)); // CPU は飛び終わってから動く
        flight.finished.catch(() => {}).finally(() => holder.remove());
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
    }
}
