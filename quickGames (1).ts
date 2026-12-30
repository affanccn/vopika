import { z } from 'zod';

export const ROUTE_ID = 'memory-route';
export const BID_ID = 'sealed-bid';
export const PENALTY_ID = 'penalty-duel';

export const QUICK_GAMES = {
  [ROUTE_ID]: {
    name: 'Hafıza Rotası',
    description: 'Numaraların yerini ezberle, kaybolunca aynı sırayla dokun!',
    maxPlayers: 12,
  },
  [BID_ID]: {
    name: 'Gizli Teklif',
    description:
      'Kartını gizlice oyna. Aynı teklifler elenir, en yüksek tek teklif hazineyi kapar!',
    maxPlayers: 8,
  },
  [PENALTY_ID]: {
    name: 'Penaltı Düellosu',
    description: 'Hem şutunu çek hem kaleni koru. Gol 2, kurtarış 1 puan!',
    maxPlayers: 8,
  },
} as const;
export type QuickId = keyof typeof QUICK_GAMES;
export const quickSettingsSchema = z.object({
  roundCount: z.union([z.literal(5), z.literal(7), z.literal(9)]).default(7),
  seconds: z.union([z.literal(10), z.literal(15), z.literal(25)]).default(15),
});
export type QuickSettings = z.infer<typeof quickSettingsSchema>;
const round = z.number().int().min(1).max(9);
const zone = z.number().int().min(0).max(2);

export const quickMoveSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('ROUTE'),
      round,
      cells: z.array(z.number().int().min(0).max(15)).min(1).max(10),
    })
    .strict(),
  z.object({ type: z.literal('BID'), round, card: z.number().int().min(1).max(9) }).strict(),
  z.object({ type: z.literal('KICK'), round, shot: zone, dive: zone }).strict(),
]);
export type QuickMove = z.infer<typeof quickMoveSchema>;
export const quickActionSchema = z.union([
  quickMoveSchema,
  z.object({ type: z.literal('NEXT'), round }).strict(),
]);
export type QuickAction = z.infer<typeof quickActionSchema>;

export interface QuickResult {
  id: string;
  points: number;
  move: QuickMove | null;
  goal?: boolean;
  save?: boolean;
}
export interface QuickPublic {
  game: QuickId;
  phase: 'MEMORIZE' | 'PLAY' | 'REVEAL' | 'GAME_OVER';
  round: number;
  totalRounds: number;
  serverNow: number;
  phaseEndsAt: number | null;
  players: { id: string; nickname: string; score: number; connected: boolean }[];
  submitted: number;
  route: number[] | null;
  length: number;
  prize: number;
  results: QuickResult[] | null;
}
export interface QuickPrivate {
  round: number;
  move: QuickMove | null;
  hand: number[];
  target: string | null;
  attacker: string | null;
}
