/**
 * 遊び方の図：盤と同じ描き方（board-view.js）で、手の前と後を並べる（docs/help-pictures.md）
 *   場面：move（高さの分だけ進む） / cut（つながりを切る）
 * 図の局面は、ルール（rules.js）の関数で作る
 */

import { miniBoard } from './board-view.js';
import { createState, applyTo, legalCommands, movesFrom, cutOff, scoreOf } from './rules.js';

const START = () => createState('small', 7);

// はじめの並びから手を進めて、条件に合う最初の手を見つける（手の順は決まっているので、いつも同じ局面になる）
function find(match) {
    let state = START();
    for (let n = 0; n < 40 && !state.winner; n++) {
        const commands = legalCommands(state);
        const command = commands.find(c => match(state, c));
        if (command) return { state, command, after: applyTo(state, command) };
        state = applyTo(state, commands[n % commands.length]);
    }
    return null;
}

const removed = (state, command) => {
    const after = applyTo(state, command);
    return state.h.map((h, pt) => (h && !after.h[pt] && pt !== command.from ? pt : -1)).filter(pt => pt >= 0);
};

// 高さ2の塔を動かす局面
export const moveSample = () => find((state, c) => state.h[c.from] === 2);
// 動かすと、ほかの塔が盤から消える局面
export const cutSample = () => {
    const found = find((state, c) => removed(state, c).length > 0);
    return found && { ...found, gone: removed(found.state, found.command) };
};

const panel = (label, before, after, cap) => `<div class="pic"><div class="pic-panel" role="img" aria-label="${label}">${before}<span class="pic-arrow" aria-hidden="true">→</span>${after}</div><div class="pic-cap">${cap}</div></div>`;

const SCENES = {
    move: () => {
        const { state, command, after } = moveSample();
        const marks = { [command.from]: 'selected' };
        movesFrom(state, command.from).forEach(to => { marks[to] = 'recommended'; });
        return panel('高さ2の塔は、一直線に2つ先の塔の上へ動ける',
            miniBoard(state, marks), miniBoard(after, { [command.to]: 'last' }),
            '白く囲んだ<b>高さ2</b>の塔は、<b>2つ先</b>の塔（★）にだけ載れます。');
    },
    cut: () => {
        const { state, command, after, gone } = cutSample();
        const marks = { [command.from]: 'selected', [command.to]: 'target' };
        const lost = Object.fromEntries(gone.map(pt => [pt, 'last']));
        return panel(`塔を動かすと、赤い芯とつながらなくなった${gone.length}か所の塔が盤から消える`,
            miniBoard(state, { ...lost, ...marks }), miniBoard(after),
            '点線の塔は<b>赤い芯（◆）と切れる</b>ので、動かしたあと消えます。');
    }
};

export const pic = (name) => SCENES[name]();
