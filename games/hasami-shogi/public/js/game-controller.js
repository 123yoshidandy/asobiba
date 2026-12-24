/**
 * ローカル対戦（2人用の盤）のゲームコントローラー。本体は packages/controller-kit の写し（duel-game-controller.js）で、ここはこのゲームの部品と設定だけ
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import * as cpu from './cpu-player.js';
import { createDuelController } from './duel-game-controller.js';

const controller = createDuelController({ Game, createGameView, cpu, saveKey: 'hasami-shogi.save', cpuMoveMs: 700, undoBy: 'command' });

export const { loadSavedGame, peekSavedGame, clearSavedGame } = controller;
export default controller.LocalGameController;
