// 終わった1局を、入口のページの「記録」に送る。id は局ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';
import { outcomeOf } from './game.js';

export function sendResult(state) {
    const outcome = outcomeOf(state).won ? 'win' : 'loss';
    return recordResult({ game: 'paper-plane', id: `paper-plane-${state.seed}`, outcome });
}
