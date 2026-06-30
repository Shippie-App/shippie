/**
 * North Bank — the anonymous fan thread, built to learn and discuss, not to
 * get popular. Appreciation only (no downvote, no heat badge, no per-author
 * score). Single-level replies, chronological. Open-moderation
 * stubs say when a take was hidden and why; the pile-on dampener slows takes
 * piling on a player.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { EmptyNote, Rule } from '../components/chrome';
import { HandleEditor } from '../components/HandleEditor';
import { InTheBookCard } from '../components/Lore';
import {
  appreciate,
  buildTake,
  deleteTake,
  fallbackTakes,
  fetchReplies,
  fetchTakes,
  postReport,
  postTake,
} from '../lib/api';
import { FEEDS, useFeed } from '../lib/feeds';
import { getHandle, shortHandle } from '../lib/handle';
import { timeAgo } from '../lib/heat';
import { broadcastFanReaction } from '../lib/intents';
import type { ReportReason, Take, TakeStub, Thread } from '../lib/types';

const MAX_TAKE = 280;
const HIDDEN_KEY = 'cannon_hidden_takes';

function localHidden(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

function hideLocally(id: string): void {
  try {
    const next = [...localHidden().add(id)];
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(next.slice(-200)));
  } catch {
    /* private mode */
  }
}

// ── Reply row (single level) ──────────────────────────────────────────────────
const ReplyRow = ({ reply, mine, onDelete }: { reply: Take; mine: boolean; onDelete: (id: string) => void }) => {
  const [up, setUp] = useState(reply.up);
  const [on, setOn] = useState(reply.myVote === 'up');
  const tap = () => {
    const next = !on;
    setOn(next);
    setUp((u) => Math.max(0, u + (next ? 1 : -1)));
    void appreciate(reply.id, next);
  };
  return (
    <div className="reply">
      <div className="take-head">
        <span className="take-handle">
          <span className="reply-arrow">↳</span>
          {reply.handle}
          {mine && <span className="take-you">you</span>}
        </span>
        <span className="take-time">{timeAgo(reply.createdAt)}</span>
      </div>
      <p className="take-body">{reply.text}</p>
      <div className="take-foot">
        <button className={`appreciate${on ? ' on' : ''}`} onClick={tap} aria-label="Appreciate">
          <span className="diamond">♦</span> {up.toLocaleString()}
        </button>
        {mine && (
          <button className="take-delete" onClick={() => onDelete(reply.id)}>
            Delete
          </button>
        )}
      </div>
    </div>
  );
};

// ── Take card ────────────────────────────────────────────────────────────────
const REPORT_REASONS: Array<{ id: ReportReason; label: string }> = [
  { id: 'abuse', label: 'Abusive' },
  { id: 'spam', label: 'Spam' },
  { id: 'off-topic', label: 'Off topic' },
  { id: 'other', label: 'Something else' },
];

