/**
 * 画面の流れ（タイトル・冒険・持ち物・一時停止・結果）と、指の操作
 *
 * 行きたいマスを押すと1手ずつ歩く。敵が見えたら止まる。下の十字のボタンは1手ずつ
 * 1手ごとに保存し、倒れるか宝を取ったら保存を消す
 */

import {
    applyCommand, createGame, restore, planPath, visibleEnemies, visibleSet, idx, isFloor, enemyAt, onStairs,
    attackOf, defenseOf, nextXp, nameOf, ITEMS, GEAR, FLOORS, BAG_SIZE, LEAP_RANGE
} from './game.js';
import { drawBoard, drawMinimap, drawArt } from './render.js';
import { renderHelpPictures } from './help-pictures.js';
import { createSeed } from './random.js';
import { bestText, normalizeStats, recordGame } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { guardStart } from './safe-storage.js';
import { music, playSong } from './music.js';
import { sendResult } from './send-result.js';

const WALK_MS = 110;
const RESULT_DELAY_MS = 700;
const COLS = 9;          // 横に見せるマスの数の目安

const $ = (id) => document.getElementById(id);

export default class UI {
    constructor() {
        this.stats = normalizeStats(load('stats'));
        this.state = null;
        this.walk = null;       // 歩いている途中の行き先
        this.walkTimer = 0;
        this.aimSlot = -1;      // 跳びの羽の行き先を選んでいる
        this.flash = [];
        this.view = { width: 0, height: 0, cell: 40 };
        this.origin = null;
        this.race = null;              // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null;       // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.canvas = $('board');
        this.ctx = this.canvas.getContext('2d');
        this.bind();
    }

    // ---------- タイトル ----------

    showScreen(name) {
        $('screen-title').hidden = name !== 'title';
        $('screen-game').hidden = name !== 'game';
    }

    savedGame() {
        return restore(load('save'));
    }

    showTitle() {
        this.stopWalk();
        this.state = null;
        this.closeDialogs();
        this.showScreen('title');
        const saved = this.savedGame();
        $('resume').hidden = !saved;
        $('resume').textContent = saved ? `続きから（地下 ${saved.floor} 階・Lv ${saved.player.lv}）` : '続きから';
        $('start').className = `btn ${saved ? 'secondary' : 'primary'}`;
        $('record').textContent = bestText(this.stats);
        this.drawTitleArt();
        renderHelpPictures($('help'));
        playSong('cave');
    }

    drawTitleArt() {
        const canvas = $('title-art');
        const cell = 34;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const rows = ['#######', '#.....#', '#.....#', '#######'];
        canvas.width = cell * 7 * ratio;
        canvas.height = cell * 4 * ratio;
        canvas.style.width = `${cell * 7}px`;
        canvas.style.height = `${cell * 4}px`;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.scale(ratio, ratio);
        rows.forEach((row, y) => [...row].forEach((ch, x) => {
            ctx.fillStyle = ch === '#' ? '#4a4462' : '#2a2740';
            ctx.fillRect(x * cell, y * cell, cell, cell);
        }));
        [['hero', 1, 2], ['rat', 3, 2], ['bat', 3, 1], ['stairs', 5, 1], ['heal', 5, 2]].forEach(([name, x, y]) => drawArt(ctx, name, x * cell, y * cell, cell));
    }

    // ---------- オンライン（同じシードで得点を競う） ----------

    beginOnline(state, race) {
        this.race = race;
        // 帯が出ると盤の場所が変わるので、大きさを合わせ直す
        if (!this.fieldObserver && globalThis.ResizeObserver) {
            this.fieldObserver = new ResizeObserver(() => { if (this.race) this.resize(); });
            this.fieldObserver.observe($('field'));
        }
        $('open-menu').hidden = true;
        this.enter(state);
    }

    endOnline() {
        this.race = null;
        $('open-menu').hidden = false;
        this.showTitle();
    }

    // ---------- 始まりと終わり ----------

    startGame() {
        const state = createGame(createSeed());
        state.log.push('地下 1 階に下りた。底の宝をめざそう');
        this.enter(state);
        this.persist();
    }

