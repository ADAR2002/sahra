import type { RoomView } from '@sahra/shared';
import type { RoomState } from './room.state.js';

/**
 * The ONLY way room state leaves the server. Whitelists fields instead of
 * deleting secret ones, so a field added to RoomState later can't leak by accident.
 */
export function toRoomView(state: RoomState): RoomView {
  return {
    code: state.code,
    phase: state.phase,
    players: state.players.map((p) => ({
      id: p.id,
      nickname: p.nickname,
      color: p.color,
      connected: p.socketId !== null,
      isVip: p.id === state.vipId,
    })),
    hostConnected: state.hostSocketId !== null,
    version: state.version,
  };
}
