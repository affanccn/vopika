'use client';

import { useState } from 'react';
import {
  BID_ID,
  PENALTY_ID,
  QUICK_GAMES,
  ROUTE_ID,
  type QuickPublic,
  type QuickPrivate,
  type QuickMove,
  type QuickResult,
} from '@parti/shared';
import { Check, Clock, Gem, RotateCcw, Undo2, ArrowRight, Target, Shield } from 'lucide-react';
import { formatClock, PartyGameOverCard, useServerCountdown } from './partyGameUi';
import styles from './QuickGameView.module.css';

interface Props {
  publicState: QuickPublic;
  privateState: QuickPrivate | null;
  currentPlayerId: string;
  isHost: boolean;
  isActionPending: boolean;
  onAction: (action: unknown) => Promise<void>;
  onReturnToLobby: () => Promise<void>;
}
const zones = ['Sol', 'Orta', 'Sağ'];
const headers = {
  MEMORIZE: 'Ezberle',
  PLAY: 'Hamleni yap',
  REVEAL: 'Tur sonucu',
  GAME_OVER: 'Final',
};

function RouteGrid({
  path,
  pick,
  guess,
}: {
  path: number[];
  pick?: (cell: number) => void;
  guess?: number[];
}) {
  return (
    <div className={styles.grid}>
      {Array.from({ length: 16 }, (_, i) => {
        const n = path.indexOf(i);
        const wrong = guess && n >= 0 && guess[n] !== i;
        return (
          <button
            type="button"
            key={i}
            aria-label={'Kare ' + (i + 1) + (n < 0 ? '' : ', adım ' + (n + 1))}
            className={wrong ? styles.miss : n >= 0 ? styles.hit : ''}
            disabled={!pick || n >= 0}
            onClick={() => pick?.(i)}
          >
            {n >= 0 ? n + 1 : <span aria-hidden>·</span>}
          </button>
        );
      })}
    </div>
  );
}

function Board({ publicState: s, privateState: priv, isActionPending, onAction }: Props) {
  const [cells, setCells] = useState<number[]>([]);
  const [card, setCard] = useState<number>();
  const [shot, setShot] = useState<number>();
  const [dive, setDive] = useState<number>();
  const round = s.round;
  const name = (id?: string | null) =>
    s.players.find((p) => p.id === id)?.nickname ?? 'Ayrılan oyuncu';
  const locked = priv?.move;
  let move: QuickMove | undefined;
  const label =
    s.game === BID_ID
      ? 'Teklifi kilitle'
      : s.game === PENALTY_ID
        ? 'Hamleleri kilitle'
        : 'Rotayı onayla';
  if (s.game === ROUTE_ID && cells.length === s.length) move = { type: 'ROUTE', round, cells };
  if (s.game === BID_ID && card !== undefined) {
    move = { type: 'BID', round, card };
  }
  if (s.game === PENALTY_ID && shot !== undefined && dive !== undefined) {
    move = { type: 'KICK', round, shot, dive };
  }
  const pending = isActionPending || !priv || priv.round !== round;
  if (locked && locked.round === round)
    return (
      <div role="status" className={styles.locked}>
        <Check size={38} />
        <strong>Hamlen kaydedildi</strong>
        {locked.type === 'ROUTE' && <RouteGrid path={locked.cells} />}
        {locked.type === 'BID' && <p>Teklifin · {locked.card}</p>}
        {locked.type === 'KICK' && (
          <p>
            Şut · {zones[locked.shot]} &nbsp; Kurtarış · {zones[locked.dive]}
          </p>
        )}
        <p>Diğer oyuncular bekleniyor…</p>
      </div>
    );
  return (
    <>
      {s.game === ROUTE_ID && (
        <>
          <h2>{s.route ? 'Sırayı aklında tut' : 'Rotayı tekrar çiz'}</h2>
          <p>
            {s.route
              ? 'Sayılar kaybolduğunda 1’den başla.'
              : cells.length + ' / ' + s.length + ' adım · İlk hataya kadar her adım +1'}
          </p>
          <RouteGrid
            path={s.route ?? cells}
            pick={!s.route && cells.length < s.length ? (i) => setCells([...cells, i]) : undefined}
          />
          {!s.route && (
            <div className={styles.tools}>
              <button disabled={!cells.length} onClick={() => setCells(cells.slice(0, -1))}>
                <Undo2 size={16} />
                Geri al
              </button>
              <button disabled={!cells.length} onClick={() => setCells([])}>
                <RotateCcw size={16} />
                Temizle
              </button>
            </div>
          )}
        </>
      )}
      {s.game === BID_ID && (
        <>
          <div className={styles.prize}>
            <Gem size={36} /> {s.prize} puan
          </div>
          <h2>Kaç teklif ediyorsun?</h2>
          <p>Tekrar eden teklifler elenir. Kalan en yüksek kart kazanır.</p>
          <div className={styles.hand}>
            {Array.from({ length: s.totalRounds }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                disabled={!priv?.hand.includes(n)}
                aria-pressed={card === n}
                onClick={() => setCard(n)}
                aria-label={n + ' teklif et'}
              >
                <span>♦</span>
                {n}
                <span>♦</span>
              </button>
            ))}
          </div>
          <p>Her kart tek kullanımlık. Süren dolarsa en küçük kartın yanar.</p>
        </>
      )}
      {s.game === PENALTY_ID && (
        <>
          <h2>İki yön seç</h2>
          <p>İki kalede de sol, ekranın soludur.</p>
          {(['Şut', 'Kurtarış'] as const).map((kind, i) => (
            <fieldset key={kind}>
              <legend>
                {i === 0 ? <Target size={17} /> : <Shield size={17} />} {kind} ·{' '}
                {i === 0 ? 'Kaleci ' : 'Şutu çeken '}
                {name(i === 0 ? priv?.target : priv?.attacker)}
              </legend>
              <div className={styles.net}>
                {zones.map((z, j) => (
                  <button
                    type="button"
                    key={z}
                    aria-pressed={(i === 0 ? shot : dive) === j}
                    aria-label={kind + ' ' + z}
                    onClick={() => (i === 0 ? setShot(j) : setDive(j))}
                  >
                    {z}
                  </button>
                ))}
              </div>
            </fieldset>
          ))}
          <p>Gol +2 &nbsp; · &nbsp; Kurtarış +1</p>
        </>
      )}
      {s.phase === 'PLAY' && (
        <button
          className={styles.confirm}
          disabled={pending || !move}
          onClick={() => move && void onAction(move)}
        >
          <Check size={19} />
          {label}
        </button>
      )}
    </>
  );
}

