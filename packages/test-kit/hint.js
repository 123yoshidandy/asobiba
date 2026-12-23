// ヒントのテスト（おすすめの手を返す関数と、ゲームの作り方を渡して使う）
// 使い方（ゲームの test/hint.test.js）:
//   import { describeHint } from 'test-kit/hint.js';
//   describeHint({ makeGame: (seed) => new Game(players, { seed }), suggest, step: runCpuStep, seeds: [1, 2] });
// 確かめること：人がおすすめの手だけを打っても手が通って最後まで進む・おすすめを求めても状態が変わらない・番でなければ出さない
// ゲームごとの差は、次の欄で渡す:
//   makeGame(seed)             … 対戦を作る。seeds の値がそのまま渡る（強さの名前などでもよい）
//   suggest(game, seat)        … その席のおすすめの操作（番でなければ null）
//   step(game)                 … 人の番でないときに、CPU を1手進める
//   seat                       … 人の席（既定 0）
//   actors(game)               … 今打てる席。既定は game.actors()、なければ [game.current]
//   apply(game, seat, command) … 操作を打ち、通ったかを返す。既定は game.applyCommand(seat, command)
//   isOver(game)               … 決着したか。既定は game.isOver()（プロパティでも可）
//   snapshot(game)             … 変わらないことを比べる文字列。既定は lastError を除いた全部
//   maxSteps                   … 決着まで打つ手の上限（既定 3000）
import { describe, it, expect } from 'vitest';

const TIMEOUT_MS = 180_000;

const defaultActors = (game) => (typeof game.actors === 'function' ? game.actors() : [game.current]);
const defaultIsOver = (game) => (typeof game.isOver === 'function' ? game.isOver() : Boolean(game.isOver));
const defaultSnapshot = ({ lastError, ...rest }) => JSON.stringify(rest);

export function describeHint({
    makeGame, suggest, step, seat = 0, actors = defaultActors, apply = (game, s, command) => game.applyCommand(s, command),
    isOver = defaultIsOver, snapshot = defaultSnapshot, seeds = [1], maxSteps = 3000
}) {
    describe('ヒント', () => {
        it.each(seeds)('人がおすすめの手だけを打っても、手が通って最後まで進む。求めても状態は変わらず、番でなければ出さない（%s）', (seed) => {
            const game = makeGame(seed);
            let hinted = 0;
            let waited = 0;
            for (let i = 0; i < maxSteps && !isOver(game); i++) {
                const before = snapshot(game);
                const mine = actors(game).includes(seat);
                const command = suggest(game, seat);
                expect(snapshot(game), 'ヒントで状態が変わらない').toBe(before);
                if (mine) {
                    expect(command, '人の番にはおすすめがある').toBeTruthy();
                    expect(apply(game, seat, command), `${JSON.stringify(command)} ${game.lastError ?? ''}`).not.toBe(false);
                    hinted++;
                } else {
                    expect(command ?? null, '人の番でなければ出さない').toBeNull();
                    step(game);
                    waited++;
                }
            }
            expect(isOver(game), '決着した').toBe(true);
            expect(hinted, '人の番があった').toBeGreaterThan(0);
            expect(waited, 'CPU の番があった').toBeGreaterThan(0);
        }, TIMEOUT_MS);
    });
}
