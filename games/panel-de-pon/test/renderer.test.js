import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import * as renderer from '../public/js/renderer.js';
import { gameState, resetGame, updateGame, loadRows, getSnapshot, receiveGarbage } from '../public/js/game.js';
import { WIDTH, HEIGHT, BLOCK_SIZE } from '../public/js/constants.js';

const NO_INPUT = { raise: false, flatten: false, actions: [] };
const SETTINGS = { difficulty: 'easy', sound: 'off', bgm: 'off' };

// 呼ばれた描画を calls に残すだけの 2d の描き先
function fakeContext() {
    const calls = [];
    const target = { calls };
    return new Proxy(target, {
        get(object, name) {
            if (name in object) return object[name];
            return (...args) => {
                calls.push([name, ...args]);
                return { addColorStop() {} };
            };
        }
    });
}

class FakeElement {
    constructor(tag) {
        const classes = new Set();
        Object.assign(this, {
            tag, style: {}, dataset: {}, hidden: false, disabled: false, textContent: '', innerHTML: '', width: 0, height: 0,
            classList: { add: (name) => classes.add(name) }, found: {}
        });
        this.context = null;
    }
    getContext() { return (this.context ??= fakeContext()); }
    append() {}
    setAttribute(name, value) { this[name] = value; }
    addEventListener() {}
    querySelector(selector) { return (this.found[selector] ??= new FakeElement('part')); }
    querySelectorAll() { return []; }
}

beforeAll(() => {
    vi.stubGlobal('document', { createElement: (tag) => new FakeElement(tag), body: new FakeElement('body') });
    renderer.initRenderer({});
});
afterAll(() => vi.unstubAllGlobals());

// 盤面を並べて始める（せり上がりは止めておく）
function start(rows, options) {
    resetGame(SETTINGS, { seed: 1, ...options });
    loadRows(rows);
    gameState.raiseTime = 1e9;
}
function draw(options) {
    const { calls } = renderer.canvas.getContext('2d');
    calls.length = 0;
    renderer.render(gameState, options);
    return calls;
}
const of = (calls, name) => calls.filter(([called]) => called === name).map(([, ...args]) => args);
// パネルは下の中央を支点に描くので、その位置を [列, 段] に戻す
const cellsDrawn = (calls) => of(calls, 'translate').map(([x, y]) => [x / BLOCK_SIZE - 0.5, y / BLOCK_SIZE - 1]);
const nextRow = Array.from({ length: WIDTH }, (_, x) => [x, HEIGHT]);

describe('自分のフィールド', () => {
    it('盤のパネルを局面どおりの位置に描き、下に次の段を足す', () => {
        start(['0.....', '12...3']);
        expect(cellsDrawn(draw())).toEqual([[0, HEIGHT - 2], [0, HEIGHT - 1], [1, HEIGHT - 1], [5, HEIGHT - 1], ...nextRow]);
    });

    it('空の盤では次の段だけを描く', () => {
        start([]);
        expect(of(draw(), 'drawImage')).toHaveLength(WIDTH);
    });

    it('天井まで埋まった盤とお邪魔ブロックも描ける', () => {
        start(Array.from({ length: HEIGHT }, (_, y) => (y % 2 ? '012345' : '123450')));
        expect(of(draw(), 'drawImage')).toHaveLength(WIDTH * (HEIGHT + 1));
        start(['......'], { mode: 'versus' });
        receiveGarbage([{ width: WIDTH, height: 3 }]);
        for (let i = 0; i < 200; i++) updateGame(NO_INPUT);
        expect(gameState.garbages.length).toBeGreaterThan(0);
        expect(of(draw(), 'arc').length).toBeGreaterThanOrEqual(WIDTH * 3);
    });

    it('そろったパネルが光って弾け、連鎖の札が出るまで落ちずに描ける', () => {
        start(['1.....', '0.....', '0.....', '0110..']);
        let badges = 0;
        for (let i = 0; i < 200; i++) {
            updateGame(NO_INPUT);
            if (of(draw(), 'fillText').some(([text]) => text === '4' || text.startsWith('×'))) badges++;
        }
        expect(badges).toBeGreaterThan(0);
    });

    it('対戦開始までの秒数を大きく出し、届いた予告を段数つきで並べる', () => {
        start([], { mode: 'versus' });
        receiveGarbage([{ width: 3, height: 1 }, { width: 6, height: 2 }]);
        expect(of(draw({ countdown: 3 }), 'fillText').map(([text]) => text)).toContain('3');
        expect(renderer.incomingElement.innerHTML.match(/incoming-piece/g)).toHaveLength(2);
        expect(renderer.incomingElement.innerHTML).toContain('×2');
    });
});

describe('相手と観戦のフィールド', () => {
    it('送られてきた様子のパネルを同じ位置に小さく描く', () => {
        start(['0....5']);
        const snapshot = { ...getSnapshot(), chain: 3 };
        const target = new FakeElement('canvas');
        target.clientWidth = WIDTH * 10;
        renderer.renderWatchField(target, snapshot);
        const { calls } = target.getContext('2d');
        // 1枚につき、板と記号の2つの四角。板は端を少し空けて描く
        const slabs = of(calls, 'fillRect').filter(([, , w, h]) => w === 9 && h === 9).map(([x, y]) => [(x - 0.5) / 10, (y - 0.5) / 10]);
        expect(slabs).toEqual([[0, HEIGHT - 1], [5, HEIGHT - 1], ...nextRow]);
        expect(of(calls, 'fillText').map(([text]) => text)).toEqual(['3連鎖']);
        expect([target.width, target.height]).toEqual([WIDTH * 10, (HEIGHT + 1) * 10]);
    });

    it('様子が届く前は何も描かず、切れた相手は名前に（切断中）を付ける', () => {
        renderer.opponentCanvas.width = WIDTH * 10;
        const { calls } = renderer.opponentCanvas.getContext('2d');
        calls.length = 0;
        renderer.renderOpponent(null, { name: 'あお', connected: false });
        expect(of(calls, 'fillRect')).toEqual([]);
        expect(renderer.opponentLabel.textContent).toBe('あお（切断中）');
    });
});

describe('勝敗の画面', () => {
    it('結果と点を出して盤をぼかし、もう一度を押せなくもできる。隠すと元に戻る', () => {
        renderer.setVersusVisible(true);
        renderer.showVersusResult('WIN', '1 - 0', { canRematch: false });
        const part = (selector) => renderer.versusResultElement.querySelector(selector);
        expect(part('.versus-result-title').textContent).toBe('WIN');
        expect(part('.versus-result-score').textContent).toBe('1 - 0');
        expect(part('[data-action="rematch"]').disabled).toBe(true);
        expect(renderer.canvas.style.filter).toContain('blur');
        renderer.setFieldVisible(false);
        expect(renderer.versusResultElement.style.visibility).toBe('hidden');
        expect(renderer.canvas.style.filter).toBe('');
    });
});
