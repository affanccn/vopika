import { describe, expect, it } from 'vitest';
import { BID_ID, PENALTY_ID, ROUTE_ID, type QuickId, type QuickAction } from '@parti/shared';
import { createQuickGame } from '../games/quickGames';
import { decideBotDecision } from '../bots/botAI';

function match(id: QuickId, count = 3) {
  let time = 100;
  const game = createQuickGame(id, { now: () => time, nextInt: (min) => min });
  const players = Array.from({ length: count }, (_, i) => ({
    id: String(i),
    nickname: 'Test ' + i,
  }));
  let state = game.createInitialState(players, { roundCount: 5, seconds: 10 });
  return {
    pub: () => game.getPublicState(state),
    priv: (i: number) => game.getPrivateState(state, String(i)),
    standings: () => game.getFinalStandings(state),
    leave: (i: number, permanent = false) => {
      state = game.onPlayerLeave!(state, String(i), permanent);
    },
    join: (i: number) => {
      state = game.onPlayerReturn!(state, String(i));
    },
    step: () => {
      time = state.deadline;
      state = game.onTick!(state, 0);
    },
    expire: () => {
      time = state.deadline;
    },
    play: (i: number, action: QuickAction) => {
      const res = game.handleAction(state, String(i), action, { hostPlayerId: '0' });
      if (res.ok) state = res.state;
      return res.ok;
    },
  };
}

describe('Hızlı oyunlar', () => {
  it('Hafıza rotasını gizler, ilk hatada durur ve tam rotaya bonus verir', () => {
    const m = match(ROUTE_ID);
    const cells = m.pub().route!;
    expect(new Set(cells).size).toBe(3);
    const correct = { type: 'ROUTE', round: 1, cells } as const;
    expect(m.play(0, correct)).toBe(false);
    m.step();
    expect(m.pub().route).toBeNull();
    expect(m.play(0, { ...correct, cells: [0, 0, 0] })).toBe(false);
    expect(m.play(0, correct)).toBe(true);
    expect(m.play(0, correct)).toBe(false);
    expect(m.priv(1)?.move).toBeNull();
    expect(m.pub().results).toBeNull();
    expect(m.play(1, { ...correct, cells: [cells[0]!, cells[2]!, cells[1]!] })).toBe(true);
    m.step();
    expect(m.pub().results?.map((r) => r.points)).toEqual([5, 1, 0]);
    expect(m.play(1, { type: 'NEXT', round: 1 })).toBe(false);
    expect(m.play(0, { type: 'NEXT', round: 1 })).toBe(true);
    expect(m.pub().length).toBe(4);
  });
  it('Tekrarlanan teklifleri eler, aynı kart tekrar kullanılamaz', () => {
    const m = match(BID_ID);
    const bid = { type: 'BID', round: 1, card: 5 } as const;
    expect(m.play(0, bid)).toBe(true);
    expect(m.play(1, bid)).toBe(true);
    expect(m.play(2, { ...bid, card: 2 })).toBe(true);
    expect(m.pub().results?.map((r) => r.points)).toEqual([0, 0, m.pub().prize]);
    m.step();
    expect(m.play(0, { ...bid, round: 2 })).toBe(false);
    expect(m.play(2, bid)).toBe(false);
    m.expire();
    expect(m.play(0, { ...bid, round: 2, card: 3 })).toBe(false);
    m.step();
    expect(m.priv(0)?.hand).toEqual([2, 3, 4]);
  });
  it('Penaltıda gol ve kurtarışı ayrı hesaplar, eşleşmeleri döndürür', () => {
    const m = match(PENALTY_ID);
    expect(m.priv(0)?.target).toBe('1');
    expect(m.priv(0)?.attacker).toBe('2');
    const kick = { type: 'KICK', round: 1, shot: 1, dive: 0 } as const;
    expect(m.play(0, { ...kick, shot: 3 })).toBe(false);
    expect(m.play(0, { type: 'BID', round: 1, card: 1 })).toBe(false);
    m.play(0, kick);
    m.play(1, { ...kick, dive: 1 });
    m.play(2, kick);
    expect(m.pub().results?.map((r) => r.points)).toEqual([0, 3, 2]);
    m.step();
    expect(m.priv(0)?.target).toBe('2');
  });
  it('Bağlantı dönüşünde kilitli hamle kalır ve kalıcı çıkışta tur tamamlanır', () => {
    const m = match(BID_ID);
    const bid = { type: 'BID', round: 1, card: 3 } as const;
    m.play(0, bid);
    m.leave(0);
    m.join(0);
    expect(m.priv(0)?.move).toEqual(bid);
    m.play(1, bid);
    m.leave(2, true);
    expect(m.priv(2)).toBeNull();
    expect(m.pub().phase).toBe('REVEAL');
    expect(m.pub().results?.map((r) => r.points)).toEqual([0, 0]);
  });
  it.each([ROUTE_ID, BID_ID, PENALTY_ID] as const)('%s botlarla tüm turları tamamlar', (id) => {
    const m = match(id, 2);
    const memory = new Map<string, unknown>();
    for (let i = 1; i <= 5; i++) {
      const bot = (n: number) =>
        decideBotDecision({
          gameId: id,
          botId: String(n),
          publicState: m.pub(),
          privateState: m.priv(n),
          now: 100,
          memory,
          rng: () => 0.4,
          fastMode: true,
        });
      if (id === ROUTE_ID) {
        bot(0);
        bot(1);
        m.step();
      }
      for (const n of [0, 1]) {
        const decision = bot(n);
        expect(decision?.kind).toBe('action');
        if (decision?.kind === 'action')
          expect(m.play(n, decision.action as QuickAction)).toBe(true);
      }
      expect(m.pub().phase).toBe('REVEAL');
      m.step();
    }
    expect(m.pub().phase).toBe('GAME_OVER');
    expect(m.standings()).toHaveLength(2);
  });
});
