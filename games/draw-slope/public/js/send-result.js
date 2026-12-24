// 解いた1局を、入口のページの「記録」に送る。id は局ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';

export function sendResult(state) {
    return recordResult({ game: 'draw-slope', id: `draw-slope-${state.level}-${state.stage}-${state.seed}`, outcome: 'win' });
}
