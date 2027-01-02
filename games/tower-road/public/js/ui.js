/**
 * 画面の流れ（タイトル・ゲーム・一時停止・結果）と、入力・描画のループ
 *
 * ルールは 30 分の 1 秒の「刻み」で進め、描画の速さ（requestAnimationFrame）には依存しない
 * 早送りは、同じ時間に進める刻みを 2 倍にするだけ（結果は変わらない）
 * 途中のゲームは、操作・波の区切り・一時停止・画面を離れたときに保存し、タイトルの「続きから」で戻る
 */

import {
    TPS, createGame, applyCommand, step, restore, isOver, towerAt, towerStats, upgradeCost, sellValue, waveSummary,
    TOWERS, TOWER_KINDS, ENEMIES, WAVE_COUNT, DIFFICULTIES, DIFFICULTY_LABELS
} from './game.js';
import { MAPS, mapById, isRoad, COLS, ROWS } from './maps.js';
import { WIDTH, HEIGHT, drawBoard, drawMini, drawTower, drawEnemy, ENEMY_RADIUS, SHOT_TICKS } from './render.js';
import { renderHelpPictures } from './help-pictures.js';
import { bestText, normalizeStats, recordGame } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { guardStart } from './safe-storage.js';
import { music, playSong } from './music.js';
import { sendResult } from './send-result.js';

const DT = 1 / TPS;
const MAX_STEPS = 12;
const MAX_LOG = 60;
const RESUME_SECONDS = 3;          // 止めたあと、動き出すまでの数え
const RESULT_DELAY_MS = 800;
const AUTOSAVE_TICKS = TPS * 3;    // 波の途中でも、ときどき保存する
const SELL_CONFIRM_MS = 3000;
const SHOT_SOUNDS = { rapid: ['pew', 140], splash: ['boom', 200], slow: ['frost', 600], far: ['twang', 180] };

const $ = (id) => document.getElementById(id);

export const normalizeSettings = (raw) => ({
    map: mapById(raw?.map).id,
    level: DIFFICULTIES.includes(raw?.level) ? raw.level : 'normal',
    speed: raw?.speed === 2 ? 2 : 1
});

// 敵や塔の小さな絵（ボタンや予告に使う）
function icon(draw, size = 24) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size * 2;
    canvas.style.width = canvas.style.height = `${size}px`;
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d');
    if (ctx) {
        ctx.scale(2, 2);
        draw(ctx, size);
    }
    return canvas;
}
const towerIcon = (kind, lv = 0, size = 30) => icon((ctx, s) => drawTower(ctx, kind, lv, s / 2, s / 2 - 1, s), size);
const enemyIcon = (type, size = 20) => icon((ctx, s) => drawEnemy(ctx, type, s / 2, s / 2 + 1, Math.min(ENEMY_RADIUS[type], s * 0.36)), size);

function el(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
}

export default class UI {
    constructor() {
        this.settings = normalizeSettings(load('settings'));
        this.stats = normalizeStats(load('stats'));
        this.state = null;
        this.select = null;
        this.paused = false;
        this.resumeLeft = 0;
        this.logLines = [];
        this.shots = [];
        this.acc = 0;
        this.last = 0;
        this.raf = 0;
        this.clock = 0;
        this.endedAt = 0;
        this.outcome = null;
        this.sellArmed = 0;
        this.builtAt = -Infinity;
        this.lastSounds = {};
        this.shown = {};
        this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.race = null;              // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null;       // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.canvas = $('board');
        this.ctx = this.canvas.getContext('2d');
        this.buildMapList();
        this.bind();
        this.applySettings();
    }

    // ---------- タイトル ----------

    buildMapList() {
        $('map-list').replaceChildren(...MAPS.map((map) => {
            const button = el('button', 'map-btn');
            button.type = 'button';
            button.dataset.map = map.id;
            button.setAttribute('role', 'radio');
            button.setAttribute('aria-label', map.name);
            const canvas = el('canvas');
            canvas.width = 96;
            canvas.height = 132;
            canvas.setAttribute('aria-hidden', 'true');
            drawMini(canvas, map.id);
            button.append(canvas);
            button.addEventListener('click', () => this.setSetting('map', map.id));
            return button;
        }));
    }

