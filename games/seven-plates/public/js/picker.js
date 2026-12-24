/**
 * タイトル画面の形の一覧（難しさごと）。解いた形には ✓ を付ける
 * 選んだ番号は puzzles/seven-plates/choice.js に入れ、「はじめる」が種類の pickSeed で読む
 */
import { svg } from './puzzles/common/dom.js';
import { problemsOf, buildProblem } from './puzzles/seven-plates/index.js';
import { choice, loadSolved, nextUnsolved } from './puzzles/seven-plates/choice.js';
import { unpackLoops, floatPoints } from './puzzles/seven-plates/logic.js';

const difficulties = document.getElementById('difficulty');
const list = document.getElementById('problems');
const name = document.getElementById('problem-name');

function thumbnail(puzzle) {
    const loops = unpackLoops(puzzle.loops).map(floatPoints);
    const xs = loops.flat().map(p => p[0]);
    const ys = loops.flat().map(p => p[1]);
    const side = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 1;
    const x = (Math.max(...xs) + Math.min(...xs) - side) / 2;
    const y = (Math.max(...ys) + Math.min(...ys) - side) / 2;
    const node = svg('svg', { viewBox: `${x} ${y} ${side} ${side}`, 'aria-hidden': 'true' });
    node.append(svg('path', { d: loops.map(loop => `M${loop.map(p => p.join(',')).join('L')}Z`).join(''), 'fill-rule': 'evenodd', fill: 'currentColor' }));
    return node;
}

function paint() {
    const difficulty = difficulties.querySelector('[aria-checked="true"]')?.dataset.difficulty;
    if (!difficulty) return;
    const problems = problemsOf(difficulty);
    const solved = loadSolved();
    choice[difficulty] ??= nextUnsolved(difficulty);
    list.replaceChildren(...problems.map((problem, i) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('role', 'radio');
        button.setAttribute('aria-checked', String(i === choice[difficulty]));
        button.setAttribute('aria-label', `${problem.title}${solved[problem.id] ? '（解いた）' : ''}`);
        button.append(thumbnail(buildProblem(problem, difficulty)));
        if (solved[problem.id]) button.append(Object.assign(document.createElement('span'), { className: 'done', textContent: '✓' }));
        button.addEventListener('click', () => {
            choice[difficulty] = i;
            paint();
            list.children[i]?.focus();
        });
        return button;
    }));
    const done = problems.filter(p => solved[p.id]).length;
    name.textContent = `${problems[choice[difficulty]].title}（解いた形 ${done} / ${problems.length}）`;
}

// 難しさの欄は、タイトルを描くたびに作り直される
new MutationObserver(paint).observe(difficulties, { childList: true });
paint();
