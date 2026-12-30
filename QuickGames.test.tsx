import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BID_ID, PENALTY_ID, ROUTE_ID, type QuickId, type QuickPublic } from '@parti/shared';
import { QuickGameView } from '../components/games/QuickGameView';
import { HOME_FEATURED_GAMES, getGameFilterGroup } from '../lib/gameCatalog';
import { getGameGuide } from '../lib/gameGuides';

afterEach(cleanup);
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
function open(game: QuickId) {
  const onAction = vi.fn().mockResolvedValue(undefined);
  const publicState: QuickPublic = {
    game,
    phase: 'PLAY',
    players: [
      { id: 'a', nickname: 'Ada', score: 0, connected: true },
      { id: 'b', nickname: 'Efe', score: 0, connected: true },
    ],
    round: 1,
    totalRounds: 5,
    serverNow: 100,
    phaseEndsAt: 10100,
    route: null,
    results: null,
    submitted: 0,
    length: 3,
    prize: 4,
  };
  const props = {
    publicState,
    privateState: { round: 1, move: null, hand: [1, 2, 3, 4, 5], target: 'b', attacker: 'b' },
    currentPlayerId: 'a',
    isHost: true,
    isActionPending: false,
    onAction,
    onReturnToLobby: vi.fn(),
  };
  const view = render(<QuickGameView {...props} />);
  return { view, props, onAction };
}
describe('Yeni oyun ekranları', () => {
  it('katalog ve kılavuzları gösterir', () => {
    for (const game of [BID_ID, PENALTY_ID, ROUTE_ID]) {
      expect(HOME_FEATURED_GAMES.some((g) => g.id === game)).toBe(true);
      expect(getGameGuide(game).steps).toHaveLength(3);
      expect(getGameFilterGroup(game)).toBe(game === BID_ID ? 'bluff' : 'realtime');
    }
  });
  it('şut ve kurtarış birlikte gönderilir', () => {
    const { onAction } = open(PENALTY_ID);
    click('Şut Sol');
    click('Hamleleri kilitle');
    expect(onAction).not.toHaveBeenCalled();
    click('Kurtarış Sağ');
    click('Hamleleri kilitle');
    expect(onAction).toHaveBeenCalledWith({ type: 'KICK', round: 1, shot: 0, dive: 2 });
  });
  it('teklif seçimlerini turlar arasında temizler', () => {
    const { view, props, onAction } = open(BID_ID);
    click('4 teklif et');
    click('Teklifi kilitle');
    expect(onAction).toHaveBeenCalledWith({ type: 'BID', round: 1, card: 4 });
    view.rerender(
      <QuickGameView
        {...props}
        publicState={{ ...props.publicState, round: 2 }}
        privateState={{ ...props.privateState, round: 2, hand: [1, 2, 3, 5] }}
      />,
    );
    expect(button('4 teklif et').hasAttribute('disabled')).toBe(true);
    expect(button('Teklifi kilitle').hasAttribute('disabled')).toBe(true);
  });
  it('kareleri sırayla gönderir ve geri alma çalışır', () => {
    const { onAction } = open(ROUTE_ID);
    click('Kare 2');
    click('Kare 5');
    click('Geri al');
    click('Kare 10');
    click('Kare 7');
    click('Rotayı onayla');
    expect(onAction).toHaveBeenCalledWith({ type: 'ROUTE', round: 1, cells: [1, 9, 6] });
  });
});
