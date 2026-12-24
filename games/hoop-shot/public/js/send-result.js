// 終わった1局を、入口のページの「記録」に送る。id は局ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';
import { outcomeOf } from './game.js';

export function sendResult(state) {
    const [you, cpu] = state.score;
    const outcome = outcomeOf(state).won ? 'win' : state.mode === 'versus' && you === cpu ? 'draw' : 'loss';
    return recordResult({ game: 'hoop-shot', id: `hoop-shot-${state.seed}`, outcome });
}
