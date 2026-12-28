/**
 * CPU とヒント。その席のビュー（公開された出来事と、自分だけが知った出来事）から、犯人の持ち主を見積もって決める
 */

import { CPU_LEVEL_LABELS, createNormalizeLevel } from './cpu-levels.js';
import { createRandom, hashSeed } from './random.js';
import { createGameView } from './game-view.js';

export const LEVELS = CPU_LEVEL_LABELS;
export const normalizeLevel = createNormalizeLevel();

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

// 犯人の持ち主の見込み（席ごと、合計1）
export function belief(view) {
    const n = view.players.length;
    let p = Array(n).fill(1 / n);
    const only = (seat) => p.map((_, i) => (i === seat ? 1 : 0));
    for (const e of view.events) {
        const counts = e.counts;
        if (e.t === 'move') {
            // 渡した側の枚数は、動いたあとの枚数と同じ（1枚渡して1枚受け取る）
            const next = [...p];
            for (const { from, to } of e.moves) {
                const share = p[from] / Math.max(1, counts[from]);
                next[from] -= share;
                next[to] += share;
            }
            p = next;
            if (e.mine?.got === 'culprit') p = only(view.you);
            else if (e.mine?.gave === 'culprit') p = only(e.mine.to);
        } else if (e.t === 'witness' && e.mine) {
            if (e.mine.cards.includes('culprit')) p = only(e.target);
            else p[e.target] = 0;
        } else if (e.t === 'patrol' && e.mine) p = only(e.mine.holder);
        else if (e.t === 'dog') p[e.target] *= counts[e.target] ? (counts[e.target] - 1) / counts[e.target] : 0;
        else if (e.t === 'detect' && !e.hit) p[e.target] *= 0.3;
    }
    if (view.hand.includes('culprit')) return only(view.you);
    if (view.you !== null) p[view.you] = 0;
    p = p.map((v, i) => (view.players[i].count ? Math.max(0, v) : 0));
    let total = p.reduce((a, b) => a + b, 0);
    if (!total) {
        p = view.players.map(x => (x.id !== view.you && x.count ? 1 : 0));
        total = p.reduce((a, b) => a + b, 0) || 1;
    }
    return p.map(v => v / total);
}

export function options(view) {
    if (view.pending) return view.hand.map((_, index) => ({ type: 'give', index }));
    return view.hand.flatMap((card, index) => {
        if (!view.playable[index]) return [];
        const targets = view.targets[index];
        if (!targets) return [{ type: 'play', index }];
        return targets.flatMap(target => (card === 'dog'
            ? Array.from({ length: view.players[target].count }, (_, pick) => ({ type: 'play', index, target, pick }))
            : [{ type: 'play', index, target }]));
    });
}

// つよい：手放したくない度合い（大きい札を残し、小さい札を渡す）
function keep(view, card) {
    const holding = view.hand.includes('culprit');
    if (card === 'culprit') return view.hand.includes('alibi') ? 90 : -10;
    if (card === 'alibi') return holding ? 100 : 30;
    if (card === 'detective') return 60;
    if (card === 'dog' || card === 'patrol') return 40;
    return 20;
}

function strongScore(view, command, p) {
    const card = view.hand[command.index];
    const { target } = command;
    const holding = view.hand.includes('culprit');
    const safe = view.hand.includes('alibi');
    if (card === 'culprit') return 1000;
    if (card === 'detective') {
        if (target === undefined) return 1;
        return (p[target] >= 0.3 ? 200 : 8) + p[target] * 40;
    }
    if (card === 'dog') return target === undefined ? 1 : (p[target] / view.players[target].count) * 300 + 40;
    if (card === 'witness') return target === undefined ? 10 : 45 + p[target] * 20;
    if (card === 'patrol') return holding ? 20 : 55;
    if (card === 'trade') {
        if (holding && !safe && target !== undefined) return 150;
        if (holding) return 5;
        return target === undefined ? 30 : 35 + p[target] * 15;
    }
    if (card === 'pass') return holding && !safe ? 140 : holding ? 10 : 30;
    if (card === 'rumor') return holding && !safe ? 60 : holding ? 15 : 30;
    if (card === 'accomplice') return holding ? 70 : p[view.you] > 0 ? 40 : 90;
    if (card === 'alibi') return holding ? -20 : 14;
    return 34;
}

export function decide(view, level, random) {
    const list = options(view);
    const anyOf = (items) => items[Math.floor(random() * items.length)];
    if (level === 'easy') {
        // でたらめに打つ。指し方が分からない初心者らしく、探偵と番犬は、ほかに出せる札があれば出さない
        const rest = view.pending ? list : list.filter(c => !['detective', 'dog'].includes(view.hand[c.index]));
        return anyOf(rest.length ? rest : list);
    }
    const p = belief(view);
    if (view.pending) {
        if (level !== 'strong') return anyOf(list);
        return list.reduce((a, b) => (keep(view, view.hand[b.index]) < keep(view, view.hand[a.index]) ? b : a));
    }
    if (level === 'normal') {
        // 確かに分かっている犯人は指す。ほかは、札も相手もでたらめ
        const sure = list.find(c => c.target !== undefined && p[c.target] > 0.99 && ['detective', 'dog'].includes(view.hand[c.index]));
        if (sure) return sure;
        const index = anyOf([...new Set(list.map(c => c.index))]);
        return anyOf(list.filter(c => c.index === index));
    }
    const scored = list.map(command => ({ command, value: strongScore(view, command, p) + random() * 4 }));
    return scored.reduce((a, b) => (b.value > a.value ? b : a)).command;
}

const cpuRandom = (game, seat) => createRandom(hashSeed(`${game.options.seed}:${seat}:${game.commands.length}`));

export function chooseCpuCommand(game, seat, level) {
    return decide(createGameView(game, seat), normalizeLevel(level), cpuRandom(game, seat));
}

export function runCpuStep(game, seat, level) {
    if (game.applyCommand(seat, chooseCpuCommand(game, seat, level))) return true;
    return options(createGameView(game, seat)).some(command => game.applyCommand(seat, command));
}

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, 'strong');
}