    applySettings() {
        const { map, level, speed } = this.settings;
        document.querySelectorAll('.map-btn').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.map === map)));
        document.querySelectorAll('.level-btn').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.level === level)));
        $('map-name').textContent = mapById(map).name;
        $('record').textContent = bestText(this.stats, map, level);
        $('speed').textContent = `×${speed}`;
        $('speed').setAttribute('aria-pressed', String(speed === 2));
    }

    setSetting(name, value) {
        this.settings = normalizeSettings({ ...this.settings, [name]: value });
        save('settings', this.settings);
        this.applySettings();
    }

    showScreen(name) {
        $('screen-title').hidden = name !== 'title';
        $('screen-game').hidden = name !== 'game';
    }

    savedGame() {
        return restore(load('save')?.state);
    }

    showTitle() {
        this.stopLoop();
        this.state = null;
        this.closeDialogs();
        this.showScreen('title');
        const saved = this.savedGame();
        $('resume').hidden = !saved;
        $('resume').textContent = saved ? `続きから（${mapById(saved.map).name}・${saved.wave + 1} 波）` : '続きから';
        $('start').className = `btn ${saved ? 'secondary' : 'primary'}`;
        this.applySettings();
        renderHelpPictures($('help'));
        playSong('plan');
    }

    // ---------- オンライン（同じシードで得点を競う） ----------

    beginOnline(state, race) {
        this.race = race;
        // 帯が出ると盤の場所が変わるので、大きさを合わせ直す
        if (!this.fieldObserver && globalThis.ResizeObserver) {
            this.fieldObserver = new ResizeObserver(() => { if (this.race) this.resize(); });
            this.fieldObserver.observe($('field'));
        }
        $('pause').hidden = true;
        this.enter(state);
    }

    endOnline() {
        this.race = null;
        $('pause').hidden = false;
        this.showTitle();
    }

    // ---------- ゲームの始まり・終わり ----------

    startGame(map = this.settings.map, level = this.settings.level) {
        saveResume('save', null);
        // startedAt は成績の id（乱数の種がないので、局を見分ける目印。途中の保存にも残る）
        this.enter({ ...createGame(map, level), startedAt: Date.now() });
        this.addLog(`${mapById(map).name}（${DIFFICULTY_LABELS[level]}）を始めた`);
    }

    continueGame() {
        const state = this.savedGame();
        if (!state) { this.showTitle(); return; }
        this.enter(state);
        if (state.phase === 'wave') this.resumeLeft = RESUME_SECONDS;
        this.addLog('続きから始めた');
    }

    enter(state) {
        this.state = state;
        this.select = null;
        this.paused = false;
        this.resumeLeft = 0;
        this.endedAt = 0;
        this.outcome = null;
        this.logLines = [];
        this.shots = [];
        this.shown = {};
        this.sellArmed = 0;
        this.lastSounds = {};
        this.closeDialogs();
        this.showScreen('game');
        this.refresh();
        this.resize();
        this.startLoop();
    }

    // 途中の保存（操作を1つでもした、終わっていないゲームだけ）
    persist() {
        // オンラインは、ひとりの途中の保存に残さない（対戦の記録は race が持つ）
        if (this.race) { this.race.save(); return; }
        const state = this.state;
        if (!state || isOver(state) || !state.log.length) return;
        saveResume('save', { state });
    }

    // 成績はほかのタブも同じ鍵に書くので、足す直前に読み直して、この1局の分だけを足す
    freshStats() {
        if (!this.unsaved) this.stats = normalizeStats(load('stats'));
        return this.stats;
    }

    // 書けなかった端末では、次からは読み直さずに、画面に持っている値へ足していく
    keepStats() {
        save('stats', this.stats);
        this.unsaved = JSON.stringify(load('stats')) !== JSON.stringify(this.stats);
    }

    record() {
        if (this.outcome) return;
        // オンラインは、ひとりの記録と結果の窓を使わない（順位は online.js が出す）
        if (this.race) {
            this.outcome = { best: false };
            this.select = null;
            this.updatePanel();
            this.toast('ほかの人を待っています');
            return;
        }
        this.freshStats();
        this.outcome = recordGame(this.stats, this.state);
        this.keepStats();
        sendResult(this.state);
        saveResume('save', null);
        this.select = null;
        this.updatePanel();
    }

    finish() {
        const state = this.state;
        const won = state.phase === 'won';
        music.play(won ? 'win' : 'lose');
        $('result-title').textContent = won ? '守りきった！' : '突破されました';
        $('result-mode').textContent = `${mapById(state.map).name}・${DIFFICULTY_LABELS[state.level]}`;
        $('result-main').textContent = won ? `残り体力 ${state.lives}` : `${state.wave} / ${WAVE_COUNT} 波`;
        const rows = [['守った波', `${state.wave} 波`], ['倒した敵', `${state.kills} 体`], ['通した敵', `${state.leaked} 体`], ['残った塔', `${state.towers.length} 本`]];
        $('result-list').replaceChildren(...rows.flatMap(([name, value]) => [el('dt', '', name), el('dd', '', value)]));
        $('result-best').textContent = `${this.outcome.best ? '新記録！ ' : ''}${bestText(this.stats, state.map, state.level)}`;
        this.openDialog($('result'));
    }

    // ---------- ループ ----------

    startLoop() {
        this.stopLoop();
        this.last = performance.now();
        this.acc = 0;
        const frame = (now) => {
            this.raf = requestAnimationFrame(frame);
            this.frame(now);
        };
        this.raf = requestAnimationFrame(frame);
    }

    stopLoop() {
        if (this.raf) cancelAnimationFrame(this.raf);
        this.raf = 0;
    }

    frame(now) {
        const state = this.state;
        if (!state) return;
        const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
        this.last = now;
        this.clock += dt * TPS;
        if (this.resumeLeft > 0) {
            const before = Math.ceil(this.resumeLeft);
            this.resumeLeft = Math.max(0, this.resumeLeft - dt);
            if (this.resumeLeft > 0 && Math.ceil(this.resumeLeft) !== before) music.play('select');
        } else if (state.phase === 'wave' && (!this.race || this.race.canPlay())) {
            this.acc += dt * this.settings.speed;
            let steps = 0;
            while (this.acc >= DT && steps < MAX_STEPS && state.phase === 'wave') {
                step(state, (event) => this.onEvent(event));
                if (state.tick % AUTOSAVE_TICKS === 0) this.persist();
                this.acc -= DT;
                steps++;
            }
            if (steps >= MAX_STEPS) this.acc = 0;
            if (steps) this.race?.changed();
        }
        this.render();
        this.updateHud();
        if (isOver(state)) {
            this.record();
            if (this.race) return;
            if (!this.endedAt) this.endedAt = now;
            else if (now - this.endedAt > RESULT_DELAY_MS) {
                this.stopLoop();
                this.finish();
            }
        }
    }

    // ---------- 描画・表示 ----------

    resize() {
        if ($('screen-game').hidden) return;
        const rect = $('field').getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const scale = Math.min(rect.width / WIDTH, rect.height / HEIGHT);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.canvas.style.width = `${Math.floor(WIDTH * scale)}px`;
        this.canvas.style.height = `${Math.floor(HEIGHT * scale)}px`;
        this.canvas.width = Math.floor(WIDTH * scale * dpr);
        this.canvas.height = Math.floor(HEIGHT * scale * dpr);
        this.render();
    }

    render() {
        const { ctx, state } = this;
        if (!ctx || !state) return;
        const k = this.canvas.width / WIDTH;
        ctx.setTransform(k, 0, 0, k, 0, 0);
        this.shots = this.shots.filter((shot) => this.clock - shot.born < SHOT_TICKS);
        drawBoard(ctx, state, {
            select: this.select,
            shots: this.shots,
            clock: this.clock,
            banner: this.resumeLeft > 0 ? String(Math.ceil(this.resumeLeft)) : '',
            reduce: this.reduceMotion.matches
        });
    }

    setText(id, value) {
        if (this.shown[id] === value) return false;
        this.shown[id] = value;
        $(id).textContent = value;
        return true;
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('lives', `♥ ${state.lives}`);
        this.setText('wave', `波 ${Math.min(WAVE_COUNT, state.wave + 1)}/${WAVE_COUNT}`);
        // お金が変わったら、押せるボタンも変わる（作り直すと、押している途中のボタンが消える）
        if (this.setText('gold', `● ${state.gold}`)) this.updateAffordable();
        playSong(state.phase === 'wave' ? 'battle' : 'plan');
    }

    // 画面の作り直し（操作・波の区切りのあと）
    refresh() {
        this.shown = {};
        this.updateHud();
        this.updatePanel();
        this.updateActions();
        this.render();
    }

    updateActions() {
        const state = this.state;
        if (!state) return;
        const busy = state.phase !== 'build';
        $('wave-start').disabled = busy;
        $('wave-start').textContent = state.phase === 'wave' ? '進行中' : '波を始める';
        const index = state.wave;
        const list = waveSummary(index).map(({ type, count }) => {
            const chip = el('span', 'chip');
            chip.append(enemyIcon(type), el('b', '', `×${count}`));
            chip.setAttribute('aria-label', `${ENEMIES[type].name} ${count} 体`);
            return chip;
        });
        $('preview').replaceChildren(el('span', 'preview-label', state.phase === 'wave' ? '今の波' : '次の波'), ...list);
    }

    updateAffordable() {
        for (const button of $('context').querySelectorAll('button[data-cost]')) button.disabled = this.state.gold < Number(button.dataset.cost);
    }

    updatePanel() {
        const state = this.state;
        if (!state) return;
        const context = $('context');
        const select = this.select;
        if (!select) {
            const notes = waveSummary(state.wave).map(({ type }) => `${ENEMIES[type].name}：${ENEMIES[type].note}`);
            const tip = el('p', 'tip');
            tip.append(el('span', '', state.towers.length ? '塔かあいた草地をタップ' : '草地をタップして塔を置きます'), el('small', '', notes.join('／')));
            context.replaceChildren(tip);
            return;
        }
        const tower = towerAt(state, select.x, select.y);
        if (!tower) {
            context.replaceChildren(...TOWER_KINDS.map((kind) => {
                const spec = TOWERS[kind];
                const armed = select.kind === kind;
                const button = el('button', `tool-btn${armed ? ' armed' : ''}`);
                button.type = 'button';
                button.dataset.cost = spec.cost;
                button.disabled = state.gold < spec.cost;
                button.setAttribute('aria-pressed', String(armed));
                button.setAttribute('aria-label', `${spec.name}（${spec.trait}）${spec.cost}。${armed ? 'もう一度押すと建てる' : '押すと届く広さを出す'}`);
                const body = el('span', 'tool-text');
                body.append(el('b', '', armed ? '建てる' : spec.trait), el('small', '', `● ${spec.cost}`));
                button.append(towerIcon(kind), body);
                button.addEventListener('click', () => this.pickTower(kind));
                return button;
            }));
            return;
        }
        const spec = TOWERS[tower.kind];
        const stats = towerStats(tower.kind, tower.lv);
        const info = el('div', 'tower-info');
        const power = tower.kind === 'slow' ? `足を ${Math.round((1 - stats.slow) * 100)}% 遅く` : `威力 ${stats.dmg}`;
        info.append(el('b', '', `${spec.name} ${tower.lv}段`), el('small', '', `${power}・届く ${stats.range}`));
        const cost = upgradeCost(tower);
        const up = el('button', 'tool-btn wide', cost === null ? '最高の段' : `強くする ● ${cost}`);
        up.type = 'button';
        if (cost !== null) up.dataset.cost = cost;
        up.disabled = cost === null || state.gold < cost;
        up.addEventListener('click', (event) => {
            if (this.justBuilt(event)) return;
            this.command({ type: 'upgrade', x: tower.x, y: tower.y });
        });
        const armed = this.sellArmed > performance.now();
        const sell = el('button', `tool-btn wide sell${armed ? ' armed' : ''}`, armed ? `売る？ ● ${sellValue(tower)}` : `売る ● ${sellValue(tower)}`);
        sell.type = 'button';
        sell.addEventListener('click', (event) => { if (!this.justBuilt(event)) this.sell(tower, event); });
        context.replaceChildren(info, up, sell);
    }

    pickTower(kind) {
        const select = this.select;
        if (!select || !this.playing()) return;
        if (select.kind !== kind) {
            this.select = { ...select, kind };
            music.play('select');
            this.updatePanel();
            this.render();
            return;
        }
        this.command({ type: 'build', x: select.x, y: select.y, kind });
    }

    // 建てた・強くした直後の2回目の押しは、同じ場所に出た「強くする」「売る」に当たるので捨てる（キーボードは detail が 0）
    justBuilt(event) {
        return event.detail > 0 && performance.now() - this.builtAt < 400;
    }

    sell(tower, event) {
        if (this.sellArmed > performance.now()) {
            // 素早い二度押しは、確かめたことにしない
            if (event?.detail > 0 && performance.now() - (this.sellArmed - SELL_CONFIRM_MS) < 400) return;
            this.sellArmed = 0;
            if (this.command({ type: 'sell', x: tower.x, y: tower.y })) {
                this.select = null;
                this.updatePanel();
                this.render();
            }
            return;
        }
        this.sellArmed = performance.now() + SELL_CONFIRM_MS;
        music.play('select');
        this.updatePanel();
        clearTimeout(this.sellTimer);
        this.sellTimer = setTimeout(() => this.updatePanel(), SELL_CONFIRM_MS + 50);
    }

    toast(value) {
        const node = $('toast');
        node.textContent = value;
        node.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => node.classList.remove('show'), 1800);
    }

    addLog(value) {
        this.logLines.push(value);
        if (this.logLines.length > MAX_LOG) this.logLines.shift();
    }

    throttled(name, gap, options) {
        const now = performance.now();
        if (now - (this.lastSounds[name] ?? 0) < gap) return;
        this.lastSounds[name] = now;
        music.play(name, options);
    }

    onEvent(event) {
        switch (event.type) {
            case 'wave':
                music.play('notify');
                this.addLog(`${event.wave} 波が来た`);
                break;
            case 'shot': {
                this.shots.push({ ...event, born: this.clock });
                const [name, gap] = SHOT_SOUNDS[event.kind];
                this.throttled(name, gap);
                break;
            }
            case 'kill':
                this.throttled('down', 90);
                break;
            case 'leak':
                this.throttled('error', 300);
                this.addLog(`${ENEMIES[event.enemy].name}に通られた`);
                break;
            case 'clear':
                music.play('gain');
                this.toast(`${event.wave} 波を守った！ ● +${event.bonus}`);
                this.addLog(`${event.wave} 波を守った（+${event.bonus}）`);
                this.persist();
                this.updatePanel();
                this.updateActions();
                break;
            case 'won':
                this.addLog('全部の波を守りきった');
                this.updateActions();
                break;
            case 'lost':
                this.addLog('体力がなくなった');
                this.updateActions();
                break;
            default:
        }
    }

    // ---------- 入力 ----------

    playing() {
        return Boolean(this.state) && !isOver(this.state) && !$('screen-game').hidden && !this.paused && !document.querySelector('dialog[open]')
            && (!this.race || this.race.canPlay());
    }

    command(command) {
        if (!this.playing()) return false;
        if (!applyCommand(this.state, command, (event) => this.onEvent(event))) {
            music.play('error');
            this.toast(this.state.lastError);
            return false;
        }
        const { type, x, y } = command;
        if (type === 'build') {
            this.builtAt = performance.now();
            music.play('place');
            this.addLog(`${TOWERS[command.kind].name}を建てた`);
        } else if (type === 'upgrade') {
            this.builtAt = performance.now();
            music.play('gain');
            this.addLog(`${TOWERS[towerAt(this.state, x, y).kind].name}を強くした`);
        } else if (type === 'sell') {
            music.play('pay');
            this.addLog('塔を売った');
        }
        this.persist();
        this.race?.changed();
        this.refresh();
        return true;
    }

    onBoardTap(event) {
        if (!this.playing() || event.button > 0) return;
        const rect = this.canvas.getBoundingClientRect();
        const x = Math.floor(((event.clientX - rect.left) / rect.width) * COLS);
        const y = Math.floor(((event.clientY - rect.top) / rect.height) * ROWS);
        if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return;
        event.preventDefault();
        this.sellArmed = 0;
        const same = this.select && this.select.x === x && this.select.y === y;
        if (same || (isRoad(this.state.map, x, y) && !towerAt(this.state, x, y))) {
            this.select = null;
        } else {
            // 塔の種類を選んでいたら、場所を変えても下見を続ける
            const kind = this.select && !towerAt(this.state, this.select.x, this.select.y) ? this.select.kind : undefined;
            this.select = { x, y, kind };
            music.play('select');
        }
        this.updatePanel();
        this.render();
    }

    // ---------- 一時停止・ダイアログ ----------

    // 止める（ダイアログは出さない）
    holdGame() {
        // オンラインは止められない
        if (this.race) {
            this.race.save();
            return false;
        }
        if (!this.state || this.paused || $('screen-game').hidden || isOver(this.state)) return false;
        this.paused = true;
        this.stopLoop();
        this.persist();
        return true;
    }

    pause(note = '') {
        if (this.holdGame()) this.openMenu(note);
    }

    resume() {
        if (!this.state || !this.paused) return;
        this.paused = false;
        if (this.state.phase === 'wave') {
            this.resumeLeft = RESUME_SECONDS;
            music.play('select');
        }
        this.startLoop();
    }

    openMenu(note = '') {
        $('pause-note').textContent = note;
        $('log').replaceChildren(...[...this.logLines].reverse().map((line) => el('li', '', line)));
        this.openDialog($('menu-dialog'));
    }

    openDialog(dialog) {
        if (dialog.open) return;
        try { dialog.showModal(); } catch { dialog.setAttribute('open', ''); }
        dialog.querySelector('h2')?.focus();
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    }

    bind() {
        this.canvas.addEventListener('pointerdown', (e) => this.onBoardTap(e));
        $('field').addEventListener('contextmenu', (e) => e.preventDefault());
        window.addEventListener('resize', () => this.resize());
        window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));

        // 波の途中だけ、離れたら止める（準備の間は、もともと止まっている）
        const away = () => {
            if (this.state?.phase === 'wave') this.pause('画面を離れたので、一時停止しました');
            else this.persist();
        };
        document.addEventListener('visibilitychange', () => { if (document.hidden) away(); });
        window.addEventListener('blur', away);
        window.addEventListener('pagehide', () => this.persist());

        document.querySelectorAll('.level-btn').forEach((b) => b.addEventListener('click', () => this.setSetting('level', b.dataset.level)));
        guardStart($('start'), () => (this.savedGame() ? {} : null), () => this.startGame());
        $('resume').addEventListener('click', () => this.continueGame());
        $('again').addEventListener('click', () => {
            const { map, level } = this.state;
            $('result').close();
            this.startGame(map, level);
        });
        $('result-home').addEventListener('click', () => this.showTitle());
        // 結果の窓は Esc や「戻る」で閉じない（開き直すボタンがない）
        $('result').addEventListener('cancel', (e) => e.preventDefault());
        $('wave-start').addEventListener('click', () => this.command({ type: 'start' }));
        $('speed').addEventListener('click', () => { this.setSetting('speed', this.settings.speed === 2 ? 1 : 2); music.play('select'); });
        $('pause').addEventListener('click', () => this.pause());
        $('resume-game').addEventListener('click', () => $('menu-dialog').close());
        $('new-game').addEventListener('click', () => { this.menuAction = 'new'; $('menu-dialog').close(); });
        $('menu-dialog').addEventListener('close', () => {
            const action = this.menuAction;
            this.menuAction = null;
            if ($('screen-game').hidden) return;
            if (action === 'new') this.startGame(this.state.map, this.state.level);
            else this.resume();
        });
        $('home').addEventListener('click', () => {
            if (this.race && this.onlineLeave) { this.onlineLeave(); return; }
            this.persist();
            this.showTitle();
        });

        const openHelp = () => this.openDialog($('help'));
        $('open-help-title').addEventListener('click', openHelp);
        $('open-help-game').addEventListener('click', () => { this.holdGame(); openHelp(); });
        $('help').addEventListener('click', (e) => { if (e.target.closest('.close')) $('help').close(); });
        $('help').addEventListener('close', () => {
            if ($('screen-game').hidden || !this.paused) return;
            // 準備の間は、もともと止まっているので、そのまま戻る
            if (this.state.phase === 'wave') this.openMenu();
            else this.resume();
        });
    }
}
