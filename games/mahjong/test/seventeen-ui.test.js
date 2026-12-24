// 17歩の画面。画面の代わりを渡し、13枚の選択と打牌（2回タップ）が操作として送られることを確かめる
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, suggest } from '../public/js/cpu-player.js';

const element = () => ({ innerHTML: '', hidden: false, dataset: {}, addEventListener() {} });
const count = (html, act) => html.split(`data-s17="${act}"`).length - 1;

describe('17歩の画面', () => {
    let SeventeenUI;
    beforeAll(async () => {
        const nodes = new Map();
        vi.stubGlobal('MutationObserver', class { observe() {} });
        vi.stubGlobal('document', {
            getElementById: id => nodes.get(id) ?? nodes.set(id, element()).get(id),
            querySelector: () => null, querySelectorAll: () => [], addEventListener() {}
        });
        ({ default: SeventeenUI } = await import('../public/js/seventeen-ui.js'));
    });
    afterAll(() => vi.unstubAllGlobals());

    function setup() {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true }], { seed: 11, length: 'east', seventeen: true });
        const el = element();
        const sent = [];
        const toasts = [];
        const ui = {
            controller: { isOnline: false, suggest: () => suggest(game, 0) },
            get view() { return createGameView(game, 0); },
            send(command) { sent.push(command); expect(game.applyCommand(0, command)).toBe(true); screen.render(ui.view, []); },
            toast: message => toasts.push(message),
            render: () => screen.render(ui.view, [])
        };
        const screen = new SeventeenUI(ui, el);
        ui.render();
        return { game, el, sent, toasts, ui, screen };
    }

    it('34枚から13枚まで選べて、外せる。テンパイでなければ決められない', () => {
        const { el, sent, toasts, ui, screen } = setup();
        expect(count(el.innerHTML, 'pool')).toBe(34);
        const [me] = ui.view.players;
        me.pool.slice(0, 14).forEach(id => screen.onClick('pool', id));
        expect(screen.picked).toHaveLength(13);
        expect(toasts).toHaveLength(1);
        expect(count(el.innerHTML, 'unpick')).toBe(13);
        screen.onClick('unpick', me.pool[0]);
        expect(screen.picked).toHaveLength(12);
        expect(el.innerHTML).toContain('data-s17="decide" disabled');
        screen.onClick('clear');
        expect(screen.picked).toHaveLength(0);
        expect(sent).toHaveLength(0);
    });

    it('ヒントの13枚で決め、捨てる牌は2回タップで送る', () => {
        const { game, el, sent, ui, screen } = setup();
        screen.onClick('hint');
        expect(screen.picked).toHaveLength(13);
        screen.onClick('decide');
        expect(sent[0].type).toBe('select');
        for (let i = 0; i < 50 && ui.view.options?.type !== 'discard'; i++) runCpuStep(game, cpuActors(game).find(seat => seat !== 0));
        ui.render();
        const tile = ui.view.players[0].pool[0];
        screen.onClick('pool', tile);
        expect(sent).toHaveLength(1);
        expect(el.innerHTML).toContain('selected');
        screen.onClick('pool', tile);
        expect(sent[1]).toEqual({ type: 'discard', tile });
    });
});
