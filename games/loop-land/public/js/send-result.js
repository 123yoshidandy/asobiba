// 終わった1局を、入口のページの「記録」に送る。id は局ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';
import { outcomeOf } from './game.js';

export function sendResult(state) {
    const { won, draw } = outcomeOf(state);
    const outcome = won ? 'win' : draw ? 'draw' : 'loss';
    return recordResult({ game: 'loop-land', id: `loop-land-${state.seed}`, outcome });
}
