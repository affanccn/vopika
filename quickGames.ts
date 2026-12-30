import {
  BID_ID,
  ERROR_CODES,
  PENALTY_ID,
  QUICK_GAMES,
  ROUTE_ID,
  buildStandingsFromScores,
  quickActionSchema,
  quickSettingsSchema,
  type GameModule,
  type GamePlayerInfo,
  type QuickAction,
  type QuickId,
  type QuickMove,
  type QuickPrivate,
  type QuickPublic,
  type QuickResult,
  type QuickSettings,
} from '@parti/shared';
import { resolveNextInt, resolveNow, shuffleWith, type PartyPackDeps } from './partyPackHelpers';

interface State {
  players: GamePlayerInfo[];
  disconnected: string[];
  settings: QuickSettings;
  scores: Record<string, number>;
  round: number;
  phase: QuickPublic['phase'];
  deadline: number;
  clock: number;
  route: number[];
  prizes: number[];
  hands: Record<string, number[]>;
  moves: Record<string, QuickMove>;
  results: QuickResult[] | null;
  targets: Record<string, string>;
}

const sequence = (length: number) => Array.from({ length }, (_, i) => i + 1);
function startRound(
  s: State,
  game: QuickId,
  time: number,
  random: (a: number, b: number) => number,
): State {
  const memory = game === ROUTE_ID;
  const route = memory
    ? shuffleWith(
        sequence(16).map((n) => n - 1),
        random,
      ).slice(0, Math.min(10, s.round + 2))
    : [];
  // Rotate opponents so everyone takes one shot and faces one per round.
  const n = s.players.length;
  const step = 1 + ((s.round - 1) % Math.max(1, n - 1));
  const targets =
    game === PENALTY_ID && n > 1
      ? Object.fromEntries(s.players.map((p, i) => [p.id, s.players[(i + step) % n]!.id]))
      : {};
  return {
    ...s,
    route,
    targets,
    moves: {},
    results: null,
    clock: time,
    phase: memory ? 'MEMORIZE' : 'PLAY',
    deadline: time + (memory ? 3500 + route.length * 500 : s.settings.seconds * 1000),
  };
}

function reveal(s: State, time: number): State {
  const scores = { ...s.scores };
  const hands = { ...s.hands };
  const cards = s.players.flatMap((p) => {
    const m = s.moves[p.id];
    return m?.type === 'BID' ? [m.card] : [];
  });
  const winningCard = Math.max(
    0,
    ...cards.filter((c) => cards.indexOf(c) === cards.lastIndexOf(c)),
  );
  const results = s.players.map<QuickResult>(({ id }) => {
    const move = s.moves[id] ?? null;
    const result: QuickResult = { id, move, points: 0 };
    if (move?.type === 'ROUTE') {
      for (const [i, cell] of move.cells.entries()) {
        if (s.route[i] !== cell) break;
        result.points++;
      }
      if (result.points === s.route.length) result.points += 2;
    }
    if (move?.type === 'BID' && move.card === winningCard) result.points = s.prizes[s.round - 1]!;
    if (s.hands[id]?.length) {
      // Missing a turn burns the smallest remaining card, without entering a bid.
      const used = move?.type === 'BID' ? move.card : s.hands[id]![0];
      hands[id] = s.hands[id]!.filter((c) => c !== used);
    }
    if (move?.type === 'KICK') {
      const keeper = s.moves[s.targets[id]!];
      const opponent = s.players.find((p) => s.targets[p.id] === id);
      const incoming = opponent && s.moves[opponent.id];
      result.goal = keeper?.type !== 'KICK' || move.shot !== keeper.dive;
      result.save = incoming?.type === 'KICK' && incoming.shot === move.dive;
      result.points = Number(result.goal) * 2 + Number(result.save);
    }
    scores[id] = (scores[id] ?? 0) + result.points;
    return result;
  });
  return { ...s, scores, hands, results, phase: 'REVEAL', clock: time, deadline: time + 7500 };
}

function checkReady(s: State, time: number) {
  return s.phase === 'PLAY' && s.players.length > 0 && s.players.every((p) => s.moves[p.id])
    ? reveal(s, time)
    : s;
}

