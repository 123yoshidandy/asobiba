/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import { ROLES, ROLE_ORDER, ACTIONS, ACTION_ORDER, REFORM_ACTION_ORDER, FACTIONS } from './roles.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import { MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import * as Motion from './motion/motion.js';
import { measure, animate, dealExchange } from './animator.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml, roleTag, coinHtml } from './art.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const GAME = 'coup';
const SETTINGS_KEY = 'coup.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4', 'CPU5'];
const RESULT_DELAY_MS = 900;
const FLOAT_MS = 1100;
const CONFIRM_GUARD_MS = 450; // 確かめに替わった直後の、指やマウスの押し直しは受け付けない（キーボードと読み上げは通す）
const ANSWER_GUARD_MS = 600; // 答えの欄が変わった直後は、二度押しで次の窓まで答えないように受け付けない

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return {
            count: [2, 3, 4, 5, 6].includes(saved.count) ? saved.count : 4,
            level: normalizeLevel(saved.level),
            reform: saved.reform === 'on' ? 'on' : 'off'
        };
    } catch {
        return { count: 4, level: 'normal', reform: 'off' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.lastSeq = 0;
        this.selecting = null;      // 相手を選んでいる行動
        this.armed = null;          // 1回押して、まだ決めていない操作 { key, value }（相手のない行動か、失う札）
        this.exchangePick = [];     // 交換で残す札（pool の位置）
        this.exchangeKey = null;    // 交換の画面を開いた番
        this.resultTimer = null;
        this.answerKey = null;      // いま出している答えの欄の局面
        this.answerGuardUntil = 0;  // これより前の click では答えない
        $('#symbols').innerHTML = symbolsSvg();
        this.bindStatic();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'クー',
            game: 'coup',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 650,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'reform', label: '改革派の拡張', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり' }] },
                cpuLevelSetting()
            ],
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
        this.logHistory = [];
        this.selecting = null;
        this.armed = null;
        this.exchangeKey = null;
        this.answerKey = null;
        this.answerGuardUntil = 0;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は動かさない
        this.render();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level, reform } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false },
            ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true, cpuLevel: level }))];
        this.startGame({ players, options: reform === 'on' ? { reformation: true } : {} });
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
        $('#reform').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-reform]');
            if (!button) return;
            this.settings.reform = button.dataset.reform;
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
            if ($('#result').open || !view || view.winner === null) return;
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
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => this.showLog());
        $('#hint').addEventListener('click', () => this.showHint());

        // ダイアログは外側のタップと「閉じる」で閉じる（終わりと交換は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            if (dialog.id === 'result' || dialog.id === 'exchange') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#opponents').addEventListener('click', (event) => {
            const tile = event.target.closest('[data-player]');
            if (!tile || !this.selecting) return;
            const target = Number(tile.dataset.player);
            if (!this.view.players[target].alive || !this.canPick(this.selecting, target)) return;
            const action = this.selecting;
            this.selecting = null;
            this.send({ type: 'action', action, target });
        });
        $('#me').addEventListener('click', (event) => {
            const card = event.target.closest('.card.pick');
            if (card && this.myPrompt('lose')) this.chooseLose(card.dataset.role, event.detail);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button');
            if (!button || button.disabled) return;
            const { action, answer, role } = button.dataset;
            if ('fast' in button.dataset) {
                this.controller?.fastForward?.();
                return this.render();
            }
            // キーボード（detail が 0）は、二度押しにならないので待たせない
            if (answer && event.detail > 0 && performance.now() < this.answerGuardUntil) return;
            if (action) return this.chooseAction(action, event.detail);
            // seen は、どの場面への返事か（オンラインで、遅れて届いた返事が次の宣言に当たらないように）
            const seen = answer && `${this.view.turnNumber}:${this.view.phase}`;
            if (answer === 'block') return this.send({ type: 'block', role, seen });
            if (answer) this.send({ type: answer, seen });
        });
        // Esc や「戻る」で閉じたら、まだ答える番なら開き直す（答えを送って閉じたときは除く）
        $('#exchange').addEventListener('close', () => {
            const dialog = $('#exchange');
            if (dialog.returnValue === 'sent') {
                dialog.returnValue = '';
                return;
            }
            if (!dialog.open && this.controller && this.myPrompt('exchange')) dialog.showModal();
        });
        $('#exchange-cards').addEventListener('click', (event) => {
            const card = event.target.closest('[data-index]');
            if (!card) return;
            const i = Number(card.dataset.index);
            const need = this.view.players[this.view.you].cardCount;
            if (this.exchangePick.includes(i)) this.exchangePick = this.exchangePick.filter(x => x !== i);
            else if (this.exchangePick.length < need) this.exchangePick.push(i);
            this.renderExchange();
        });
        $('#exchange-ok').addEventListener('click', () => {
            if (!this.myPrompt('exchange')) return;
            const pool = this.exchangePool();
            $('#exchange').close('sent');
            this.send({ type: 'exchange', keep: this.exchangePick.map(i => pool[i]) });
        });
    }

    send(command) {
        this.controller?.send(command);
    }

    // ヒント：CPU（ふつう）が選ぶ操作に印を付ける（相手を選ぶ行動は、行動を選んだ状態にして相手に印）
    showHint() {
        const c = this.controller?.hint();
        if (!c) return this.toast('自分の番になったら、おすすめを出せます');
        const v = this.view;
        const name = (seat) => v.players[seat].name;
        const self = c.type === 'action' && c.action === 'convert' && c.target === v.you;
        if (c.type === 'action' && ACTIONS[c.action].target) this.selecting = c.action;
        this.hint = { key: v.events.at(-1)?.seq ?? 0, command: c };
        this.render();
        const text = {
            action: () => (self ? '自分を改宗' : ACTIONS[c.action].target ? `${ACTIONS[c.action].name}（${name(c.target)}に）` : ACTIONS[c.action].name),
            allow: () => '通す',
            challenge: () => 'チャレンジする',
            block: () => `${ROLES[c.role].name}でブロックする`,
            lose: () => `${ROLES[c.role].name}を失う`,
            exchange: () => '残すカードを選ぶ'
        }[c.type]?.() ?? '光るところを押す';
        this.toast(`おすすめ：${text}`);
    }

    markHint(view) {
        const h = this.hint;
        if (!h || h.key !== (view.events.at(-1)?.seq ?? 0)) return;
        const c = h.command;
        const mark = (selector) => document.querySelector(selector)?.classList.add('recommended');
        if (c.type === 'action') mark(ACTIONS[c.action].target && !(c.action === 'convert' && c.target === view.you) ? `#opponents [data-player="${c.target}"]` : `#actions [data-action="${c.action}"]`);
        if (c.type === 'allow' || c.type === 'challenge') mark(`#actions [data-answer="${c.type}"]`);
        if (c.type === 'block') mark(`#actions [data-answer="block"][data-role="${c.role}"]`);
        if (c.type === 'lose') mark(`#me .card.pick[data-role="${c.role}"]`);
    }

    // 自分が答える番か
    myPrompt(phase) {
        const v = this.view;
        return !!v && v.phase === phase && v.winner === null && v.answering.includes(v.you);
    }

    chooseAction(action, detail = 0) {
        if (!this.myPrompt('action')) return;
        if (ACTIONS[action].target) {
            this.armed = null;
            // 改宗は、ボタンをもう一度押すと自分
            if (action === 'convert' && this.selecting === action) {
                if (detail > 0 && performance.now() < this.confirmGuardUntil) return;
                this.selecting = null;
                return this.send({ type: 'action', action, target: this.view.you });
            }
            this.selecting = this.selecting === action ? null : action;
            this.confirmGuardUntil = performance.now() + CONFIRM_GUARD_MS;
            music.play(this.selecting ? 'select' : 'cancel');
            this.render();
            return;
        }
        this.selecting = null;
        if (this.tapArm(action, detail)) this.send({ type: 'action', action });
    }

    // action の相手に seat を選べるか（改革派の拡張では派閥で絞る）
    canPick(action, seat) {
        const list = this.view.targets?.[action];
        return !list || list.includes(seat);
    }

    // 派閥の印（拡張を使わない対局では出さない）
    factionTag(p) {
        const f = FACTIONS[p.faction];
        return f ? `<span class="faction f${p.faction}" title="${f.name}">${f.short}</span>` : '';
    }

    // 失う札が2種類あるときは2回押し。1枚だけ・同じ役割どうしなら、どれを押しても同じなので1回で決まる
    chooseLose(role, detail = 0) {
        const hand = this.view.players[this.view.you].hand;
        if (new Set(hand).size < 2 || this.tapArm(role, detail)) this.send({ type: 'lose', role });
    }

    // 1回目は選ぶだけ（false）。同じものをもう一度押したら true
    tapArm(value, detail = 0) {
        if (this.armed?.value === value) {
            if (detail > 0 && performance.now() < this.confirmGuardUntil) return false;
            this.armed = null;
            return true;
        }
        music.play('select');
        this.armed = { key: this.armKey(this.view), value };
        this.confirmGuardUntil = performance.now() + CONFIRM_GUARD_MS;
        this.render();
        return false;
    }

    // 選んだままにしておける局面。出来事が進んだら選び直し
    armKey(view) {
        return `${view.phase}:${view.events.at(-1)?.seq ?? 0}`;
    }

    // ---- タイトル ----

    renderSetup() {
        document.querySelectorAll('#player-count button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === this.settings.count)));
        document.querySelectorAll('#cpu-level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
        document.querySelectorAll('#reform button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.reform === this.settings.reform)));
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ROLE_ORDER.map((role, i) => `<div class="fan" style="--i:${i - 2}">${cardHtml(role)}</div>`).join('');
    }

    renderHelp() {
        $('#help-actions').innerHTML = REFORM_ACTION_ORDER.map(key => {
            const a = ACTIONS[key];
            const block = a.blockers.length ? `。${a.blockers.map(r => ROLES[r].name).join('か')}でブロックされる` : '';
            return `<li><span class="ha-name"><strong>${a.name}</strong>${a.claim ? roleTag(a.claim) : ''}</span><span>${a.reform ? '（拡張）' : ''}${a.text}${block}</span></li>`;
        }).join('');
        $('#help-roles').innerHTML = ROLE_ORDER.map(role => `<li>${cardHtml(role, { cls: 'small' })}<div><strong>${ROLES[role].name}</strong><br>${ROLES[role].text}</div></li>`).join('');
        renderHelpPictures($('#help'));
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const prev = this.view;
        const before = measure(prev);
        const view = this.controller.getView();
        this.view = view;
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        // オンライン対戦のビューは新しい記録だけを運ぶので、記録の一覧のためにためておく（logCount は全体の数）
        this.logHistory = this.logHistory.slice(0, view.logCount - view.logs.length).concat(view.logs);
        $('#hint').hidden = Boolean(this.controller.isOnline); // ヒントはローカル対戦だけ
        if (view.phase !== 'action' || view.current !== view.you) this.selecting = null;
        if (this.armed && this.armed.key !== this.armKey(view)) this.armed = null;
        $('#deck').innerHTML = `${backHtml('tiny')}<span>${view.deckCount}</span>${view.reformation ? `<span class="reserve">国庫 ${view.reserve}</span>` : ''}`;
        this.renderOpponents(view);
        this.renderStage(view);
        this.renderMe(view);
        this.renderActions(view);
        this.markHint(view);
        this.updateExchange(view);
        const fresh = this.playEvents(view, prev);
        animate(before, view, fresh ?? []);
        if ($('#log').open) this.renderLog();
        if (view.winner !== null && !$('#result').open && !this.resultTimer) {
            // 動きが終わってから結果を出す
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // 札の並び：伏せた札（終局したら表）のあとに、失った札
    cardsHtml(p, size) {
        const open = this.view.winner !== null && p.hand;
        return [...(open ? p.hand.map(r => cardHtml(r, { cls: size })) : Array.from({ length: p.cardCount }, () => backHtml(size))), ...p.lost.map(r => cardHtml(r, { cls: `${size} lost` }))].join('');
    }

    renderOpponents(view) {
        const others = view.players.filter(p => p.id !== view.you);
        const t = view.turn;
        const answering = new Set(view.answering);
        $('#opponents').dataset.count = String(others.length);
        $('#opponents').innerHTML = others.map(p => {
            const cls = [
                p.alive ? '' : 'out',
                p.id === view.current && view.winner === null ? 'current' : '',
                answering.has(p.id) && view.phase !== 'action' ? 'thinking' : '',
                this.selecting && p.alive && this.canPick(this.selecting, p.id) ? 'targetable' : '',
                t && t.target === p.id ? 'targeted' : ''
            ].join(' ');
            let say = '';
            if (t && t.blocker === p.id) say = `<span class="say">${roleTag(t.blockRole)}</span>`;
            else if (t && t.actor === p.id) say = t.claim ? `<span class="say">${roleTag(t.claim)}</span>` : `<span class="say plain">${ACTIONS[t.action].name}</span>`;
            return `<button class="opponent ${cls}" data-player="${p.id}">
                <span class="op-head">${this.factionTag(p)}<span class="op-name">${escapeHtml(p.name)}</span><span data-coins="${p.id}">${coinHtml(p.coins)}</span></span>
                <span class="op-cards">${this.cardsHtml(p, 'mini')}</span>
                ${say}
            </button>`;
        }).join('');
    }

    renderStage(view) {
        const t = view.turn;
        const name = (seat) => escapeHtml(view.players[seat].name);
        let main = '';
        if (t) {
            const head = `${name(t.actor)}${t.target !== null ? `<span class="arrow">→</span>${name(t.target)}` : ''}`;
            main = `<div class="st-head">${head}</div><div class="st-action">${ACTIONS[t.action].name}${t.claim ? roleTag(t.claim) : ''}</div>`;
            if (t.blocker !== null) main += `<div class="st-block">${name(t.blocker)}がブロック${roleTag(t.blockRole)}</div>`;
        }
        let note = '';
        const me = view.you;
        if (view.winner !== null) note = '';
        else if (view.phase === 'action') note = view.current === me ? (this.selecting === 'convert' ? (view.targets.convert.length > 1 ? '相手（2コイン）か、もう一度で自分' : 'もう一度押すと自分を改宗') : this.selecting ? '相手を選ぶ' : this.armed ? 'もう一度押すと決まります' : view.players[me].coins >= 10 ? '10コイン以上：クーのみ' : 'あなたの番') : `${name(view.current)}の番`;
        else if (view.phase === 'lose') {
            const reason = this.loseReason(view);
            note = view.loser === me ? `${reason ? `${reason}、` : ''}${this.armed ? 'もう一度押すと失います' : '失う札を選ぶ'}` : `${name(view.loser)}が失う札を選んでいます`;
        }
        else if (view.phase === 'exchange') note = t.actor === me ? '' : `${name(t.actor)}が交換しています`;
        else if (view.waiting.includes(me)) note = view.phase === 'block' ? 'ブロックする？' : 'チャレンジする？';
        const lines = this.logHistory.slice(-3).map(text => `<div class="st-log">${escapeHtml(text)}</div>`).join('');
        $('#stage').innerHTML = `<div class="st-main">${main}</div>${note ? `<div class="st-note">${note}</div>` : ''}${lines}`;
    }

    // 失う札を選ぶ理由（チャレンジの結果、クー、暗殺）
    loseReason(view) {
        for (let i = view.events.length - 1; i >= 0; i--) {
            const e = view.events[i];
            if (e.type === 'turn' || (e.type === 'lose' && e.seat === view.loser)) break;
            if (e.type !== 'challenge') continue;
            if (e.success && e.claimant === view.loser) return 'はったりを見破られて';
            if (!e.success && e.seat === view.loser) return 'チャレンジに失敗して';
        }
        const t = view.turn;
        return t && t.target === view.loser ? `${escapeHtml(view.players[t.actor].name)}の${ACTIONS[t.action].name}で` : '';
    }

    renderMe(view) {
        const me = view.players[view.you];
        const losing = this.myPrompt('lose');
        const hand = me.hand.map(r => cardHtml(r, { cls: `big ${losing ? 'pick' : ''} ${losing && this.armed?.value === r ? 'armed' : ''}` })).join('');
        const lost = me.lost.map(r => cardHtml(r, { cls: 'big lost' })).join('');
        $('#me').innerHTML = `<div class="my-cards">${hand}${lost}</div><div class="my-coins">${this.factionTag(me)}<span data-coins="${me.id}">${coinHtml(me.coins, 'big')}</span></div>`;
    }

    // 終局して結果の窓を閉じたあと（盤を見る）は、操作の欄に「結果」と「もう一度」を出す。出したら true
    renderEndActions() {
        const view = this.view;
        if (!view || view.winner === null) {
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
        const me = view.players[view.you];
        let html = '';
        if (view.winner === null && !me.alive && !this.controller.isOnline) {
            const fast = this.controller.fast;
            html = `<div class="answer"><button type="button" class="btn primary" data-end="again">もう一度</button><button type="button" class="btn secondary" data-fast ${fast ? 'disabled' : ''}>${fast ? '早送り中' : '早送り'}</button></div>`;
        } else if (view.winner !== null || !me.alive) {
            html = '';
        } else if (this.myPrompt('action')) {
            const order = view.reformation ? REFORM_ACTION_ORDER : ACTION_ORDER;
            html = `<div class="act-grid ${view.reformation ? 'reform' : ''}">${order.map(key => {
                const a = ACTIONS[key];
                const ok = view.legalActions.includes(key);
                const armed = this.armed?.value === key;
                const subs = armed ? ['もう一度押す'] : [a.claim ? ROLES[a.claim].name : '', a.deny ? '公爵なし' : '', key === 'convert' ? '1〜2' : a.cost ? `${a.cost}コイン` : ''].filter(Boolean);
                const style = a.claim ? ` style="--rc:${ROLES[a.claim].color}"` : '';
                return `<button class="act ${a.claim ? 'claim' : ''} ${this.selecting === key || armed ? 'selected' : ''}" data-action="${key}"${style} ${ok ? '' : 'disabled'}>
                    <span>${a.name}</span>${subs.map(s => `<small>${s}</small>`).join('')}</button>`;
            }).join('')}</div>`;
        } else if (view.waiting.includes(me.id) && (view.phase === 'challengeAction' || view.phase === 'challengeBlock')) {
            html = '<div class="answer"><button class="btn danger" data-answer="challenge">チャレンジ</button><button class="btn secondary" data-answer="allow">通す</button></div>';
        } else if (view.waiting.includes(me.id) && view.phase === 'block') {
            const roles = ACTIONS[view.turn.action].blockers;
            html = `<div class="answer">${roles.map(r => `<button class="btn block" style="--rc:${ROLES[r].color}" data-answer="block" data-role="${r}">${ROLES[r].name}でブロック</button>`).join('')}<button class="btn secondary" data-answer="allow">通す</button></div>`;
        }
        if (html.includes('data-answer')) {
            const key = `${view.turnNumber}:${view.phase}`;
            if (key !== this.answerKey) {
                this.answerKey = key;
                this.answerGuardUntil = performance.now() + ANSWER_GUARD_MS;
            }
        }
        $('#actions').innerHTML = html;
    }

    // ---- 交換 ----

    exchangePool() {
        const v = this.view;
        return [...v.players[v.you].hand, ...(v.drawn ?? [])];
    }

    updateExchange(view) {
        const mine = this.myPrompt('exchange');
        if (!mine) {
            if ($('#exchange').open) $('#exchange').close();
            return;
        }
        const key = `${view.turnNumber}`;
        if (this.exchangeKey === key && $('#exchange').open) return;
        this.exchangeKey = key;
        this.exchangePick = [];
        this.renderExchange();
        if (!$('#exchange').open) $('#exchange').showModal();
        dealExchange();
    }

    renderExchange() {
        const need = this.view.players[this.view.you].cardCount;
        $('#exchange').querySelector('h2').textContent = `交換：残す札を${need}枚`;
        const held = this.view.players[this.view.you].hand.length;
        $('#exchange-cards').innerHTML = this.exchangePool().map((role, i) => `<span class="pick-slot">${cardHtml(role, { cls: `big ${this.exchangePick.includes(i) ? 'picked' : ''}`, attrs: `data-index="${i}"` })}<small>${i < held ? '' : '引いた'}</small></span>`).join('');
        // 盤が隠れるので、表になった札の枚数をここにも出す
        const lost = this.view.players.flatMap(p => p.lost);
        const shown = ROLE_ORDER.map(r => [r, lost.filter(x => x === r).length]).filter(([, n]) => n).map(([r, n]) => `${ROLES[r].name}${n}`);
        $('#exchange-lost').textContent = `表になった札：${shown.join('・') || 'なし'}`;
        $('#exchange-ok').disabled = this.exchangePick.length !== need;
    }

    // ---- 記録・終わり ----

    showLog() {
        if (!this.view) return;
        this.renderLog();
        $('#log').showModal();
        const list = $('#log-list');
        list.scrollTop = list.scrollHeight;
    }

    renderLog() {
        $('#log-list').innerHTML = this.logHistory.slice(-150).map(text => `<li>${escapeHtml(text)}</li>`).join('');
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        // 人が脱落したら、終局を待たずに負けとして記録する（途中で「もう一度」を押せるため）
        if (!controller || controller.isOnline || !view || (view.winner === null && view.players[view.you]?.alive !== false)) return;
        if (view.players.filter(player => !player.isCPU).length !== 1) return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: view.winner === view.you ? 'win' : 'loss' });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        this.recordLocalResult(this.view);
        const v = this.view;
        if (!v || v.winner === null) return;
        $('#result-title').textContent = v.winner === v.you ? 'あなたの勝ち' : `${v.players[v.winner].name}の勝ち`;
        // 勝った人のあとは、脱落の遅かった順
        const outOrder = v.events.filter(e => e.type === 'lose').map(e => e.seat);
        const rank = (p) => (p.id === v.winner ? Infinity : outOrder.lastIndexOf(p.id));
        const ranked = [...v.players].sort((a, b) => rank(b) - rank(a));
        $('#result-list').innerHTML = ranked.map(p => `
            <li><span class="name">${escapeHtml(p.name)}</span><span class="op-cards">${this.cardsHtml(p, 'mini')}</span>${coinHtml(p.coins)}</li>`).join('');
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        $('#result').showModal();
    }

    // ---- 出来事の演出 ----

    // 効果音：新しいできごとを見て、1回の更新に1つだけ、大事な順に選んで鳴らす
    // 自分が影響力を失ったら払う音、自分の手で相手が失ったら取る音、お金は得る・払う音、交換は引く音、
    // 自分の行動は置く音、自分の番になったら自分の番の音、ほかは知らせ。勝者が決まったら勝ち・負け
    playSounds(view, fresh) {
        const me = view.you;
        const win = fresh.find(e => e.type === 'win');
        if (win) return music.play(win.seat === me ? 'win' : 'lose');
        if (fresh.some(e => e.type === 'lose' && e.seat === me)) return music.play('pay');
        const myMove = fresh.some(e => (e.type === 'action' || e.type === 'challenge') && e.seat === me) || view.current === me;
        if (myMove && fresh.some(e => e.type === 'lose' && e.seat !== me)) return music.play('capture');
        if (fresh.some(e => e.type === 'coins' && e.to === me)) return music.play('gain');
        if (fresh.some(e => e.type === 'coins' && e.from === me)) return music.play('pay');
        if (fresh.some(e => e.type === 'exchangeDraw' && e.seat === me)) return music.play('draw');
        if (fresh.some(e => ['action', 'challenge', 'block'].includes(e.type) && e.seat === me)) return music.play('place');
        if (fresh.some(e => e.type === 'turn' && e.seat === me)) return music.play('turn');
        music.play('notify');
    }

    playEvents(view, prev) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = view.events.at(-1)?.seq ?? this.lastSeq;
        if (!prev || !fresh.length) return [];
        this.playSounds(view, fresh);
        const name = (seat) => view.players[seat].name;
        const deltas = new Map();
        const add = (seat, amount) => deltas.set(seat, (deltas.get(seat) ?? 0) + amount);
        fresh.forEach(e => {
            if (e.type === 'coins' && e.amount > 0) {
                add(e.to, e.amount);
                if (e.from !== null) add(e.from, -e.amount);
            }
            if (e.type === 'action' && ACTIONS[e.action].cost) add(e.seat, -(e.cost ?? ACTIONS[e.action].cost));
            if (e.type === 'challenge') {
                this.toast(e.deny
                    ? `${name(e.claimant)}は${ROLES[e.role].name}を${e.success ? '持っていた' : '持っていなかった'}`
                    : e.success
                    ? `${name(e.claimant)}は${ROLES[e.role].name}を持っていなかった`
                    : `${name(e.claimant)}は${ROLES[e.role].name}を持っていた`);
            }
            if (e.type === 'redraw' && e.card && e.seat === view.you) this.toast(`${ROLES[e.card].name}を引き直した`);
            if (e.type === 'redraw' && e.cards && e.seat === view.you) this.toast(`${e.cards.map(r => ROLES[r].name).join('・')}を引き直した`);
        });
        deltas.forEach((amount, seat) => { if (amount) this.floatText(seat, amount); });
        return fresh;
    }

    floatText(seat, amount) {
        const target = $(`[data-coins="${seat}"]`);
        if (!target) return;
        const rect = target.getBoundingClientRect();
        const el = document.createElement('div');
        el.className = `float ${amount > 0 ? 'plus' : 'minus'}`;
        el.textContent = amount > 0 ? `+${amount}` : `−${-amount}`;
        el.style.left = `${rect.left + rect.width / 2}px`;
        el.style.top = `${rect.top}px`;
        $('#fx').appendChild(el);
        setTimeout(() => el.remove(), reduceMotion() ? 600 : FLOAT_MS);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
    }
}
