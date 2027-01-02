/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 役割と地区のカードは、タップで選び、下の帯のボタンで決める（誤って建てたり選んだりしないように）
 */

import { CHARACTERS, CHARACTER_ORDER, DISTRICTS, DISTRICT_ORDER, COLORS, COLOR_ORDER, cardInfo, cardType, districtPoints } from './cards.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { music } from './music.js';
import * as Motion from './motion/motion.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import { MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { pic } from './help-pictures.js';
import { symbolsSvg, icon, coinHtml, characterCard, characterTag, districtCard, districtChip } from './art.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const GAME = 'citadels';
const TAP_GUARD_MS = 400;
const SETTINGS_KEY = 'citadels.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4', 'CPU5', 'CPU6'];
const RESULT_DELAY_MS = 1200;
const AUTO_END_MS = 700;
const FLOAT_MS = 1100;
// 動き（普通の速さでの長さ。部品が速さの設定を掛ける）
const FLY_MS = 420;      // 建てる・引く
const POP_MS = 280;      // 手札の入れ替え
const STAGGER_MS = 90;   // 何枚も動くときの間
const ABILITY_LABEL = { assassinate: '暗殺', steal: '盗む', magic: '魔術', destroy: '破壊' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return {
            count: [2, 3, 4, 5, 6, 7].includes(saved.count) ? saved.count : 4,
            level: normalizeLevel(saved.level)
        };
    } catch {
        return { count: 4, level: 'normal' };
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
        this.selected = null;       // { kind: 'card', card } か { kind: 'character', character }
        this.choose = null;         // 開いている選ぶ画面 { mode, picks }
        this.resultTimer = null;   // Motion.afterIdle の取り消す関数
        this.autoTimer = null;
        $('#symbols').innerHTML = symbolsSvg();
        this.bindStatic();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'あやつり人形',
            game: 'citadels',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 650,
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
        this.selected = null;
        this.choose = null;
        this.resultShown = false; // 結果の窓を一度出したら、盤を見ている間は自動で出し直さない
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
        clearTimeout(this.autoTimer);
        this.resultTimer = null;
        Motion.cancelAll();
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
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle())); // オンラインは確かめてから部屋を出る
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => this.showLog());
        $('#hint').addEventListener('click', () => this.showHint());

        // ダイアログは外側のタップと「閉じる」で閉じる（終わりと残す札は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => {
                if (event.target !== dialog) return;
                if (dialog.id === 'choose' && this.choose?.mode === 'keep') return;
                dialog.close();
            });
        });
        $('#choose').addEventListener('cancel', event => { if (this.choose?.mode === 'keep') event.preventDefault(); });
        // Esc や「戻る」で閉じたら、まだ残す札を選ぶ番なら開き直す（答えを送って閉じたときは choose が空なので、開き直さない）
        $('#choose').addEventListener('close', () => {
            const dialog = $('#choose');
            if (dialog.open) return;
            if (this.choose?.mode !== 'keep') this.choose = null;
            else if (this.controller && this.myPrompt('keep')) dialog.showModal();
        });

        $('#opponents').addEventListener('click', (event) => {
            const tile = event.target.closest('[data-player]');
            if (tile) this.showCity(Number(tile.dataset.player));
        });
        $('#me').addEventListener('click', (event) => {
            if (event.target.closest('.my-city')) this.showCity(this.view.you);
        });
        $('#stage').addEventListener('click', (event) => {
            const card = event.target.closest('[data-character]');
            if (!card || !this.myDraft()) return;
            const character = card.dataset.character;
            this.selected = this.selected?.character === character ? null : { kind: 'character', character };
            music.play(this.selected ? 'select' : 'cancel');
            this.render();
        });
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('[data-card]');
            if (!card) return;
            const id = Number(card.dataset.card);
            this.selected = this.selected?.card === id ? null : { kind: 'card', card: id };
            music.play(this.selected ? 'select' : 'cancel');
            this.render();
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button');
            if (!button || button.disabled) return;
            // 押したボタンが消えると次が詰まるので、2回目の押しは捨てる（キーボードは detail が 0）
            if (event.detail > 0 && performance.now() - this.sentAt < TAP_GUARD_MS) return;
            this.onAction(button.dataset);
        });
        $('#choose-body').addEventListener('click', (event) => this.onChooseBody(event));
        $('#choose-buttons').addEventListener('click', (event) => {
            const button = event.target.closest('button');
            if (!button || button.disabled) return;
            this.onChooseButton(button.dataset);
        });
    }

    send(command) {
        this.sentAt = performance.now();
        this.controller?.send(command);
    }

    // 自分が答える番か
    myPrompt(phase) {
        const v = this.view;
        return !!v && v.phase === phase && v.winner === null && v.answering.includes(v.you);
    }

    myDraft() {
        return this.myPrompt('draft');
    }

    // ---- タイトル ----

    renderSetup() {
        document.querySelectorAll('#player-count button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === this.settings.count)));
        document.querySelectorAll('#cpu-level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
    }

    renderTitleArt() {
        $('#title-art').innerHTML = CHARACTER_ORDER.map((c, i) => `<div class="fan" style="--i:${i - 3.5}">${characterCard(c)}</div>`).join('');
    }

    renderHelp() {
        const roles = CHARACTER_ORDER.map(c => `<li>${characterCard(c, { cls: 'small' })}<div><strong>${CHARACTERS[c].rank} ${CHARACTERS[c].name}</strong><br>${CHARACTERS[c].text}</div></li>`).join('');
        const specials = DISTRICT_ORDER.filter(t => DISTRICTS[t].color === 'purple').map(t => {
            const d = DISTRICTS[t];
            return `<li><span class="sp-name"><strong>${d.name}</strong> ${coinHtml(d.cost)}</span><span>${d.text}</span></li>`;
        }).join('');
        const colors = COLOR_ORDER.map(c => `<span class="chip" style="--dc:${COLORS[c].hex}"></span>${COLORS[c].name}`).join('　');
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>役割を選んで手番を行い、地区を建てて都市を育てます。だれかの都市が8地区になったら、その巡の終わりで終了。得点の一番多い人の勝ちです。</p>
            <h3>準備</h3>
            <p>各自2金と地区カード4枚。地区は5色：${colors}。</p>
            <h3>役割を選ぶ</h3>
            <p>王冠を持つ人から順に、8枚の役割から1枚ずつ選びます。1枚は伏せて捨て、4人なら2枚、5人なら1枚を表で捨てます（王様は表で捨てない）。7人のときは、最後の人が残りの1枚か伏せた1枚を選べます。</p>
            ${pic('pick')}
            <p>2〜3人では1人が2役。2人のときは、最初と最後を除く選択で、選んだあとに1枚を伏せて捨てます。</p>
            <h3>手番</h3>
            <p>役割を番号の順に呼び、その役割の人が手番を行います。殺された王様の持ち主も、巡の終わりに王冠を受け取ります。</p>
            <p><strong>行動</strong>：2金を取るか、地区カードを2枚引いて1枚を残す。<br><strong>建てる</strong>：行動のあと、費用を払って地区を1つ（建築家は3つまで）。同じ名前の地区は建てられません。<br><strong>収入と能力</strong>：手番の中でいつでも1回。収入は、役割の色の地区1つにつき1金（取らずに終えると自動で受け取る）。</p>
            ${pic('action')}
            ${pic('build')}
            ${pic('income')}
            <p>上の電球のボタンを押すと、おすすめの操作を選んだ状態にし、押すボタンを光らせます。</p>
            <h3>終わりと得点</h3>
            <p>地区の費用の合計（大学と竜の門は8点）。5色そろえば+3。最初に8地区にした人は+4、ほかに8地区にした人は+2。同点なら、地区の費用の合計が多い人、それも同じなら金の多い人が上です。</p>
            ${pic('score')}
            <h3>役割</h3>
            <p>よく使う効果の例です。</p>
            ${pic('assassin')}
            ${pic('warlord')}
            <ul class="help-roles">${roles}</ul>
            <h3>紫の地区</h3>
            <ul class="help-specials">${specials}</ul>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const prev = this.view;
        // 描き直す前に、動きの出発点（手札・山札・各人の位置）を測る
        const before = prev && Motion.enabled() ? this.measure() : null;
        const view = this.controller.getView();
        this.view = view;
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        $('#hint').hidden = Boolean(this.controller.isOnline); // ヒントはローカル対戦だけ
        const me = view.players[view.you];
        // 手放した札や、選べなくなった役割の選択は外す
        if (this.selected?.kind === 'card' && !me.hand.includes(this.selected.card)) this.selected = null;
        if (this.selected?.kind === 'character' && !(this.myDraft() && this.draftList().includes(this.selected.character))) this.selected = null;
        this.renderStatus(view);
        this.renderOpponents(view);
        this.renderStage(view);
        this.renderMe(view);
        this.renderHand(view);
        this.renderActions(view);
        this.updateChoose(view);
        this.playEvents(view, prev, before);
        this.scheduleAutoEnd(view);
        if ($('#log').open) this.renderLog();
        if (view.winner !== null && !this.resultShown && !$('#result').open && !this.resultTimer) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    renderStatus(view) {
        const last = view.finalRound && view.winner === null ? '<span class="final">最後の巡</span>' : '';
        $('#status').innerHTML = `<span>第${view.round}巡</span>${last}<span class="deck">${icon('cards')}${view.deckCount}</span>`;
    }

    // その人の役割の札（明かされた分は表、ほかは伏せた札）
    charactersHtml(view, p) {
        const shown = p.characters;
        const hidden = Math.max(0, p.characterCount - shown.length);
        return [...shown.map(c => characterTag(c, view.killed === c ? 'killed' : '')), ...Array.from({ length: hidden }, () => '<span class="char-tag unknown">?</span>')].join('');
    }

    renderOpponents(view) {
        const others = [...view.players.slice(view.you + 1), ...view.players.slice(0, view.you)];
        const current = view.turn?.seat ?? (view.phase === 'draft' ? view.draft.picker : null);
        $('#opponents').dataset.count = String(others.length);
        $('#opponents').innerHTML = others.map(p => {
            const cls = [
                p.id === current && view.winner === null ? 'current' : '',
                p.city.length >= view.completeCity ? 'complete' : ''
            ].join(' ');
            return `<button class="opponent ${cls}" data-player="${p.id}">
                <span class="op-head">${view.crown === p.id ? `<span class="crown">${icon('crown')}</span>` : ''}<span class="op-name">${escapeHtml(p.name)}</span>
                    <span class="op-chars">${this.charactersHtml(view, p)}</span>
                    <span class="op-hand">${icon('cards')}${p.handCount}</span><span data-gold="${p.id}">${coinHtml(p.gold)}</span></span>
                <span class="op-city">${p.city.map(id => districtChip(id)).join('')}</span>
            </button>`;
        }).join('');
    }

    draftList() {
        return this.view?.draft?.kind === 'discard' ? this.discardOptions() : (this.view?.draft?.options ?? []);
    }

    // 2人のとき、伏せて捨てられる役割（自分が最後に見た候補から、選んだ役割と伏せた役割を除く）
    discardOptions() {
        const v = this.view;
        const me = v.players[v.you];
        const last = v.draft.offers.at(-1)?.options ?? [];
        return last.filter(c => !me.characters.includes(c) && !v.draft.discarded.includes(c));
    }

    // 呼ぶ順の列（表で捨てた・殺された・狙われた・手番を終えた役割）
    trackHtml(view) {
        return `<div class="track">${CHARACTER_ORDER.map(c => {
            const rank = CHARACTERS[c].rank;
            const seat = view.revealed[c];
            const cls = [
                view.draft?.faceUp.includes(c) ? 'face-up' : '',
                view.phase !== 'draft' && view.calling > rank ? 'done' : '',
                view.phase !== 'draft' && view.calling === rank && view.winner === null ? 'now' : '',
                view.killed === c ? 'killed' : '',
                view.robbed === c ? 'robbed' : ''
            ].join(' ');
            const owner = seat !== undefined ? escapeHtml(view.players[seat].name) : (view.draft?.faceUp.includes(c) ? '表' : '');
            return `<span class="tr ${cls}" style="--rc:${CHARACTERS[c].color}"><b>${rank}</b><span class="tr-name">${CHARACTERS[c].name}</span><span class="tr-owner">${owner}</span></span>`;
        }).join('')}</div>`;
    }

    renderStage(view) {
        const name = (seat) => escapeHtml(view.players[seat].name);
        const last = view.logs.slice(-3).map(line => `<div>${escapeHtml(line)}</div>`).join('');
        let html = '';
        if (view.phase === 'draft' && this.myDraft()) {
            const discard = view.draft.kind === 'discard';
            const list = this.draftList();
            const cards = list.map(c => characterCard(c, { cls: `pickable ${this.selected?.character === c ? 'selected' : ''}` })).join('');
            const faceUp = view.draft.faceUp.length ? `<span class="faceup">表：${view.draft.faceUp.map(c => CHARACTERS[c].name).join('・')}</span>` : '';
            html = `<div class="st-title">${discard ? '伏せて捨てる役割' : '役割を選ぶ'}${faceUp}</div><div class="pick-row" style="--n:${list.length}">${cards}</div>`;
        } else {
            let note = '';
            if (view.winner !== null) note = '';
            else if (view.phase === 'draft') note = `${name(view.draft.picker)}が${view.draft.kind === 'discard' ? '役割を伏せています' : '役割を選んでいます'}`;
            else if (view.turn) {
                const mine = view.turn.seat === view.you;
                note = `${characterTag(view.turn.character)}<span>${mine ? 'あなたの手番' : `${name(view.turn.seat)}の手番`}</span>`;
            }
            if (view.phase === 'graveyard') note = view.grave.seat === view.you ? `墓地で${DISTRICTS[cardType(view.grave.card)].name}を拾う？` : `${name(view.grave.seat)}が墓地で拾うか考えています`;
            html = `${this.trackHtml(view)}<div class="st-note">${note}</div><div class="st-log">${last}</div>`;
        }
        $('#stage').innerHTML = html;
    }

    renderMe(view) {
        const me = view.players[view.you];
        const crown = view.crown === me.id ? `<span class="crown">${icon('crown')}</span>` : '';
        const city = me.city.length
            ? me.city.map(id => districtCard(id, { cls: 'mini' })).join('')
            : '<span class="empty">まだ地区がありません</span>';
        $('#me').innerHTML = `<div class="my-head">${crown}<span class="my-chars">${this.charactersHtml(view, me)}</span>
            <span class="my-count">${me.city.length}/${view.completeCity}</span><span data-gold="${me.id}">${coinHtml(me.gold, 'big')}</span></div>
            <div class="my-city">${city}</div>`;
    }

    renderHand(view) {
        const me = view.players[view.you];
        const buildable = new Set(view.choices?.build ?? []);
        $('#hand').innerHTML = me.hand.length
            ? me.hand.map(id => districtCard(id, { cls: `hand-card ${buildable.has(id) ? 'buildable' : ''} ${this.selected?.card === id ? 'selected' : ''}` })).join('')
            : '<span class="empty">手札はありません</span>';
    }

    renderActions(view) {
        const me = view.players[view.you];
        let html = '';
        const sel = this.selected;
        if (view.winner !== null) {
            html = '<div class="row-buttons"><button class="btn primary" data-act="result">結果</button></div>';
        } else if (this.myDraft()) {
            if (sel?.kind === 'character') {
                const discard = view.draft.kind === 'discard';
                html = `<div class="info">${characterTag(sel.character)}<span>${CHARACTERS[sel.character].text}</span></div>
                    <button class="btn primary" data-act="${discard ? 'discard' : 'pick'}">${discard ? '伏せる' : '選ぶ'}</button>`;
            }
        } else if (this.myPrompt('keep')) {
            // 窓が開けなかった・閉じたときに、ここから開き直せる
            html = '<div class="row-buttons"><button class="btn primary" data-act="keep-open">残す札を選ぶ</button></div>';
        } else if (this.myPrompt('graveyard')) {
            html = `<div class="row-buttons"><button class="btn primary" data-act="grave-take">拾う（1金）</button><button class="btn secondary" data-act="grave-skip">拾わない</button></div>`;
        } else if (sel?.kind === 'card') {
            const d = cardInfo(sel.card);
            const canBuild = view.choices?.build.includes(sel.card);
            html = `<div class="info"><strong>${d.name}</strong>${coinHtml(d.cost)}<span>${COLORS[d.color].name}${d.text ? `：${d.text}` : ''}</span></div>
                ${canBuild ? '<button class="btn primary" data-act="build">建てる</button>' : `<span class="why">${this.buildBlocker(view, sel.card)}</span>`}`;
        } else if (this.myPrompt('turn')) {
            const c = view.choices;
            const buttons = [];
            if (c.act) {
                buttons.push('<button class="act gold" data-act="gold">2金</button>');
                buttons.push(`<button class="act" data-act="draw" ${c.draw ? '' : 'disabled'}>${me.city.some(id => cardType(id) === 'observatory') ? '3枚引く' : '2枚引く'}</button>`);
            }
            if (c.ability) buttons.push(`<button class="act ability" style="--rc:${CHARACTERS[view.turn.character].color}" data-act="ability">${ABILITY_LABEL[c.ability.type]}</button>`);
            if (c.canIncome && c.income) buttons.push(`<button class="act gold" data-act="income">収入<small>+${c.income}</small></button>`);
            if (c.lab) buttons.push('<button class="act purple" data-act="lab">研究所</button>');
            if (c.smithy) buttons.push('<button class="act purple" data-act="smithy">鍛冶屋</button>');
            if (c.end) buttons.push('<button class="act end" data-act="end">終える</button>');
            html = `<div class="act-row">${buttons.join('')}</div>`;
        }
        $('#actions').innerHTML = html;
        if (this.hint && this.hint.key === this.lastSeq) $(`#actions [data-act="${this.hint.act}"]`)?.classList.add('recommended');
    }

    // 建てられない理由（game.js の build と同じ順に調べる）。自分の手番でないときは、カードの条件だけ
    buildBlocker(view, id) {
        if (view.winner !== null) return '';
        const me = view.players[view.you];
        const t = this.myPrompt('turn') ? view.turn : null;
        if (t && !t.acted) return '先に行動を選ぶ';
        if (t && t.built >= t.buildLimit) return 'この手番はもう建てた';
        if (me.city.some(x => cardType(x) === cardType(id))) return '同じ地区がある';
        const short = cardInfo(id).cost - me.gold;
        if (short > 0) return `金があと${short}`;
        return t ? '' : '手番で建てられる';
    }

    // ヒント：CPU（ふつう）が選ぶ操作。役割や地区を選んだ状態にし、押すボタンに印を付ける
    showHint() {
        const c = this.controller?.hint();
        if (!c) return this.toast('自分の番になったら、おすすめを出せます');
        const name = (ch) => CHARACTERS[ch]?.name ?? '';
        let act = c.type;
        let text;
        switch (c.type) {
            case 'pick': case 'discard':
                this.selected = { kind: 'character', character: c.character };
                text = `${name(c.character)}を${c.type === 'pick' ? '選ぶ' : '伏せる'}`;
                break;
            case 'build':
                this.selected = { kind: 'card', card: c.card };
                text = `${DISTRICTS[cardType(c.card)]?.name ?? '地区'}を建てる`;
                break;
            case 'graveyard':
                act = c.take ? 'grave-take' : 'grave-skip';
                text = c.take ? '墓場の地区を拾う' : '拾わない';
                break;
            case 'gold': text = '2金を取る'; break;
            case 'draw': text = 'カードを引く'; break;
            case 'income': text = '収入を受け取る'; break;
            case 'smithy': text = '鍛冶屋を使う'; break;
            case 'lab': text = '研究所を使う'; break;
            case 'end': text = '手番を終える'; break;
            case 'keep': text = '残すカードを選ぶ'; break;
            case 'assassinate': act = 'ability'; text = `${name(c.character)}を暗殺する`; break;
            case 'steal': act = 'ability'; text = `${name(c.character)}から盗む`; break;
            default: act = 'ability'; text = '能力を使う';
        }
        this.hint = { key: this.lastSeq, act };
        this.render();
        this.toast(`おすすめ：${text}`);
    }

    onAction({ act }) {
        const v = this.view;
        const sel = this.selected;
        switch (act) {
            case 'pick': case 'discard':
                if (sel?.kind === 'character') {
                    this.selected = null;
                    this.send({ type: act, character: sel.character });
                }
                break;
            case 'build':
                if (sel?.kind === 'card') {
                    this.selected = null;
                    this.send({ type: 'build', card: sel.card });
                }
                break;
            case 'grave-take': return this.send({ type: 'graveyard', take: true });
            case 'grave-skip': return this.send({ type: 'graveyard', take: false });
            case 'gold': case 'draw': case 'income': case 'smithy': case 'end':
                return this.send({ type: act });
            case 'keep-open': return this.openChoose('keep');
            case 'result': return this.showResult();
            case 'lab': return this.openChoose('lab');
            case 'ability': return this.openChoose(v.choices.ability.type);
        }
    }

    // 手番でできることが「終える」だけになったら、少し待って自動で終える
    scheduleAutoEnd(view) {
        clearTimeout(this.autoTimer);
        const c = view.choices;
        if (!c || !this.myPrompt('turn') || $('#choose').open) return;
        const only = c.end && !c.build.length && !c.ability && !(c.canIncome && c.income) && !c.lab && !c.smithy;
        if (!only) return;
        this.autoTimer = setTimeout(() => {
            const now = this.controller?.getView();
            const again = now?.choices;
            if (again && again.end && !again.build.length && !again.ability && !(again.canIncome && again.income) && !again.lab && !again.smithy) this.send({ type: 'end' });
        }, AUTO_END_MS);
    }

    // ---- 選ぶ画面（能力・残す札・研究所） ----

    openChoose(mode) {
        this.choose = { mode, picks: [], target: null }; // target：能力の相手（下のボタンで決めるまで送らない）
        this.renderChoose();
        if (!$('#choose').open) $('#choose').showModal();
    }

    updateChoose(view) {
        const keep = this.myPrompt('keep');
        if (keep) {
            if (this.choose?.mode !== 'keep') this.openChoose('keep');
            else {
                this.renderChoose();
                if (!$('#choose').open) $('#choose').showModal();
            }
            return;
        }
        if (this.choose?.mode === 'keep') {
            this.choose = null;
            if ($('#choose').open) $('#choose').close();
            return;
        }
        // 能力が使えなくなったら閉じる
        if (this.choose && $('#choose').open) {
            const c = view.choices;
            const still = this.choose.mode === 'lab' ? c?.lab : c?.ability?.type === this.choose.mode;
            if (!still) $('#choose').close();
            else this.renderChoose();
        }
    }

    renderChoose() {
        const v = this.view;
        const me = v.players[v.you];
        const ch = this.choose;
        const c = v.choices;
        let title = '';
        let body = '';
        let buttons = '';
        const cancel = '<button class="btn secondary" data-do="cancel">やめる</button>';
        const on = (key, value) => (ch.target?.[key] === value ? ' picked' : '');
        const confirm = (label) => `<button class="btn primary" data-do="confirm" ${ch.target ? '' : 'disabled'}>${label}</button>`;
        switch (ch.mode) {
            case 'assassinate': case 'steal': {
                title = ch.mode === 'assassinate' ? '殺す役割' : '金を奪う役割';
                const allowed = c.ability.characters;
                body = `<div class="pick-grid">${CHARACTER_ORDER.map(x => {
                    const ok = allowed.includes(x) && !me.characters.includes(x);
                    const mark = v.draft.faceUp.includes(x) ? '<span class="mark">表</span>' : me.characters.includes(x) ? '<span class="mark">自分</span>' : '';
                    return `<div class="pick-cell ${ok ? '' : 'disabled'}${on('pick', x)}" data-pick="${x}">${characterCard(x, { cls: 'small' })}${mark}</div>`;
                }).join('')}</div>`;
                const picked = ch.target ? CHARACTERS[ch.target.pick].name : '';
                buttons = confirm(ch.mode === 'assassinate' ? (picked ? `${picked}を殺す` : '殺す') : (picked ? `${picked}を狙う` : '狙う')) + cancel;
                break;
            }
            case 'magic': {
                title = '奇術師';
                const others = v.players.filter(p => p.id !== v.you);
                body = `<h3>手札をすべて交換</h3><div class="swap-list">${others.map(p => `<button class="btn swap${on('swap', String(p.id))}" data-swap="${p.id}">${escapeHtml(p.name)}<span class="op-hand">${icon('cards')}${p.handCount}</span></button>`).join('')}</div>
                    <h3>選んだ札を山の下に戻して、同じ枚数を引く</h3>
                    <div class="pick-cards">${me.hand.map(id => districtCard(id, { cls: `hand-card ${ch.picks.includes(id) ? 'picked' : ''}`, attrs: `data-toggle="${id}"` })).join('') || '<span class="empty">手札はありません</span>'}</div>`;
                buttons = (ch.target
                    ? confirm(`${escapeHtml(v.players[Number(ch.target.swap)].name)}と交換`)
                    : `<button class="btn primary" data-do="redraw" ${ch.picks.length ? '' : 'disabled'}>${ch.picks.length ? `${ch.picks.length}枚を` : ''}引き直す</button>`) + cancel;
                break;
            }
            case 'destroy': {
                title = '壊す地区';
                // 相手の都市を先に、自分の都市を最後に並べる
                const order = [...v.players.slice(v.you + 1), ...v.players.slice(0, v.you), v.players[v.you]];
                const groups = order.map(p => {
                    const list = c.ability.targets.filter(x => x.target === p.id);
                    if (!list.length) return '';
                    return `<h3>${escapeHtml(p.name)}</h3><div class="pick-cards">${list.map(x => `<div class="pick-cell ${x.cost <= me.gold ? '' : 'disabled'}${on('destroy', `${x.target}:${x.card}`)}" data-destroy="${x.target}:${x.card}">${districtCard(x.card, { cls: 'hand-card' })}<span class="cost-mark">${x.cost}金</span></div>`).join('')}</div>`;
                }).join('');
                body = groups || '<p class="empty">壊せる地区はありません</p>';
                const chosen = ch.target && c.ability.targets.find(x => `${x.target}:${x.card}` === ch.target.destroy);
                if (!chosen) ch.target = null;
                buttons = confirm(chosen ? `${cardInfo(chosen.card).name}を壊す（${chosen.cost}金）` : '壊す') + cancel;
                break;
            }
            case 'lab': {
                title = '研究所：捨てて1金';
                body = `<div class="pick-cards">${me.hand.map(id => `<div class="pick-cell${on('lab', String(id))}" data-lab="${id}">${districtCard(id, { cls: 'hand-card' })}</div>`).join('')}</div>`;
                buttons = confirm(ch.target ? `${cardInfo(Number(ch.target.lab)).name}を捨てる` : '捨てる') + cancel;
                break;
            }
            case 'keep': {
                title = `残す札を${v.keepCount}枚`;
                body = `<div class="pick-cards">${(v.drawn ?? []).map(id => districtCard(id, { cls: `big ${ch.picks.includes(id) ? 'picked' : ''}`, attrs: `data-keep="${id}"` })).join('')}</div>
                    <p class="keep-info">${ch.picks.length ? this.cardText(ch.picks.at(-1)) : ''}</p>`;
                buttons = `<button class="btn primary" data-do="keep" ${ch.picks.length === v.keepCount ? '' : 'disabled'}>残す</button>`;
                break;
            }
        }
        $('#choose-title').textContent = title;
        $('#choose-body').innerHTML = body;
        $('#choose-buttons').innerHTML = buttons;
    }

    cardText(id) {
        const d = cardInfo(id);
        const dup = this.view.players[this.view.you].city.some(x => cardType(x) === cardType(id)) ? '（もう建っている）' : '';
        return `${d.name}　${d.cost}金・${COLORS[d.color].name}${d.text ? `：${d.text}` : ''}${dup}`;
    }

    onChooseBody(event) {
        const ch = this.choose;
        if (!ch) return;
        const el = event.target.closest('[data-pick],[data-swap],[data-toggle],[data-destroy],[data-lab],[data-keep]');
        if (!el || el.classList.contains('disabled')) return;
        const d = el.dataset;
        if (d.pick || d.swap || d.destroy || d.lab) {
            ch.target = { ...d };
            ch.picks = [];
            music.play('select');
            return this.renderChoose();
        }
        if (d.toggle) {
            ch.target = null;
            const id = Number(d.toggle);
            ch.picks = ch.picks.includes(id) ? ch.picks.filter(x => x !== id) : [...ch.picks, id];
            return this.renderChoose();
        }
        if (d.keep) {
            // 1枚なら選び直し、2枚なら押すたびに足し外しする
            const id = Number(d.keep);
            const n = this.view.keepCount;
            if (n === 1) ch.picks = [id];
            else if (ch.picks.includes(id)) ch.picks = ch.picks.filter(x => x !== id);
            else if (ch.picks.length < n) ch.picks = [...ch.picks, id];
            return this.renderChoose();
        }
    }

    onChooseButton({ do: action }) {
        const ch = this.choose;
        if (!ch) return;
        if (action === 'cancel') return $('#choose').close();
        if (action === 'confirm' && ch.target) {
            const { pick, swap, destroy, lab } = ch.target;
            if (pick) return this.finishChoose({ type: ch.mode, character: pick });
            if (swap) return this.finishChoose({ type: 'swap', target: Number(swap) });
            if (lab) return this.finishChoose({ type: 'lab', card: Number(lab) });
            const [target, card] = destroy.split(':').map(Number);
            return this.finishChoose({ type: 'destroy', target, card });
        }
        if (action === 'redraw') return this.finishChoose({ type: 'redraw', cards: [...ch.picks] });
        if (action === 'keep' && ch.picks.length === this.view.keepCount) {
            this.choose = null;
            $('#choose').close();
            this.send({ type: 'keep', cards: [...ch.picks] });
        }
    }

    finishChoose(command) {
        this.choose = null;
        $('#choose').close();
        this.send(command);
    }

    // ---- 都市・記録・終わり ----

    showCity(seat) {
        const v = this.view;
        if (!v) return;
        const p = v.players[seat];
        const points = p.city.reduce((s, id) => s + districtPoints(cardType(id)), 0);
        $('#city-title').textContent = seat === v.you ? 'あなたの都市' : `${p.name}の都市`;
        $('#city-body').innerHTML = `<div class="city-head"><span class="op-chars">${this.charactersHtml(v, p)}</span>
                <span class="op-hand">${icon('cards')}${p.handCount}</span>${coinHtml(p.gold)}<span>地区 ${p.city.length}/${v.completeCity}・${points}点</span></div>
            <div class="pick-cards">${p.city.map(id => districtCard(id, { cls: 'hand-card' })).join('') || '<span class="empty">まだ地区がありません</span>'}</div>
            ${p.city.some(id => cardInfo(id).text) ? `<ul class="city-notes">${p.city.filter(id => cardInfo(id).text).map(id => `<li><strong>${cardInfo(id).name}</strong>：${cardInfo(id).text}</li>`).join('')}</ul>` : ''}`;
        $('#city').showModal();
    }

    showLog() {
        if (!this.view) return;
        this.renderLog();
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
        if (!controller || controller.isOnline || !view || view.winner === null) return;
        if (view.players.filter(player => !player.isCPU).length !== 1) return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: view.winner === view.you ? 'win' : 'loss' });
    }

    showResult() {
        this.recordLocalResult(this.view);
        const v = this.view;
        if (!v || v.winner === null) return;
        this.resultShown = true;
        $('#result-title').textContent = v.winner === v.you ? 'あなたの勝ち' : `${v.players[v.winner].name}の勝ち`;
        // 点が並んだ人には、順位を分ける費用の合計と金を添える
        const tied = (seat) => v.players.some(o => o.id !== seat && v.scores[o.id].total === v.scores[seat].total);
        const costOf = (p) => p.city.reduce((s, id) => s + cardInfo(id).cost, 0);
        const tieNote = v.players.some(p => tied(p.id)) ? '<li class="tie-note">同点は、地区の費用の合計、次に金の多い人が上</li>' : '';
        $('#result-list').innerHTML = v.ranking.map((seat, i) => {
            const s = v.scores[seat];
            const p = v.players[seat];
            const parts = [`地区 ${s.districts}`, s.colors ? `5色 +${s.colors}` : '', s.complete ? `完成 +${s.complete}` : '', tied(seat) ? `費用 ${costOf(p)}・金 ${p.gold}` : ''].filter(Boolean).join('・');
            return `<li><span class="rank-no">${i + 1}</span><span class="name">${escapeHtml(p.name)}<small>${parts}</small></span>
                <span class="op-city">${p.city.map(id => districtChip(id)).join('')}</span><span class="total">${s.total}点</span></li>`;
        }).join('') + tieNote;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        $('#result').showModal();
    }

    // ---- 出来事の演出 ----

    // 効果音：新しいできごとを見て、1回の更新に1つだけ、大事な順に選んで鳴らす
    // 盗まれた・壊されたら払う音、自分の役割が呼ばれたら自分の番の音。自分の手は建てる（置く）・暗殺や盗み（取る）・
    // 金を得る・札を引く・払う。ラウンドの始まりは切る音、ほかの人の手は知らせ
    playSounds(view, fresh) {
        const me = view.you;
        const end = fresh.find(e => e.type === 'end');
        if (end) return music.play(end.winner === me ? 'win' : 'lose');
        if (fresh.some(e => (e.type === 'gold' && e.from === me && e.to !== null && e.to !== me) || (e.type === 'destroy' && e.target === me))) return music.play('pay');
        if (fresh.some(e => e.type === 'call' && e.seat === me)) return music.play('turn');
        const has = (...types) => fresh.some(e => types.includes(e.type) && e.seat === me);
        if (has('build', 'complete')) return music.play('place');
        if (has('kill', 'rob', 'destroy', 'swap')) return music.play('capture');
        if (fresh.some(e => e.type === 'gold' && e.to === me)) return music.play('gain');
        if (has('draw', 'redraw', 'drawOffer')) return music.play('draw');
        if (fresh.some(e => e.type === 'gold' && e.from === me)) return music.play('pay');
        if (has('pick', 'discardCharacter', 'graveyard', 'crown')) return music.play('place');
        if (fresh.some(e => e.type === 'round')) return music.play('shuffle');
        if (fresh.some(e => e.seat !== undefined && e.seat !== null && e.seat !== me)) music.play('notify');
    }

    playEvents(view, prev, before = null) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = view.events.at(-1)?.seq ?? this.lastSeq;
        if (!prev || !fresh.length) return;
        this.playSounds(view, fresh);
        const deltas = new Map();
        const add = (seat, amount) => deltas.set(seat, (deltas.get(seat) ?? 0) + amount);
        const me = view.players[view.you];
        fresh.forEach(e => {
            if (e.type === 'gold') {
                if (e.to !== null) add(e.to, e.amount);
                if (e.from !== null) add(e.from, -e.amount);
            }
            if (e.type === 'build') add(e.seat, -e.cost);
            if (e.type === 'destroy') add(e.seat, -e.cost);
            if (e.type === 'graveyard') add(e.seat, -1);
            if (e.type === 'call' && e.killed && me.characters.includes(e.character)) this.toast(`あなたの${CHARACTERS[e.character].name}は殺されていました`);
            if (e.type === 'gold' && e.from === view.you && e.to !== null) this.toast(`盗賊に${e.amount}金を奪われました`);
            if (e.type === 'destroy' && e.target === view.you) this.toast(`${cardInfo(e.card).name}を壊されました`);
            if (e.type === 'swap' && e.target === view.you) this.toast(`${view.players[e.seat].name}と手札を交換しました`);
        });
        deltas.forEach((amount, seat) => { if (amount) this.floatText(seat, amount); });
        if (before) this.animate(view, fresh, before);
    }

    // ---- 動き ----

    // 描き直す前の、動きの出発点
    measure() {
        const hand = new Map();
        document.querySelectorAll('#hand .card[data-card]').forEach(el => {
            const rect = Motion.rectOf(el);
            if (rect) hand.set(el.dataset.card, rect);
        });
        return { hand, deck: Motion.rectOf(document.querySelector('#status .deck')), stage: Motion.rectOf($('#stage')) };
    }

    // 新しい出来事を動かす：建てた地区は手札（相手は席）から都市へ飛び、引いたカードは山札（交換・墓地は相手・場）から手札へ飛ぶ
    animate(view, fresh, before) {
        const me = view.you;
        const seatEl = (seat) => document.querySelector(`#opponents [data-player="${seat}"]`);
        let settle = 0;
        let i = 0;
        const land = (to) => {
            Motion.pulse(to, { delay: i * STAGGER_MS + FLY_MS, scale: 1.25, duration: 320 });
            settle = Math.max(settle, i * STAGGER_MS + FLY_MS);
            i++;
        };
        fresh.forEach(e => {
            if (e.type === 'build') {
                if (e.seat === me) {
                    const to = document.querySelector(`#me .my-city [data-card="${e.card}"]`);
                    const from = before.hand.get(String(e.card));
                    if (!to || !from) return;
                    Motion.fly(from, to, { content: districtCard(e.card, { cls: 'hand-card' }), hide: to, duration: FLY_MS, delay: i * STAGGER_MS });
                    land(to);
                } else {
                    const from = seatEl(e.seat);
                    const to = [...(from?.querySelectorAll('.op-city .chip') ?? [])].at(-1);
                    if (!from || !to) return;
                    Motion.fly(from, to, { content: districtCard(e.card, { cls: 'mini' }), size: { width: 40, height: 52 }, hide: to, duration: FLY_MS, delay: i * STAGGER_MS });
                    land(to);
                }
            } else if (e.type === 'destroy') {
                const owner = e.target === me ? document.querySelector('#me .my-city') : seatEl(e.target)?.querySelector('.op-city');
                if (owner) Motion.pulse(owner, { scale: 1.12, duration: 360 });
            }
        });
        // 自分の手札：残ったカードは詰め、増えたカードは山札（交換なら相手、墓地なら場）から飛んでくる
        const swap = fresh.find(e => e.type === 'swap' && (e.seat === me || e.target === me));
        const source = swap ? seatEl(swap.seat === me ? swap.target : swap.seat) : fresh.some(e => e.type === 'graveyard' && e.seat === me) ? before.stage : before.deck;
        const entering = [];
        document.querySelectorAll('#hand .card[data-card]').forEach(el => {
            if (!before.hand.has(el.dataset.card)) entering.push(el);
        });
        Motion.flipFrom(before.hand, $('#hand'), '.card[data-card]', 'card', { duration: POP_MS, enter: source ? null : 'pop', stagger: 40 });
        if (source) entering.forEach((el, k) => Motion.fly(source, el, { content: el, hide: el, duration: FLY_MS, delay: k * STAGGER_MS }));
        // 自分の役割を選んだとき、変わった席・金を目立たせる
        if (fresh.some(e => e.type === 'pick' && e.seat === me)) Motion.pulse(document.querySelector('#me .my-chars'), { scale: 1.2, duration: 360 });
    }

    floatText(seat, amount) {
        const target = $(`[data-gold="${seat}"]`);
        if (!target) return;
        const rect = target.getBoundingClientRect();
        const el = document.createElement('div');
        el.className = `float ${amount > 0 ? 'plus' : 'minus'}`;
        el.textContent = amount > 0 ? `+${amount}` : `−${-amount}`;
        el.style.left = `${rect.left + rect.width / 2}px`;
        el.style.top = `${rect.top}px`;
        $('#fx').appendChild(el);
        setTimeout(() => el.remove(), Motion.enabled() ? FLOAT_MS : 600);
        Motion.pulse(target, { scale: 1.3, duration: 360 });
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
    }
}