function detail(r: QuickResult, size: number) {
  const m = r.move;
  if (!m) return 'Süre doldu';
  if (m.type === 'BID') return 'Teklif · ' + m.card;
  if (m.type === 'ROUTE')
    return r.points > size ? 'Kusursuz! +2 bonus' : r.points + ' / ' + size + ' doğru';
  return (
    zones[m.shot] +
    ' · ' +
    (r.goal ? 'Gol!' : 'Tutuldu') +
    ' / ' +
    zones[m.dive] +
    ' · ' +
    (r.save ? 'Kurtardı!' : 'Kurtarış yok')
  );
}

export function QuickGameView(props: Props) {
  const {
    publicState: s,
    privateState: priv,
    currentPlayerId,
    isHost,
    isActionPending,
    onAction,
    onReturnToLobby,
  } = props;
  const left = useServerCountdown(s.serverNow, s.phaseEndsAt);
  const players = [...s.players].sort((a, b) => b.score - a.score);
  const winner = s.results?.find((r) => r.points > 0);
  const mine = s.results?.find((r) => r.id === currentPlayerId);
  if (s.phase === 'GAME_OVER')
    return (
      <PartyGameOverCard
        title={QUICK_GAMES[s.game].name + ' bitti!'}
        players={players}
        currentPlayerId={currentPlayerId}
        isHost={isHost}
        isDraw={players.length > 1 && players[0]?.score === players[players.length - 1]?.score}
        isActionPending={isActionPending}
        onReturnToLobby={onReturnToLobby}
      />
    );
  return (
    <section className={styles.game} data-kind={s.game}>
      <header>
        <span>
          Tur {s.round}/{s.totalRounds}
        </span>
        <strong>{headers[s.phase]}</strong>
        <span className={(left ?? 0) <= 3000 ? styles.urgent : ''}>
          <Clock size={15} />
          {formatClock(left ?? 0)}
        </span>
      </header>
      <div className={styles.panel}>
        {s.phase === 'REVEAL' ? (
          <>
            {s.game === ROUTE_ID && s.route && (
              <>
                <h2>Doğru rota</h2>
                <RouteGrid
                  path={s.route}
                  guess={mine?.move?.type === 'ROUTE' ? mine.move.cells : undefined}
                />
              </>
            )}
            {s.game === BID_ID && (
              <h2>
                {winner
                  ? (players.find((p) => p.id === winner.id)?.nickname ?? 'Oyuncu') +
                    ' kazandı · +' +
                    s.prize
                  : 'Kazanan teklif yok'}
              </h2>
            )}
            {s.game === PENALTY_ID && (
              <h2>
                {mine?.move
                  ? (mine.goal ? 'Gol!' : 'Şutun tutuldu') + (mine.save ? ' · Kurtardın!' : '')
                  : 'Tur tamamlandı'}
              </h2>
            )}
            <p>Sonuçlar {s.round === s.totalRounds ? 'finale' : 'sonraki tura'} otomatik geçer.</p>
          </>
        ) : (
          <Board
            key={s.game + s.round}
            {...props}
            privateState={priv?.round === s.round ? priv : null}
          />
        )}
        {s.phase === 'PLAY' && (
          <p aria-live="polite">
            {s.submitted}/{players.length} oyuncu hamlesini yaptı
          </p>
        )}
      </div>
      <ul className={styles.scores}>
        {players.map((p) => {
          const result = s.results?.find((r) => r.id === p.id);
          return (
            <li key={p.id} data-self={p.id === currentPlayerId}>
              <div>
                <strong>
                  {p.nickname}
                  {p.id === currentPlayerId ? ' (sen)' : ''}
                </strong>
                {!p.connected && ' · Çevrimdışı'}
                {result && <small>{detail(result, s.length)}</small>}
              </div>
              {result && <b>+{result.points}</b>}
              <strong>{p.score} puan</strong>
            </li>
          );
        })}
      </ul>
      {s.phase === 'REVEAL' && isHost && (
        <button
          disabled={isActionPending}
          className={styles.confirm}
          onClick={() => void onAction({ type: 'NEXT', round: s.round })}
        >
          {s.round === s.totalRounds ? 'Finali göster' : 'Sonraki tur'}
          <ArrowRight size={18} />
        </button>
      )}
    </section>
  );
}
