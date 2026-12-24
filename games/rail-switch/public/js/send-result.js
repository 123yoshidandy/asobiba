// 終わった1局を、入口のページの「記録」に送る。id は局ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';

export function sendResult(state) {
    const outcome = state.phase === 'over' && state.lives > 0 ? 'win' : 'loss';
    return recordResult({ game: 'rail-switch', id: `rail-switch-${state.seed}`, outcome });
}