const TakeCard = ({
  take,
  mine,
  myHandle,
  onAppreciate,
  onReported,
  onDelete,
}: {
  take: Take;
  mine: boolean;
  myHandle: string;
  onAppreciate: (id: string) => void;
  onReported: (id: string) => void;
  onDelete: (id: string) => void;
}) => {
  const [reporting, setReporting] = useState(false);
  const [replying, setReplying] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replies, setReplies] = useState<Take[]>(take.replies ?? []);
  const [allLoaded, setAllLoaded] = useState(() => {
    const initialReplies = take.replies?.length ?? 0;
    return (take.replyCount ?? initialReplies) <= initialReplies;
  });
  const [repliesExpanded, setRepliesExpanded] = useState(false);
  const serverCount = take.replyCount ?? take.replies?.length ?? 0;
  const previewReplies = repliesExpanded ? replies : replies.slice(0, 1);
  const hiddenLoadedReplies = Math.max(0, replies.length - previewReplies.length);
  const hiddenServerReplies = allLoaded ? 0 : Math.max(0, serverCount - replies.length);
  const remainingReplies = hiddenLoadedReplies + hiddenServerReplies;
  const moreLabel =
    previewReplies.length > 0
      ? `Read ${remainingReplies} more ${remainingReplies === 1 ? 'reply' : 'replies'}`
      : `Read ${remainingReplies} ${remainingReplies === 1 ? 'reply' : 'replies'}`;

  const report = (reason: ReportReason) => {
    hideLocally(take.id);
    onReported(take.id);
    void postReport(take.id, reason);
  };

  const loadMore = async () => {
    if (remainingReplies <= 0) return;
    if (allLoaded || hiddenLoadedReplies > 0) {
      setRepliesExpanded(true);
      return;
    }
    const full = await fetchReplies(take.id);
    if (full.length > 0) setReplies(full);
    setAllLoaded(true);
    setRepliesExpanded(true);
  };

  const submitReply = () => {
    const text = replyText.trim().slice(0, MAX_TAKE);
    if (!text) return;
    const optimistic = buildTake(myHandle, take.thread, text, take.matchId ?? null, take.id);
    setReplies((prev) => [...prev, optimistic]);
    setRepliesExpanded(true);
    setReplyText('');
    setReplying(false);
    postTake(optimistic).then(({ take: srv, blocked, rejected }) => {
      if (blocked || rejected) {
        setReplies((prev) => prev.filter((r) => r.id !== optimistic.id));
        return;
      }
      setReplies((prev) => prev.map((r) => (r.id === optimistic.id ? srv : r)));
    });
    broadcastFanReaction(take.matchId ?? null, 'take');
  };

  return (
    <article className={`take${mine ? ' take--mine' : ''}`}>
      <header className="take-head">
        <span className="take-handle">
          {take.handle}
          {mine && <span className="take-you">you</span>}
        </span>
        <span className="take-time">{timeAgo(take.createdAt)}</span>
      </header>
      <p className="take-body">{take.text}</p>
      <footer className="take-foot">
        <button
          className={`appreciate${take.myVote === 'up' ? ' on' : ''}`}
          onClick={() => onAppreciate(take.id)}
          aria-label="Appreciate this take"
        >
          <span className="diamond">♦</span> {take.up.toLocaleString()}
        </button>
        <button className="reply-trigger" onClick={() => setReplying((r) => !r)}>
          Reply
        </button>
        {mine ? (
          <button className="take-delete" onClick={() => onDelete(take.id)}>
            Delete
          </button>
        ) : (
          <button className="report-btn" onClick={() => setReporting((r) => !r)} aria-label="Report take">
            ⚑
          </button>
        )}
      </footer>
      {reporting && (
        <div className="report-row">
          {REPORT_REASONS.map((r) => (
            <button key={r.id} className="chip chip--small" onClick={() => report(r.id)}>
              {r.label}
            </button>
          ))}
        </div>
      )}
      {(previewReplies.length > 0 || remainingReplies > 0) && (
        <div className={`replies${remainingReplies > 0 ? ' replies--has-more' : ''}`}>
          {previewReplies.map((r) => (
            <ReplyRow
              key={r.id}
              reply={r}
              mine={r.handle === myHandle}
              onDelete={(id) => {
                setReplies((prev) => prev.filter((x) => x.id !== id));
                void deleteTake(id);
              }}
            />
          ))}
          {remainingReplies > 0 && (
            <button className="more-replies" onClick={loadMore} aria-expanded={repliesExpanded}>
              <span className="more-replies-count">+{remainingReplies}</span>
              <span>{moreLabel}</span>
            </button>
          )}
        </div>
      )}
      {replying && (
        <div className="reply-composer">
          <div className="composer-note">Reply to {take.handle}</div>
          <div className="reply-composer-row">
            <input
              className="composer-input"
              autoFocus
              value={replyText}
              maxLength={MAX_TAKE}
              onChange={(e) => setReplyText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) submitReply();
                if (e.key === 'Escape') setReplying(false);
              }}
              placeholder="Write a reply…"
            />
            <button
              className={`reply-send${replyText.trim() ? ' ready' : ''}`}
              onClick={submitReply}
              disabled={!replyText.trim()}
              aria-label="Send reply"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 2L11 13M22 2L15 22l-4-9-9-4 20-7z" />
              </svg>
            </button>
          </div>
        </div>
      )}
    </article>
  );
};