    continueGame() {
        const state = this.savedGame();
        if (!state) { this.showTitle(); return; }
        this.enter(state);
    }

    enter(state) {
        this.stopWalk();
        this.state = state;
        this.aimSlot = -1;
        this.flash = [];
        this.closeDialogs();
        this.showScreen('game');
        this.resize();
        this.update();
    }

    persist() {
        // オンラインは、ひとりの途中の保存に残さない（対戦の記録は race が持つ）
        if (this.race) return;
        if (this.state?.phase === 'play') saveResume('save', this.state);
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

    finish() {
        const state = this.state;
        this.freshStats();
        const { best } = recordGame(this.stats, state);
        this.keepStats();
        sendResult(state);
        saveResume('save', null);
        this.stopWalk();
        const clear = state.phase === 'clear';
        music.play(clear ? 'win' : 'lose');
        setTimeout(() => {
            if (this.state !== state) return;
            $('result-title').textContent = clear ? '宝を手に入れた！' : '力尽きた';
            $('result-main').textContent = `地下 ${state.floor} 階`;
            const rows = [['レベル', `${state.player.lv}`], ['手数', `${state.turn} 手`]];
            if (!clear) rows.push(['倒れた相手', nameOf(state.cause)]);
            $('result-list').innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
            $('result-best').textContent = `${best ? '新記録！ ' : ''}${bestText(this.stats)}`;
            this.openDialog($('result'));
        }, RESULT_DELAY_MS);
    }

    // ---------- 1手 ----------

    act(command) {
        const state = this.state;
        if (!state || state.phase !== 'play' || (this.race && !this.race.canPlay())) return false;
        const { ok, events } = applyCommand(state, command);
        this.flash = [];
        for (const event of events) this.onEvent(event);
        if (!ok) {
            const last = events.at(-1)?.text;
            if (last) this.toast(last);
            return false;
        }
        if (state.phase === 'play') this.persist();
        this.update();
        this.race?.changed();
        // オンラインは、ひとりの記録と結果の窓を使わない（順位は online.js が出す）
        if (state.phase !== 'play') {
            if (this.race) this.toast('ほかの人を待っています');
            else this.finish();
        }
        return true;
    }

    onEvent(event) {
        switch (event.type) {
            case 'hit': this.flash.push({ ...event, hurt: false }); music.play('place'); break;
            case 'hurt': this.flash.push({ ...event, hurt: true }); music.play('thud'); break;
            case 'breath': this.flash.push(event); break;
            case 'pickup': music.play('gain', { delay: 0.08 }); break;
            case 'kill': music.play('capture', { delay: 0.08 }); break;
            case 'level': music.play('gain', { delay: 0.25 }); this.toast(event.text); break;
            case 'descend': music.play('notify'); this.toast(event.text); break;
            case 'use': music.play('turn'); break;
            default:
        }
    }

    // ---------- 歩く ----------

    stopWalk() {
        clearTimeout(this.walkTimer);
        this.walkTimer = 0;
        this.walk = null;
    }

    walkTo(target) {
        const path = planPath(this.state, target);
        if (!path?.length) {
            if (path === null) this.toast('まだ知らない所か、壁です');
            return;
        }
        this.walk = target;
        this.walkStep();
    }

    walkStep() {
        const state = this.state;
        const path = state && this.walk ? planPath(state, this.walk) : null;
        if (!path?.length) { this.stopWalk(); this.render(); return; }
        const [next] = path;
        const p = state.player;
        const before = { hp: p.hp, floor: state.floor, bag: state.bag.length, weapon: p.weapon, shield: p.shield };
        // 敵が見えたら、そこで止まる（もう一度押せば1歩ずつ進める）
        const moved = this.act({ type: 'step', dx: next.x - p.x, dy: next.y - p.y });
        const stop = !moved || path.length === 1 || state.phase !== 'play' || visibleEnemies(state).length > 0 || p.hp < before.hp
            || state.floor !== before.floor || state.bag.length !== before.bag || p.weapon !== before.weapon || p.shield !== before.shield || onStairs(state);
        if (stop) { this.stopWalk(); this.render(); return; }
        this.walkTimer = setTimeout(() => this.walkStep(), WALK_MS);
    }

    onTap(event) {
        const state = this.state;
        if (!state || !this.origin || state.phase !== 'play') return;
        if (this.walk) { this.stopWalk(); this.render(); return; }
        const rect = this.canvas.getBoundingClientRect();
        const x = Math.floor((event.clientX - rect.left - this.origin.ox) / this.origin.cell);
        const y = Math.floor((event.clientY - rect.top - this.origin.oy) / this.origin.cell);
        if (this.aimSlot >= 0) {
            const slot = this.aimSlot;
            this.aimSlot = -1;
            if (!this.act({ type: 'use', slot, x, y })) { this.toast('そこへは跳べません'); this.render(); }
            return;
        }
        const p = state.player;
        const distance = Math.abs(x - p.x) + Math.abs(y - p.y);
        if (distance === 0) { this.act({ type: 'wait' }); return; }
        if (distance === 1 && (enemyAt(state, x, y) || isFloor(state, x, y))) {
            this.act({ type: 'step', dx: x - p.x, dy: y - p.y });
            return;
        }
        if (x < 0 || y < 0) return;
        this.walkTo({ x, y });
    }

    // ---------- 表示 ----------

    resize() {
        if ($('screen-game').hidden) return;
        const rect = $('field').getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const width = Math.floor(rect.width);
        const height = Math.floor(rect.height);
        const cell = Math.floor(Math.max(26, Math.min(56, width / COLS, height / COLS)));
        this.view = { width, height, cell };
        this.canvas.style.width = `${width}px`;
        this.canvas.style.height = `${height}px`;
        this.canvas.width = width * dpr;
        this.canvas.height = height * dpr;
        this.ratio = dpr;
        this.render();
    }

    render() {
        const { ctx, state } = this;
        if (!ctx || !state || !this.view.width) return;
        ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
        let aim = null;
        if (this.aimSlot >= 0) {
            const seen = visibleSet(state);
            const p = state.player;
            aim = (x, y) => isFloor(state, x, y) && seen.has(idx(x, y)) && !enemyAt(state, x, y)
                && Math.abs(x - p.x) + Math.abs(y - p.y) >= 1 && Math.abs(x - p.x) + Math.abs(y - p.y) <= LEAP_RANGE;
        }
        this.origin = drawBoard(ctx, state, this.view, { flash: this.flash, aim, final: state.floor === FLOORS });
        drawMinimap(ctx, state, this.view.width);
    }

    update() {
        const state = this.state;
        if (!state) return;
        const p = state.player;
        $('floor').textContent = `地下 ${state.floor} 階`;
        $('level').textContent = `Lv ${p.lv}`;
        $('hp').textContent = `HP ${p.hp}/${p.maxHp}`;
        $('hp-fill').style.width = `${Math.max(0, p.hp / p.maxHp * 100)}%`;
        $('hp-fill').classList.toggle('low', p.hp <= p.maxHp * 0.3);
        $('msg').textContent = state.log.at(-1) ?? '';
        $('bag-count').textContent = `${state.bag.length}/${BAG_SIZE}`;
        $('descend').disabled = !onStairs(state);
        $('descend-label').textContent = state.floor === FLOORS ? '開ける' : '下りる';
        playSong(state.floor === FLOORS ? 'depth' : 'cave');
        this.render();
    }

    toast(value) {
        const el = $('toast');
        el.textContent = value;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
    }

    // ---------- 持ち物 ----------

    openBag() {
        const state = this.state;
        if (!state) return;
        this.stopWalk();
        // 跳ぶ先を選ぶ途中で開いたら、選びかけをやめる（持ち物の並びが変わると、別の道具が使われる）
        if (this.aimSlot >= 0) {
            this.aimSlot = -1;
            this.render();
        }
        const p = state.player;
        $('gear').textContent = `攻め ${attackOf(p)}・守り ${defenseOf(p)}　武器：${GEAR[p.weapon]?.name ?? 'なし'}　盾：${GEAR[p.shield]?.name ?? 'なし'}`;
        $('xp').textContent = `次のレベルまで ${nextXp(p.lv) - p.xp}`;
        $('bag-list').innerHTML = state.bag.map((kind, slot) => `<li><canvas width="64" height="64" data-kind="${kind}" aria-hidden="true"></canvas><span class="bag-text"><b>${ITEMS[kind].name}</b><small>${ITEMS[kind].text}</small></span><button type="button" class="mini" data-use="${slot}">使う</button><button type="button" class="mini sub" data-drop="${slot}">捨てる</button></li>`).join('');
        for (const canvas of $('bag-list').querySelectorAll('canvas')) {
            const ctx = canvas.getContext('2d');
            if (ctx) drawArt(ctx, canvas.dataset.kind, 0, 0, 64);
        }
        this.openDialog($('bag'));
    }

    onBagClick(event) {
        const button = event.target.closest('button');
        if (!button) return;
        if (button.classList.contains('close')) { $('bag').close(); return; }
        if (button.dataset.drop !== undefined) {
            this.act({ type: 'drop', slot: Number(button.dataset.drop) });
            $('bag').close();
            return;
        }
        if (button.dataset.use === undefined) return;
        const slot = Number(button.dataset.use);
        $('bag').close();
        if (this.state.bag[slot] === 'leap') {
            this.aimSlot = slot;
            this.toast('跳ぶ先の青いマスを押してください');
            this.render();
        } else if (!this.act({ type: 'use', slot })) this.toast('今は使えません（敵が見えていない）');
    }

    // ---------- ダイアログ ----------

    openMenu(note = '') {
        if (this.race || !this.state || $('screen-game').hidden || this.state.phase !== 'play') return;
        this.stopWalk();
        this.closeDialogs();
        $('pause-note').textContent = note;
        $('log').innerHTML = [...this.state.log].reverse().map(line => `<li>${line}</li>`).join('');
        this.openDialog($('menu-dialog'));
    }

    openDialog(dialog) {
        if (dialog.open) return;
        try { dialog.showModal(); } catch { dialog.setAttribute('open', ''); }
        dialog.querySelector('h2')?.focus();
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    command(command) {
        if (document.querySelector('dialog[open]')) return;
        this.stopWalk();
        this.aimSlot = -1;
        this.act(command);
        this.render();
    }

    bind() {
        this.canvas.addEventListener('click', (e) => this.onTap(e));
        this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
        document.querySelectorAll('[data-dir]').forEach(b => b.addEventListener('click', () => {
            const [dx, dy] = b.dataset.dir.split(',').map(Number);
            this.command({ type: 'step', dx, dy });
        }));
        $('wait').addEventListener('click', () => this.command({ type: 'wait' }));
        $('descend').addEventListener('click', () => this.command({ type: 'descend' }));
        $('open-bag').addEventListener('click', () => this.openBag());
        $('bag').addEventListener('click', (e) => this.onBagClick(e));
        $('open-menu').addEventListener('click', () => this.openMenu());
        $('resume-game').addEventListener('click', () => $('menu-dialog').close());
        guardStart($('new-game'), () => ({}), () => { $('menu-dialog').close(); this.startGame(); });

        window.addEventListener('resize', () => this.resize());
        window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));
        // 画面を離れたら歩くのを止めて、一時停止にする
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && !document.querySelector('dialog[open]')) this.openMenu('画面を離れたので、一時停止しました');
        });
        window.addEventListener('pagehide', () => { this.stopWalk(); this.persist(); });

        guardStart($('start'), () => (this.savedGame() ? {} : null), () => this.startGame());
        $('resume').addEventListener('click', () => this.continueGame());
        $('again').addEventListener('click', () => { $('result').close(); this.startGame(); });
        $('result-home').addEventListener('click', () => this.showTitle());
        $('home').addEventListener('click', () => {
            if (this.race && this.onlineLeave) { this.onlineLeave(); return; }
            this.persist();
            this.showTitle();
        });

        const openHelp = () => { this.stopWalk(); this.openDialog($('help')); };
        $('open-help-title').addEventListener('click', openHelp);
        $('open-help-game').addEventListener('click', openHelp);
        $('help').addEventListener('click', (e) => { if (e.target.closest('.close')) $('help').close(); });
    }
}
