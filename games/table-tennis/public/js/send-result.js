// 終わった1局を、入口のページの「記録」に送る。id は局ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';

export function sendResult(state) {
    const outcome = state.points[0] > state.points[1] ? 'win' : 'loss';
    return recordResult({ game: 'table-tennis', id: `table-tennis-${state.seed}`, outcome });
}
