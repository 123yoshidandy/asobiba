/**
 * パズルトライアスロン：種目（events.js のパズル）を順に解く
 * puzzle-kit からは「1つの種類」に見えるように、種目のパズルを包んだ種類にしてある（puzzle-kit は直さない）
 *   問題  { event, puzzle }  event は種目の id、puzzle はその種目の問題
 *   状態・入力は、種目のものをそのまま使う。判定・ヒント・描画は、event の種目に任せる
 * generate(seed, difficulty) は、シードから種目を1つ選び、その種目の問題を作る。同じシードなら同じ種目・同じ問題
 * 何問目がどの種目かは、組を作る puzzle-kit が決めたシードで決まる（同じ種目が続くこともある）
 */

import { EVENTS, getEvent } from '../events.js';
import { createRandom, randomInt } from '../../random.js';
import { injectStyle, el } from '../common/dom.js';

const eventOf = (puzzle) => getEvent(puzzle?.event);
const validPuzzle = (puzzle) => Boolean(eventOf(puzzle)) && puzzle.puzzle !== null && typeof puzzle.puzzle === 'object';

// 1手にかける秒数は種目ごとに違う（2〜13秒）が、CPU の時間は1つの値で決まるので、平均にする
const cpuSecondsPerStep = Math.round(EVENTS.reduce((sum, event) => sum + event.cpuSecondsPerStep, 0) / EVENTS.length * 10) / 10;

const CSS = `
.tri { display: flex; flex-direction: column; width: 100%; height: 100%; gap: 6px; }
.tri-head { flex: none; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; padding: 0 2px; font-size: 12px; line-height: 1.4; color: var(--ink-soft, inherit); }
.tri-head b { font-size: 14px; color: var(--accent-strong); }
.tri-body { flex: 1; min-height: 0; min-width: 0; }
`;

// 遊び方：はじめの2段落のあとに、種目ごとに1段落（【名前】ルールと操作）。図は、種目の最初の例を、その種目の段落のあとに置く
const INTRO = [
    'いくつかのパズルを、順番に解いていく競技です。どんなパズルが何問目に出るかは、シードで決まります。オンラインでは、部屋の全員が、同じ問題を同じ順に解きます。',
    '全部のパズルを先に解き終えた人の勝ちです（合計の時間）。解いたら、すぐに次のパズルに進みます。パズルごとにルールと操作がちがうので、盤面の上の名前と説明を見てください。'
];

const examples = EVENTS.map((event, i) => {
    const first = event.examples[0];
    return { ...first, puzzle: { event: event.id, puzzle: first.puzzle }, caption: `【${event.name}】${first.caption}`, rule: INTRO.length + i };
});

export default {
    id: 'triathlon',
    name: 'パズルトライアスロン',
    rules: [...INTRO, ...EVENTS.map(event => `【${event.name}】${event.rules.join('')}（操作）${event.controls}`)],
    controls: '全部のパズルを、順に解きます。',
    difficulties: { easy: 'やさしい盤', normal: 'ふつうの盤', hard: 'むずかしい盤' },
    cpuSecondsPerStep,
    examples,

    generate(seed, difficulty) {
        const random = createRandom(seed);
        const event = EVENTS[randomInt(random, EVENTS.length)];
        return { event: event.id, puzzle: event.generate(Math.floor(random() * 2 ** 31), difficulty) };
    },

    solve(puzzle, limit = 2) {
        return validPuzzle(puzzle) ? eventOf(puzzle).solve(puzzle.puzzle, limit) : { count: 0, solution: null };
    },

    initialState: (puzzle) => eventOf(puzzle).initialState(puzzle.puzzle),
    applyInput: (puzzle, state, input) => (validPuzzle(puzzle) ? eventOf(puzzle).applyInput(puzzle.puzzle, state, input) : state),
    check: (puzzle, state) => (validPuzzle(puzzle) ? eventOf(puzzle).check(puzzle.puzzle, state) : { solved: false, errors: [] }),
    hint: (puzzle, state) => (validPuzzle(puzzle) ? eventOf(puzzle).hint(puzzle.puzzle, state) : null),
    randomInput: (puzzle, state, random) => eventOf(puzzle).randomInput(puzzle.puzzle, state, random),

    // 盤面の上に、種目の名前と操作の説明を出す（読むだけの盤面には出さない）
    render(container, puzzle, state, { onInput, readOnly } = {}) {
        injectStyle('triathlon', CSS);
        const event = eventOf(puzzle);
        const body = el('div', { class: 'tri-body' });
        const children = readOnly ? [body] : [el('div', { class: 'tri-head' }, [el('b', { text: event.name }), el('span', { text: event.controls })]), body];
        const root = el('div', { class: 'tri' }, children);
        container.replaceChildren(root);
        const view = event.render(body, puzzle.puzzle, state, { onInput, readOnly });
        return {
            update: (next, decoration) => view.update(next, decoration),
            destroy() {
                view.destroy();
                root.remove();
            }
        };
    }
};