/** Appreciation toggle on a top-level take (one positive signal, no downvote). */
function applyAppreciation(takes: Take[], id: string): Take[] {
  return takes.map((t) => {
    if (t.id !== id) return t;
    const was = t.myVote === 'up';
    return { ...t, myVote: was ? null : 'up', up: Math.max(0, was ? t.up - 1 : t.up + 1) };
  });
}

// ── Screen ───────────────────────────────────────────────────────────────────
type Room = 'all' | 'match' | 'TRANSFERS' | 'SEASON' | 'ANALYSIS';

export const TerraceScreen = ({
  threadMatchId,
  selectedRoom,
  onOpenLore,
}: {
  threadMatchId: string | null;
  /** A room requested from elsewhere, such as a future deep-linked topic. */
  selectedRoom?: Room | null;
  onOpenEntry?: (id: string) => void;
  onOpenLore?: (matchId: string) => void;
}) => {
  const match = useFeed(FEEDS.match);
  const fixtures = useFeed(FEEDS.fixtures);
  const lore = useFeed(FEEDS.lore);
  const nextThreadFixture = useMemo(() => {
    const now = Date.now();
    return fixtures.data.fixtures
      .filter((f) => f.status !== 'postponed' && f.status !== 'ft' && Date.parse(f.kickoffUtc) > now - 90 * 60_000)
      .sort((a, b) => Date.parse(a.kickoffUtc) - Date.parse(b.kickoffUtc))[0] ?? null;
  }, [fixtures.data.fixtures]);
  const activeMatchId = threadMatchId ?? (match.data.phase === 'ft' ? nextThreadFixture?.id : null) ?? match.data.matchId;
  const matchOn = match.data.phase === 'live' || match.data.phase === 'ht';
  // The thread is scoped to a SPECIFIC match — resolve its identity from the
  // fixtures feed (falling back to the live match) so the header names the
  // match you actually opened, not whatever is live.
  const threadFixture = fixtures.data.fixtures.find((f) => f.id === activeMatchId);
  const threadOpponent = threadFixture?.opponent ?? match.data.opponent;
  const threadAway = threadFixture ? threadFixture.venue === 'A' : match.data.venue === 'A';

  const [room, setRoom] = useState<Room>(
    // Default to 'all' (general chat). Only jump to 'match' when the user arrived
    // via an explicit match deep-link (threadMatchId) or when a match is actually
    // live/HT right now (matchOn). A future fixture being visible (nextThreadFixture)
    // is NOT sufficient — defaulting to 'match' pre-match hides the general chat feed
    // (general takes have matchId:null and are filtered out in 'match' room).
    selectedRoom ?? (threadMatchId || matchOn ? 'match' : 'all'),
  );
  const [takes, setTakes] = useState<Take[]>(fallbackTakes);
  const [stubs, setStubs] = useState<TakeStub[]>([]);
  const [dampener, setDampener] = useState<{ player: string } | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(localHidden);
  const [input, setInput] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const live = useRef(true);
  // Set once the user appreciates/composes. An OFFLINE fetch landing after that
  // must not clobber optimistic state with the stale cache; a real server
  // response remains the tie-breaker.
  const dirty = useRef(false);
  const [myHandle, setMyHandle] = useState(getHandle());

  const scoped = room === 'match' ? activeMatchId : null;

  useEffect(() => {
    live.current = true;
    fetchTakes(scoped).then(({ takes, stubs, dampener, online }) => {
      if (!live.current) return;
      setStubs(stubs);
      setDampener(dampener);
      if (!online && dirty.current) return;
      setTakes(takes);
    });
    return () => {
      live.current = false;
    };
  }, [scoped]);

  useEffect(() => {
    if (threadMatchId) setRoom('match');
  }, [threadMatchId]);

  // A room requested from another surface wins on arrival; the user can still
  // switch freely afterwards.
  useEffect(() => {
    if (selectedRoom) setRoom(selectedRoom);
  }, [selectedRoom]);

  // Parent replies are rendered only inside their take. If an API/cache/offline
  // queue returns them in the broad take list, keep them out of the main feed.
  const visible = takes.filter((t) => !hidden.has(t.id) && !t.parentId);
  const filtered =
    room === 'all'
      ? visible
      : room === 'match'
        ? // Strictly this match's thread — no generic MATCH chatter leaking in.
          visible.filter((t) => t.matchId === activeMatchId)
        : visible.filter((t) => t.thread === room);

  const handleAppreciate = (id: string) => {
    const current = takes.find((t) => t.id === id);
    if (!current) return;
    dirty.current = true;
    const willBeOn = current.myVote !== 'up';
    setTakes((prev) => applyAppreciation(prev, id));
    appreciate(id, willBeOn).then((res) => {
      if (res && live.current) {
        setTakes((prev) => prev.map((t) => (t.id === id ? { ...t, up: res.up, myVote: res.myVote } : t)));
      }
    });
  };

  const handleReported = (id: string) => {
    setHidden((prev) => new Set(prev).add(id));
    setNotice('Reported — thanks. It’s hidden for you.');
    setTimeout(() => setNotice(null), 2400);
  };

  const handleDelete = (id: string) => {
    dirty.current = true;
    setTakes((prev) => prev.filter((t) => t.id !== id));
    deleteTake(id).then((ok) => {
      if (!ok && live.current) setNotice('Couldn’t delete that — try again.');
    });
  };

  const handleSubmit = () => {
    const text = input.trim().slice(0, MAX_TAKE);
    if (!text) return;
    dirty.current = true;
    const thread: Thread =
      room === 'ANALYSIS' || room === 'TRANSFERS' || room === 'SEASON' ? room : 'MATCH';
    const matchId = room === 'match' ? activeMatchId : null;
    const optimistic = buildTake(myHandle, thread, text, matchId);
    setInput('');
    setTakes((prev) => [optimistic, ...prev]);
    postTake(optimistic).then(({ take, blocked, rejected }) => {
      if (!live.current) return;
      if (blocked || rejected) {
        // Server reached + refused — drop the optimistic take (never strand it).
        setTakes((prev) => prev.filter((t) => t.id !== optimistic.id));
        setNotice(
          blocked
            ? 'That language isn’t for the North Bank.'
            : rejected === 'closed'
              ? 'This match is in the book — read it in the match archive.'
              : rejected === 'cooldown'
                ? 'Easy — give it a moment before the next one.'
                : 'Couldn’t post that — try again.',
        );
        setTimeout(() => setNotice(null), 2800);
        return;
      }
      setTakes((prev) =>
        prev.some((t) => t.id === optimistic.id)
          ? prev.map((t) => (t.id === optimistic.id ? take : t))
          : [take, ...prev],
      );
    });
    broadcastFanReaction(matchId, 'take');
  };

  const rooms: Array<{ id: Room; label: string; hot?: boolean }> = [
    { id: 'all', label: 'All' },
    { id: 'match', label: matchOn ? 'Match thread' : 'Matchday', hot: matchOn },
    { id: 'TRANSFERS', label: 'Transfers' },
    { id: 'SEASON', label: 'Season' },
    { id: 'ANALYSIS', label: 'Analysis' },
  ];

  // A match in the book is CLOSED: once a lore entry exists for this match the
  // live thread has been archived, so the match room swaps from the (now empty)
  // live feed to the "in the book" bridge linking the lore entry. The lore feed
  // is the honest signal — its presence == archived (spec §2, §5).
  const bookEntry =
    room === 'match' && activeMatchId
      ? lore.data.entries.find((e) => e.matchId === activeMatchId) ?? null
      : null;

  return (
    <div className="screen terrace-screen">
      <div className="screen-head">
        <div>
          <h1 className="screen-title">North Bank</h1>
          <p className="screen-sub">Learn, watch, discuss.</p>
        </div>
        <HandleEditor current={myHandle} onChange={setMyHandle} />
      </div>

      <div className="chip-strip" role="tablist" aria-label="Rooms">
        {rooms.map((r) => (
          <button
            key={r.id}
            className={`chip${room === r.id ? ' active' : ''}${r.hot ? ' chip--hot' : ''}`}
            onClick={() => setRoom(r.id)}
            role="tab"
            aria-selected={room === r.id}
          >
            {r.hot && <span className="live-dot pulse" />}
            {r.label}
          </button>
        ))}
      </div>

      {room === 'match' && (
        <Rule
          label={`Arsenal ${threadAway ? '@' : 'v'} ${threadOpponent}`}
          accent="#EF0107"
        />
      )}

      {bookEntry && (
        <InTheBookCard entry={bookEntry} onOpenLore={(id) => onOpenLore?.(id)} />
      )}

      {notice && <div className="terrace-notice">{notice}</div>}

      {room === 'TRANSFERS' && (
        <div className="room-prompt room-prompt--transfers">
          Transfers — talk what&apos;s confirmed. Rumour ≠ fact.
        </div>
      )}

      {room === 'SEASON' && (
        <div className="room-prompt">
          Season — how are we tracking?
        </div>
      )}

      {!bookEntry && (
      <div className="take-feed">
        {filtered.map((take) => (
          <TakeCard
            key={take.id}
            take={take}
            mine={take.handle === myHandle}
            myHandle={myHandle}
            onAppreciate={handleAppreciate}
            onReported={handleReported}
            onDelete={handleDelete}
          />
        ))}
        {stubs.map((s) => (
          <div key={s.id} className="modnote">
            <span>⚑ A take here was hidden — {s.reportCount} fans reported it.</span>
            <span className="why" title="Reported takes are hidden for everyone while reviewed. We keep this note so nothing disappears silently.">
              why?
            </span>
          </div>
        ))}
        {filtered.length === 0 && stubs.length === 0 && (
          <EmptyNote>
            {room === 'match' ? 'Nothing in the match thread yet — first take wins.' : 'No takes yet — be first.'}
          </EmptyNote>
        )}
      </div>
      )}

      {dampener && !bookEntry && room === 'match' && (
        <div className="dampener">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#c2940a" strokeWidth="2" strokeLinecap="round">
            <path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
          </svg>
          <p>
            <b>One player, a lot of takes</b>
            The thread’s filling up about one player right now — keep it about the football, not the man.
          </p>
        </div>
      )}

      {bookEntry ? (
        <div className="compose-hint compose-hint--closed">
          This match is closed — read it in the match archive, or join the North Bank.
        </div>
      ) : (
        <div className="compose">
          <span className="compose-handle">{shortHandle(myHandle)}</span>
            <input
              className="compose-input"
              value={input}
              maxLength={MAX_TAKE}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && handleSubmit()}
              placeholder="Add to the North Bank — what did you see?"
            />
            {input.length > MAX_TAKE - 60 && (
              <span className={`compose-count${input.length >= MAX_TAKE ? ' compose-count--max' : ''}`}>
                {MAX_TAKE - input.length}
              </span>
            )}
            <button
              className={`compose-send${input.trim() ? ' ready' : ''}`}
              onClick={handleSubmit}
              aria-label="Post take"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 2L11 13M22 2L15 22l-4-9-9-4 20-7z" />
              </svg>
            </button>
        </div>
      )}
    </div>
  );
};
