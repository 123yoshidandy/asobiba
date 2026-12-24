/**
 * いそがし食堂の画面：カウンターの席・お盆・品のボタン
 */

import * as rules from './game.js';
import Shell, { $, artContext } from './shell.js';
import { DISH_ART, faceArt, drawTitle } from './render.js';
import { music } from './music.js';

const names = (order) => order.map(d => rules.DISH_NAMES[d]).join('、');

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.counts = true;
        this.cells = [];
        this.marks = [];
        this.dishes = rules.DISHES.map(dish => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'dish';
            b.innerHTML = `${DISH_ART[dish]}<span>${rules.DISH_NAMES[dish]}</span>`;
            this.press(b, () => this.command({ type: 'add', dish }));
            $('dishes').append(b);
            return b;
        });
        this.press($('clear'), () => this.command({ type: 'clear' }));
        this.bind();
    }

    // 指を置いた時に反応する。読み上げの操作は click（detail が 0）で受ける
    press(button, action) {
        button.addEventListener('pointerdown', (e) => { if (e.button <= 0) { e.preventDefault(); action(); } });
        button.addEventListener('click', (e) => { if (e.detail === 0) action(); });
    }

    entered() {
        const rule = rules.RULES[this.state.level];
        this.marks = Array(rule.seats).fill(null);
        this.cells = Array.from({ length: rule.seats }, (_, i) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'seat';
            b.innerHTML = '<span class="bubble"></span><span class="face"></span><span class="wait"><span class="bar"></span></span><span class="sec"></span><span class="mark"></span>';
            this.press(b, () => this.command({ type: 'serve', seat: i }));
            return b;
        });
        $('seats').replaceChildren(...this.cells);
        this.dishes.forEach((b, i) => { b.hidden = i >= rule.kinds; });
        this.drawn = [];
        this.render();
    }

    // 止めている間は、注文を隠す
    release() { $('field').classList.add('veil'); }

    tick() {
        $('field').classList.remove('veil');
        rules.step(this.state, (e) => this.onEvent(e));
        if (this.state.frame % (rules.FPS * 2) === 0) this.persist();
    }

    command(command) {
        if (!this.playing()) return;
        if (rules.applyCommand(this.state, command, (e) => this.onEvent(e))) this.render();
        else if (command.type === 'add') this.toast('お盆はいっぱいです');
        else if (command.type === 'serve' && !this.state.tray.length) {
            // お盆が空で客を押したのに、聞き直せないときは理由を出す
            const seat = this.state.seats[command.seat];
            if (seat?.mood === 'wait') this.toast(seat.show > 0 ? '先に品をお盆にのせます' : '待てる時間が少なく、聞き直せません');
        }
        this.updateHud();
    }

    say(text) { $('say').textContent = text; }

    mark(seat, text) {
        this.marks[seat] = { text, until: this.state.frame + rules.FPS };
    }

    onEvent(event) {
        const seat = event.seat !== undefined ? this.state.seats[event.seat] : null;
        const no = event.seat + 1;
        if (event.type === 'order') {
            music.play('notify', { volume: 0.6 });
            this.say(`${no}番の席の注文。${names(seat.order)}`);
        } else if (event.type === 'ask') {
            music.play('select');
            this.say(`${no}番の席の注文。${names(seat.order)}`);
            this.addLog(`${no}番の席に聞き直した`);
        } else if (event.type === 'add') {
            music.play('place', { volume: 0.7 });
            this.say(`${this.state.tray.length}品目、${rules.DISH_NAMES[event.dish]}`);
        } else if (event.type === 'clear') {
            music.play('cancel', { volume: 0.5 });
        } else if (event.type === 'served') {
            music.play('gain', { volume: 0.8 });
            this.mark(event.seat, `+${event.points}`);
            this.say(`${no}番の席に出した。${event.points}点`);
            this.addLog(`${no}番の席に出した（+${event.points}）`);
        } else if (event.type === 'wrong') {
            music.play('error', { volume: 0.7 });
            this.mark(event.seat, '× ちがう');
            this.say(`${no}番の席の注文と違う`);
            this.addLog(`${no}番の席に違うものを出した`);
        } else if (event.type === 'gone') {
            music.play('lose', { volume: 0.4 });
            this.mark(event.seat, '帰った');
            this.say(`${no}番の席の客が帰った`);
            this.addLog(`${no}番の席の客が帰った`);
        }
    }

    render() {
        const state = this.state;
        if (!state) return;
        const rule = rules.RULES[state.level];
        this.cells.forEach((cell, i) => {
            const s = state.seats[i];
            const [bubble, face, wait, sec, mark] = cell.children;
            const m = this.marks[i];
            const text = m && m.until > state.frame ? m.text : '';
            if (mark.textContent !== text) mark.textContent = text;
            cell.classList.toggle('empty', !s);
            const mood = !s ? '' : s.mood !== 'wait' ? s.mood : s.left < rule.patience / 4 ? 'hurry' : 'wait';
            const shown = Boolean(s && s.mood === 'wait' && s.show > 0);
            const key = s ? `${mood}:${s.face}:${shown}:${s.order.join()}` : '';
            if (this.drawn[i] !== key) {
                this.drawn[i] = key;
                face.innerHTML = s ? faceArt(s.face, mood) : '';
                bubble.innerHTML = !s || s.mood !== 'wait' ? ''
                    : shown ? s.order.map((d, n) => `<span class="item"><b>${n + 1}</b>${DISH_ART[d]}<small>${rules.DISH_NAMES[d]}</small></span>`).join('')
                        : '<span class="hidden-order">？<small>押して聞き直す</small></span>';
            }
            const waiting = Boolean(s && s.mood === 'wait');
            wait.hidden = sec.hidden = !waiting;
            if (waiting) {
                wait.firstChild.style.width = `${Math.max(0, s.left / rule.patience * 100)}%`;
                const value = `${mood === 'hurry' ? '！' : ''}あと${Math.ceil(s.left / rules.FPS)}秒`;
                if (sec.textContent !== value) sec.textContent = value;
            }
            const label = `${i + 1}番の席${!s ? '：空き' : !waiting ? '' : shown ? `：注文 ${names(s.order)}` : '：注文は隠れている'}`;
            if (cell.getAttribute('aria-label') !== label) cell.setAttribute('aria-label', label);
        });
        const tray = state.tray.join();
        if (this.trayKey !== tray) {
            this.trayKey = tray;
            $('tray').innerHTML = state.tray.length
                ? state.tray.map((d, n) => `<span class="item"><b>${n + 1}</b>${DISH_ART[d]}<small>${rules.DISH_NAMES[d]}</small></span>`).join('')
                : '<span class="tray-empty">お盆（のせてから、客を押して出す）</span>';
            $('tray').setAttribute('aria-label', `お盆：${state.tray.length ? names(state.tray) : '空'}`);
        }
        $('clear').disabled = !state.tray.length;
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        const left = Math.ceil((rules.DURATION - state.frame) / rules.FPS);
        this.setText('score', `${state.score} 点`);
        this.setText('status', `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}・目標${rules.RULES[state.level].quota}`);
    }

    result(state) {
        const quota = rules.RULES[state.level].quota;
        return {
            title: state.score >= quota ? '目標達成！' : '閉店です',
            main: `${state.score} 点`,
            rows: [['目標', `${quota} 点`], ['出した皿', `${state.served} 組`], ['まちがい', `${state.wrong} 回`], ['帰った客', `${state.lost} 人`]]
        };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), 240, 150);
        if (ctx) drawTitle(ctx, 240, 150);
    }
}