export function createQuickGame(
  game: QuickId,
  deps: PartyPackDeps = {},
): GameModule<State, QuickPublic, QuickPrivate, QuickAction, QuickSettings> {
  const now = resolveNow(deps);
  const random = resolveNextInt(deps);
  function advance(s: State, time: number): State {
    if (s.round >= s.settings.roundCount) return { ...s, phase: 'GAME_OVER', clock: time };
    return startRound({ ...s, round: s.round + 1 }, game, time, random);
  }
  return {
    id: game,
    ...QUICK_GAMES[game],
    minPlayers: 2,
    actionSchema: quickActionSchema,
    settingsSchema: quickSettingsSchema,
    createInitialState(players, raw) {
      const settings = quickSettingsSchema.parse(raw ?? {});
      const deck = game === BID_ID ? sequence(settings.roundCount) : [];
      const time = now();
      return startRound(
        {
          players: [...players],
          disconnected: [],
          settings,
          round: 1,
          phase: 'PLAY',
          deadline: 0,
          clock: time,
          scores: Object.fromEntries(players.map((p) => [p.id, 0])),
          route: [],
          prizes: shuffleWith(deck, random),
          hands: Object.fromEntries(players.map((p) => [p.id, [...deck]])),
          moves: {},
          results: null,
          targets: {},
        },
        game,
        time,
        random,
      );
    },
    handleAction(s, id, raw, ctx) {
      const parsed = quickActionSchema.safeParse(raw);
      const time = Math.max(now(), s.clock);
      const invalid = {
        ok: false,
        code: ERROR_CODES.INVALID_ACTION,
        message: 'Bu hamle artık geçerli değil.',
      } as const;
      if (
        !parsed.success ||
        parsed.data.round !== s.round ||
        time >= s.deadline ||
        !s.players.some((p) => p.id === id) ||
        s.disconnected.includes(id)
      )
        return invalid;
      const m = parsed.data;
      if (m.type === 'NEXT') {
        if (s.phase !== 'REVEAL') return invalid;
        if (id !== (ctx?.hostPlayerId ?? s.players[0]?.id))
          return {
            ok: false,
            code: ERROR_CODES.NOT_HOST,
            message: 'Yalnızca oda sahibi turu geçebilir.',
          };
        return { ok: true, state: advance(s, time) };
      }
      if (s.phase !== 'PLAY' || s.moves[id]) return invalid;
      if (
        m.type === 'ROUTE' &&
        (game !== ROUTE_ID ||
          m.cells.length !== s.route.length ||
          new Set(m.cells).size !== m.cells.length)
      )
        return invalid;
      if (m.type === 'BID' && (game !== BID_ID || !s.hands[id]?.includes(m.card))) return invalid;
      if (m.type === 'KICK' && game !== PENALTY_ID) return invalid;
      return {
        ok: true,
        state: checkReady({ ...s, clock: time, moves: { ...s.moves, [id]: m } }, time),
      };
    },
    onTick(s, dt) {
      if (s.phase === 'GAME_OVER') return s;
      const time = Math.max(now(), s.clock + dt);
      if (time < s.deadline) return s;
      if (s.phase === 'MEMORIZE')
        return { ...s, phase: 'PLAY', clock: time, deadline: time + s.settings.seconds * 1000 };
      return s.phase === 'PLAY' ? reveal(s, time) : advance(s, time);
    },
    onPlayerLeave(s, id, permanent) {
      if (!permanent) return { ...s, disconnected: [...new Set([...s.disconnected, id])] };
      const moves = { ...s.moves };
      delete moves[id];
      // Keep this round's opponent assignments stable even if a keeper leaves.
      return checkReady(
        { ...s, players: s.players.filter((p) => p.id !== id), moves },
        Math.max(now(), s.clock),
      );
    },
    onPlayerReturn(s, id) {
      return { ...s, disconnected: s.disconnected.filter((x) => x !== id) };
    },
    getPublicState(s) {
      return {
        game,
        phase: s.phase,
        round: s.round,
        totalRounds: s.settings.roundCount,
        serverNow: Math.max(now(), s.clock),
        phaseEndsAt: s.phase === 'GAME_OVER' ? null : s.deadline,
        players: s.players.map((p) => ({
          id: p.id,
          nickname: p.nickname,
          score: s.scores[p.id] ?? 0,
          connected: !s.disconnected.includes(p.id),
        })),
        submitted: Object.keys(s.moves).length,
        route: game === ROUTE_ID && s.phase !== 'PLAY' ? s.route : null,
        length: s.route.length,
        prize: s.prizes[s.round - 1] ?? 0,
        results: s.results,
      };
    },
    getPrivateState(s, id) {
      if (!s.players.some((p) => p.id === id)) return null;
      return {
        round: s.round,
        move: s.moves[id] ?? null,
        hand: s.hands[id] ?? [],
        target: s.targets[id] ?? null,
        attacker: s.players.find((p) => s.targets[p.id] === id)?.id ?? null,
      };
    },
    isFinished: (s) => s.phase === 'GAME_OVER',
    getFinalStandings: (s) =>
      buildStandingsFromScores(
        s.players.map((p) => ({ playerId: p.id, score: s.scores[p.id] ?? 0 })),
      ),
  };
}

export const quickGames = [
  createQuickGame(ROUTE_ID),
  createQuickGame(BID_ID),
  createQuickGame(PENALTY_ID),
];
