/**
 * 画面（タイトル・ゲーム・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 */

import { MIN_PLAYERS, MAX_PLAYERS, ANIMALS, ANIMAL_NAMES, TRACK, TILE_VALUES, ranking } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, animalIcon, coinIcon, signed, newsOf } from './art.js';
import { reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'animal-derby';
const SETTINGS_KEY = 'animal-derby.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4', 'CPU5'];
// 再生の間（ミリ秒）
const STEP_MS = { roll: 900, bet: 550, final: 550, trap: 650, legEnd: 3200 };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    const fallback = { count: 4, level: 'normal' };
    try {
        const saved = loadJson(key, {});
        return {
            count: Number.isInteger(saved.count) && saved.count >= MIN_PLAYERS && saved.count <= MAX_PLAYERS ? saved.count : fallback.count,
            level: normalizeLevel(saved.level)
        };
    } catch {
        return fallback;
    }
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.lastSeq = 0;
        this.picked = null;     // 決める前に選んだ手（札・板）
        this.trapMode = false;  // 板を置くマスを選んでいる
        this.side = 1;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'どうぶつダービー',
            game: 'animal-derby',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1000,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [cpuLevelSetting()],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        $('#symbols').innerHTML = symbolsSvg();
        this.bindStatic();
        $('#title-art').innerHTML = `<div class="title-stack">${[1, 2, 3].map(a => animalIcon(a)).join('')}</div>
            <div class="title-stack second">${[4, 0].map(a => animalIcon(a)).join('')}</div>`;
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
                }
            });
        } catch (error) {
            // 保存が壊れていたら消して、タイトルに戻る
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        clearTimeout(this.timer);
        this.timer = null;
        this.controller = controller;
        this.hint = null;
        this.picked = null;
        this.trapMode = false;
        this.queue = [];
        this.view = this.controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は再生しない
        this.display = this.fromView(this.view);
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.afterIdle();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: {}, level });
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
        clearTimeout(this.timer);
        this.timer = null;
        ['#result', '#log', '#final'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#count-down').addEventListener('click', () => this.changeSetting({ count: this.settings.count - 1 }));
        $('#count-up').addEventListener('click', () => this.changeSetting({ count: this.settings.count + 1 }));
        $('#level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (button) this.changeSetting({ level: button.dataset.level });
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
            $('#result').close();
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        // 結果の窓は、閉じても（盤を見る・Esc・戻る）、操作の欄から開き直せる
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result').addEventListener('close', () => {
            const view = this.view;
            if ($('#result').open || !view || view.phase !== 'end') return;
            this.lookedAt = this.controller;
            this.renderEndActions();
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#hint').addEventListener('click', () => this.showHint());
        $('#open-log').addEventListener('click', () => this.showLog());
        $('#tiles').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-animal]');
            if (!button || button.disabled || !this.canAct()) return;
            music.play('select');
            this.trapMode = false;
            this.picked = { type: 'bet', animal: Number(button.dataset.animal) };
            this.renderMine();
        });
        $('#table').addEventListener('click', (event) => {
            const cell = event.target.closest('[data-space]');
            if (!cell || !this.trapMode || !this.canAct()) return;
            const space = Number(cell.dataset.space);
            if (!this.view.options.spaces.includes(space)) return;
            music.play('select');
            this.picked = { type: 'trap', space };
            this.renderMine();
        });
        $('#final-list').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-kind]');
            if (!button || button.disabled || !this.canAct()) return;
            $('#final').close();
            this.controller?.send({ type: 'final', animal: Number(button.dataset.animal), kind: button.dataset.kind });
        });
        $('#actions').addEventListener('click', (event) => {
            const end = event.target.closest('[data-end]')?.dataset.end;
            if (end === 'result') return $('#result').showModal();
            if (end === 'again') return $('#again').click();
            const button = event.target.closest('button[data-act]');
            if (button && !button.disabled && this.canAct()) this.act(button.dataset.act);
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    changeSetting(change) {
        const next = { ...this.settings, ...change };
        next.count = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, next.count));
        this.settings = next;
        saveJson(SETTINGS_KEY, next);
        this.renderSetup();
    }

    renderSetup() {
        $('#count-value').textContent = `${this.settings.count}人`;
        $('#count-down').disabled = this.settings.count <= MIN_PLAYERS;
        $('#count-up').disabled = this.settings.count >= MAX_PLAYERS;
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) =>
            `<button data-level="${key}" role="radio" aria-checked="${key === this.settings.level}" class="${key === this.settings.level ? 'on' : ''}">${label}</button>`).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null;
    }

    canAct() {
        return !!this.view?.options && this.idle();
    }

    act(act) {
        if (act === 'roll') return this.controller?.send({ type: 'roll' });
        if (act === 'final') {
            this.renderFinal();
            return $('#final').showModal();
        }
        if (act === 'trap') {
            this.trapMode = true;
            this.picked = null;
        } else if (act === 'cancel') {
            this.trapMode = false;
            this.picked = null;
        } else if (act === 'side') {
            this.side = -this.side;
        } else if (act === 'ok' && this.picked) {
            const command = this.picked.type === 'trap' ? { ...this.picked, side: this.side } : this.picked;
            this.picked = null;
            this.trapMode = false;
            return this.controller?.send(command);
        }
        this.renderMine();
    }

    renderMine() {
        this.renderTable();
        this.renderTiles();
        this.renderActions();
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 時間切れなどで番が移ったら、押せなくなった「最後の賭け」の窓は閉じる
        if (!this.view.options && $('#final').open) $('#final').close();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.queue.push(...fresh);
        if (this.timer === null) this.pump();
    }

    // イベントを1つ再生し、間を置いて次へ。なくなったらビューにそろえる
    pump() {
        this.timer = null;
        if (!this.controller) return;
        if (this.queue.length === 0) {
            this.display = this.fromView(this.view);
            this.render();
            this.afterIdle();
            return;
        }
        const event = this.queue.shift();
        this.timer = 0; // 次があるあいだは、操作を受け付けない
        const wait = this.step(event);
        Motion.read(wait);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    fromView(view) {
        return { ...structuredClone(view), summary: null };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す
    step(event) {
        this.playSound(event);
        const news = newsOf(event, this.view.you, this.view.players);
        if (news) this.toast(news);
        const next = { ...structuredClone(event.state), you: this.view.you, history: this.display.history, summary: null };
        this.picked = null;
        this.trapMode = false;
        switch (event.type) {
        case 'roll': {
            const before = this.animalRects();
            this.display = next;
            this.render();
            this.slide(before);
            return STEP_MS.roll;
        }
        case 'legEnd':
            this.display = { ...next, history: [...this.display.history.filter(h => h.leg !== event.entry.leg), event.entry], summary: event.entry };
            this.render();
            return STEP_MS.legEnd;
        case 'end':
            // 区間の精算を見せたあと、道を出して結果へ
            this.display = { ...next, history: this.view.history };
            this.render();
            return 900;
        default:
            this.display = next;
            this.render();
            return STEP_MS[event.type] ?? 0;
        }
    }

    animalRects() {
        return new Map([...document.querySelectorAll('#table .lane .animal')].map(el => [el.dataset.a, el.getBoundingClientRect()]));
    }

    // 動いた頭を、前の場所から滑らせる
    slide(before) {
        if (reducedMotion()) return;
        document.querySelectorAll('#table .lane .animal').forEach(el => {
            const from = before.get(el.dataset.a);
            if (!from) return;
            const to = el.getBoundingClientRect();
            const dx = from.left - to.left;
            const dy = from.top - to.top;
            if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
            const animation = el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: `translate(${dx / 2}px, ${dy / 2 - 18}px)` }, { transform: 'none' }],
                { duration: Motion.ms(560), easing: 'ease-in-out' });
            Motion.track(animation, Motion.ms(560));
        });
    }

    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'roll':
            music.play('dice');
            if (event.trap?.owner === you) music.play('gain', { delay: 0.3 });
            return;
        case 'bet':
        case 'final':
        case 'trap':
            return music.play(event.seat === you ? 'place' : 'notify');
        case 'legEnd':
            return music.play((event.entry.players[you]?.change ?? 0) > 0 ? 'gain' : 'notify');
        case 'end':
            return music.play(this.view.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- 記録と精算の内訳 ----

    showLog() {
        if (!this.view) return;
        this.renderLog();
        $('#log').showModal();
        const list = $('#log-list');
        list.scrollTop = list.scrollHeight;
    }

    renderLog() {
        $('#log-table').innerHTML = this.breakdownHtml(this.display?.history ?? []);
        $('#log-list').innerHTML = (this.view?.logs ?? []).map(text => `<li>${escapeHtml(text)}</li>`).join('');
    }

    // 区間ごとの増え減り。終わったあとは、最後の賭けの列と合計も出す
    breakdownHtml(history) {
        if (history.length === 0) return '';
        const final = this.view.finalResults;
        const players = this.view.players;
        const finalOf = (seat) => final.bets.filter(b => b.seat === seat).reduce((s, b) => s + b.moved, 0);
        return `<table class="breakdown"><thead><tr><th>区間</th>${history.map(h => `<th>${h.leg}</th>`).join('')}${final ? '<th>最後</th><th>計</th>' : ''}</tr></thead>
            <tbody>${players.map(p => `<tr class="${p.id === this.view.you ? 'mine' : ''}"><th>${escapeHtml(p.name)}</th>${history.map(h => `<td>${signed(h.players[p.id].change)}</td>`).join('')}
            ${final ? `<td>${signed(finalOf(p.id))}</td><td><b>${p.coins}</b></td>` : ''}</tr>`).join('')}</tbody></table>`;
    }

    // ---- ヒント ----

    showHint() {
        if (this.controller?.isOnline || !this.canAct()) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        const name = ANIMAL_NAMES[command.animal];
        const text = {
            roll: 'ダイスを引く',
            bet: `${name}の札を取る`,
            final: `${name}の${command.kind === 'win' ? '1位' : '最下位'}に賭ける`,
            trap: `${command.space}マス目に +1 の板を置く`
        }[command.type];
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'trap') this.side = command.side; // 勧めた向きで置けるようにする
        this.markHint();
        this.toast(`おすすめ：${text}`);
    }

    markHint() {
        const hint = this.hint;
        const can = this.canAct();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        if (!hint || this.controller?.isOnline || !can || hint.at !== this.controller?.game.commands.length) return;
        const c = hint.command;
        const selector = c.type === 'bet' ? `#tiles [data-animal="${c.animal}"]`
            : c.type === 'trap' && this.trapMode ? `#table [data-space="${c.space}"]` : `#actions [data-act="${c.type}"]`;
        $(selector)?.classList.add('recommended');
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderPlayers();
        this.renderTable();
        this.renderDice();
        this.renderTiles();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#phase-info').innerHTML = d.phase === 'end' ? '結果' : `区間<b>${d.leg}</b>`;
    }

    renderPlayers() {
        const d = this.display;
        const el = $('#players');
        el.style.setProperty('--cols', d.players.length === 4 ? 2 : Math.min(3, d.players.length));
        el.innerHTML = d.players.map(p => `<div class="player ${d.turn === p.id ? 'active' : ''} ${p.id === this.view.you ? 'mine' : ''}" data-player="${p.id}">
                <div class="p-head"><span class="p-name">${escapeHtml(p.name)}</span><span class="p-coins">${coinIcon()}<b>${p.coins}</b></span></div>
                <div class="p-tiles">${p.tiles.map(t => `<span class="mini-tile">${animalIcon(t.animal)}${t.value}</span>`).join('')}</div>
            </div>`).join('');
    }

    renderTable() {
        const d = this.display;
        const el = $('#table');
        if (d.summary) {
            const h = d.summary;
            el.innerHTML = `<div class="summary"><h3>区間${h.leg}の精算</h3>
                <p>1位${animalIcon(h.order[0])}　2位${animalIcon(h.order[1])}</p>
                <ul>${h.players.map(row => {
        const tiles = row.tiles.reduce((s, t) => s + t.gain, 0);
        return `<li><span class="p-name">${escapeHtml(d.players[row.seat].name)}</span>
                    <span class="detail">ダイス${signed(row.roll)} 板${signed(row.trap)} 札${signed(tiles)}</span><b>${signed(row.change)}</b></li>`;
    }).join('')}</ul></div>`;
            return;
        }
        const spaces = this.trapMode && this.canAct() ? this.view.options.spaces : [];
        const cell = (space) => {
            const trap = d.traps[space];
            const picked = this.picked?.type === 'trap' && this.picked.space === space;
            // 選んでいるマスは、置く向きを先に見せる（自分の板の向きを変えるときも）
            const mark = picked ? `<span class="trap own ${this.side < 0 ? 'minus' : ''}">${this.side > 0 ? '+1' : '−1'}</span>`
                : trap ? `<span class="trap ${trap.side < 0 ? 'minus' : ''} ${trap.owner === this.view.you ? 'own' : ''}" title="${escapeHtml(d.players[trap.owner].name)}の板">${trap.side > 0 ? '+1' : '−1'}</span>`
                : `<span class="space-no">${space}</span>`;
            return `<div class="space ${spaces.includes(space) ? 'open' : ''} ${picked ? 'picked' : ''}" data-space="${space}">
                <div class="stack">${d.track[space].map(a => animalIcon(a)).join('')}</div>${mark}</div>`;
        };
        const goal = d.track.slice(TRACK + 1).flat();
        const half = TRACK / 2;
        el.innerHTML = `<div class="lane">${Array.from({ length: half }, (_, i) => cell(i + 1)).join('')}<div class="space arrow" aria-hidden="true">↵</div></div>
            <div class="lane">${Array.from({ length: half }, (_, i) => cell(half + i + 1)).join('')}<div class="space goal" aria-label="ゴール"><div class="stack">${goal.map(a => animalIcon(a)).join('')}</div><span class="space-no">ゴール</span></div></div>`;
    }

    renderDice() {
        const d = this.display;
        const dice = ANIMALS.map((_, i) => {
            const r = d.rolled[i];
            return r ? `<span class="die">${animalIcon(r.animal)}<b>${r.value}</b></span>` : '<span class="die empty">?</span>';
        }).join('');
        $('#dice').innerHTML = `<span class="dice-row" aria-label="この区間で引いたダイス">${dice}</span>
            <span class="rank" aria-label="今の順位（左が1位）">${ranking(d.track).map(a => animalIcon(a)).join('')}</span>`;
    }

    renderTiles() {
        const d = this.display;
        const can = this.canAct();
        $('#tiles').innerHTML = ANIMALS.map((_, animal) => {
            const value = TILE_VALUES[d.taken[animal]];
            const picked = this.picked?.type === 'bet' && this.picked.animal === animal;
            return `<button type="button" class="tile ${picked ? 'picked' : ''}" data-animal="${animal}" ${can && value !== undefined ? '' : 'disabled'}
                aria-label="${ANIMAL_NAMES[animal]}の札 ${value ?? 'なし'}">${animalIcon(animal, { label: false })}<b>${value ?? '–'}</b></button>`;
        }).join('');
    }

    renderFinal() {
        const mine = this.view.myFinals;
        $('#final-list').innerHTML = ANIMALS.map((_, animal) => {
            const used = mine.find(f => f.animal === animal);
            return `<li>${animalIcon(animal)}<span class="f-name">${ANIMAL_NAMES[animal]}</span>${used
                ? `<span class="f-used">${used.kind === 'win' ? '1位' : '最下位'}に賭けました</span>`
                : ['win', 'lose'].map(kind => `<button type="button" class="btn small ${kind === 'win' ? 'primary' : 'secondary'}" data-animal="${animal}" data-kind="${kind}">${kind === 'win' ? '1位' : '最下位'}</button>`).join('')}</li>`;
        }).join('');
        $('#final-note').textContent = `今の枚数：1位に${this.view.finals.win.length}枚・最下位に${this.view.finals.lose.length}枚。当てた人は置いた順に 8・5・3・2・1・1、外すと −1`;
    }

    // 終局して結果の窓を閉じたあと（盤を見る）は、操作の欄に「結果」と「もう一度」を出す。出したら true
    renderEndActions() {
        const view = this.view;
        if (!view || view.phase !== 'end') {
            this.lookedAt = null;
            return false;
        }
        if (!this.lookedAt || this.lookedAt !== this.controller) return false;
        const again = view.you === null ? '' : '<button type="button" class="btn primary small" data-end="again">もう一度</button>';
        $('#actions').innerHTML = `<span class="end-actions"><button type="button" class="btn secondary small" data-end="result">結果</button>${again}</span>`;
        return true;
    }

    renderActions() {
        if (this.renderEndActions()) return;
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        let html = '';
        const cancel = '<button type="button" class="btn secondary" data-act="cancel">やめる</button>';
        if (this.canAct() && this.trapMode) {
            html = `${cancel}<button type="button" class="btn pass" data-act="side">${this.side > 0 ? '+1' : '−1'}<span class="sub">向きを変える</span></button>
                <button type="button" class="btn primary" data-act="ok" ${this.picked ? '' : 'disabled'}>置く<span class="sub">${this.picked ? `${this.picked.space}マス目` : 'マスを選ぶ'}</span></button>`;
        } else if (this.canAct() && this.picked) {
            html = `${cancel}<button type="button" class="btn primary" data-act="ok">札を取る<span class="sub">${ANIMAL_NAMES[this.picked.animal]}の ${TILE_VALUES[d.taken[this.picked.animal]]}</span></button>`;
        } else if (this.canAct()) {
            html = `<button type="button" class="btn primary" data-act="roll">ダイス<span class="sub">引くと1コイン</span></button>
                <button type="button" class="btn secondary" data-act="final">最後の賭け<span class="sub">1位${d.finals.win.length}・最下位${d.finals.lose.length}</span></button>
                <button type="button" class="btn pass" data-act="trap" ${view.options.spaces.length ? '' : 'disabled'}>板を置く<span class="sub">+1 か −1</span></button>`;
        } else if (this.idle() && view.phase !== 'end') {
            html = `<span class="act-label muted">${escapeHtml(view.players[view.turn].name)}の番</span>`;
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- 結果 ----

    afterIdle() {
        const view = this.view;
        this.render();
        if ($('#log').open) this.renderLog();
        const canAct = this.canAct();
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.1 });
        this.couldAct = canAct;
        if (view.phase === 'end' && !$('#result').open) this.showResult();
    }

    // ローカル対戦の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する（id はシードから作り、2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        this.recordLocalResult(this.view);
        const view = this.view;
        if (!view || view.phase !== 'end' || $('#result').open) return;
        const name = (seat) => view.players[seat].name;
        const ranked = [...view.results].sort((a, b) => b.score - a.score);
        const won = view.winners.includes(view.you);
        $('#result-title').textContent = view.winners.length > 1
            ? (won ? 'あなたも同点の1位' : '同点の1位')
            : (won ? 'あなたの勝ち' : `${name(view.winners[0])}の勝ち`);
        $('#result-list').innerHTML = ranked.map(r => `<li class="${view.winners.includes(r.seat) ? 'winner' : ''} ${r.seat === view.you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(name(r.seat))}</span><b class="r-score">${coinIcon()}${r.score}</b></li>`).join('');
        const final = view.finalResults;
        const bets = final.bets.map(b => `<li><span class="r-name">${escapeHtml(name(b.seat))}</span>
            <span class="f-bet">${b.kind === 'win' ? '1位' : '最下位'}に${animalIcon(b.animal)}</span><b>${signed(b.gain)}</b></li>`).join('');
        $('#result-table').innerHTML = `${this.breakdownHtml(view.history)}
            <p class="note">ゴール：1位${animalIcon(final.winner)}　最下位${animalIcon(final.loser)}</p><ul class="bet-list">${bets}</ul>`;
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
    }
}
