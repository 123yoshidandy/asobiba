// 終わった1回を、入口のページの「記録」に送る。id は回ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';
import { outcomeOf } from './game.js';

export function sendResult(state) {
    return recordResult({ game: 'daruma-knock', id: `daruma-knock-${state.seed}-${state.level}`, outcome: outcomeOf(state).won ? 'win' : 'loss' });
}
