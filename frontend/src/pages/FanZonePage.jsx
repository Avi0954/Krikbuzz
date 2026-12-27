import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowDown,
  Loader2,
  MessageSquare,
  Radio,
  Send,
  Wifi,
  WifiOff,
} from "lucide-react";
import { sendChatMessage } from "../api/matches.js";
import { MatchSubNav } from "../components/match/index.js";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  RowSkeleton,
} from "../components/ui/index.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useMatchStream } from "../context/MatchStreamContext.jsx";

const MAX_CHARS = 500;

function initials(name = "") {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0] || "")
      .join("")
      .toUpperCase() || "F"
  );
}

function formatTime(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function friendlyChatError(err) {
  const status = err?.status;
  if (status === 401) {
    return "Please sign in to join the conversation.";
  }
  if (status === 429) {
    return "You are sending messages too quickly. Please wait a few seconds before trying again.";
  }
  if (status === 422) {
    return "Your message could not be posted because it did not meet community guidelines.";
  }
  if (status === 503) {
    return "Moderation is temporarily unavailable. Please try again in a moment.";
  }
  return "Unable to send your message right now. Please try again.";
}

export default function FanZonePage() {
  const { id = "demo" } = useParams();
  const { user, isAuthenticated } = useAuth();
  const {
    match,
    balls,
    chatMessages,
    appendChatMessage,
    loading,
    error,
    connectionState,
    retry,
  } = useMatchStream();

  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);
  const [hasUnread, setHasUnread] = useState(false);

  const scrollContainerRef = useRef(null);
  const isNearBottomRef = useRef(true);

  const scrollToBottom = useCallback((behavior = "smooth") => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    isNearBottomRef.current = true;
    setHasUnread(false);
  }, []);

  // Merge persisted chat messages + recent highlight system events chronologically.
  const timelineItems = useMemo(() => {
    const chatItems = chatMessages.map((msg) => ({
      kind: "chat",
      key: `chat-${msg.id}`,
      id: msg.id,
      userId: msg.user_id,
      userName: msg.user_name,
      text: msg.text,
      createdAt: msg.created_at,
      ts: new Date(msg.created_at || 0).getTime(),
    }));

    const highlightBalls = balls
      .filter((b) => b.is_wicket || b.runs_off_bat === 4 || b.runs_off_bat === 6)
      .slice(-15)
      .map((ball) => {
        const badge = ball.is_wicket
          ? "WICKET"
          : ball.runs_off_bat === 6
            ? "SIX"
            : "FOUR";
        return {
          kind: "system",
          key: `sys-${ball.seq}`,
          badge,
          tone: ball.is_wicket ? "danger" : "accent",
          text: ball.is_wicket
            ? `${ball.batter} is out (${ball.wicket_type || "wicket"}) off ${ball.bowler}`
            : `${ball.batter} hits a ${badge} off ${ball.bowler}`,
          createdAt: ball.created_at,
          ts: new Date(ball.created_at || 0).getTime(),
        };
      });

    return [...chatItems, ...highlightBalls].sort((a, b) => a.ts - b.ts);
  }, [chatMessages, balls]);

  useEffect(() => {
    if (isNearBottomRef.current) {
      window.requestAnimationFrame(() => scrollToBottom("auto"));
    } else if (timelineItems.length > 0) {
      setHasUnread(true);
    }
  }, [timelineItems.length, scrollToBottom]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distance < 80;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) setHasUnread(false);
  };

  const handleSend = async (event) => {
    event?.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned || sending || !isAuthenticated) return;
    if (cleaned.length > MAX_CHARS) {
      setSendError(`Message must be ${MAX_CHARS} characters or fewer.`);
      return;
    }

    setSending(true);
    setSendError(null);
    try {
      const saved = await sendChatMessage(id, cleaned);
      appendChatMessage(saved);
      setDraft("");
      scrollToBottom("smooth");
    } catch (err) {
      setSendError(friendlyChatError(err));
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="space-y-6 animate-fade-up">
      <header className="flex flex-col gap-3 border-b border-line pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">
            Fan Community
          </p>
          <h1 className="font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            STADIUM LOUNGE
          </h1>
          <p className="mt-1 text-xs text-muted">
            {match ? match.title : `Match ID: ${id}`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {connectionState === "live" ? (
            <Badge variant="accent">
              <Wifi className="h-3 w-3" />
              Live Connected
            </Badge>
          ) : connectionState === "reconnecting" ||
            connectionState === "connecting" ? (
            <Badge variant="warning">
              <Radio className="h-3 w-3 animate-pulse" />
              {connectionState === "reconnecting" ? "Reconnecting" : "Connecting"}
            </Badge>
          ) : (
            <Badge variant="danger">
              <WifiOff className="h-3 w-3" />
              Offline
            </Badge>
          )}
        </div>
      </header>

      <MatchSubNav matchId={id} />

      <section className="relative flex h-[60vh] min-h-[420px] flex-col overflow-hidden rounded-md border border-line bg-surface">
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="kb-scroll flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-5"
        >
          {loading ? (
            <RowSkeleton count={5} />
          ) : error ? (
            <ErrorState
              title="Stadium Lounge unavailable"
              description={error}
              onRetry={retry}
            />
          ) : timelineItems.length === 0 ? (
            <EmptyState
              icon={MessageSquare}
              title="Lounge is quiet"
              description="Be the first fan to react to the match."
              className="border-0 bg-transparent py-16"
            />
          ) : (
            timelineItems.map((item) => {
              if (item.kind === "system") {
                return (
                  <div key={item.key} className="flex justify-center py-1">
                    <div
                      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs ${
                        item.tone === "danger"
                          ? "border-danger/40 bg-danger/10 text-danger"
                          : "border-accent/40 bg-accent/10 text-accent"
                      }`}
                    >
                      <span className="font-semibold uppercase tracking-wider">
                        {item.badge}
                      </span>
                      <span className="text-ink/85">{item.text}</span>
                    </div>
                  </div>
                );
              }

              const isMe = user && item.userId === user.id;
              return (
                <div
                  key={item.key}
                  className={`flex gap-2.5 ${isMe ? "flex-row-reverse" : ""}`}
                >
                  <span
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border font-display text-[10px] font-bold ${
                      isMe
                        ? "border-accent bg-accent text-bg"
                        : "border-line bg-elevated text-ink"
                    }`}
                    aria-hidden="true"
                  >
                    {initials(item.userName)}
                  </span>

                  <div
                    className={`max-w-[82%] space-y-1 sm:max-w-[70%] ${
                      isMe ? "items-end text-right" : ""
                    }`}
                  >
                    <div
                      className={`flex items-center gap-2 text-[11px] text-muted ${
                        isMe ? "justify-end" : ""
                      }`}
                    >
                      <span className="font-medium text-ink/90">
                        {isMe ? "You" : item.userName}
                      </span>
                      <span className="font-tabular">
                        {formatTime(item.createdAt)}
                      </span>
                    </div>
                    <p
                      className={`rounded-md border px-3.5 py-2 text-left text-sm leading-relaxed ${
                        isMe
                          ? "border-accent/40 bg-accent/12 text-ink"
                          : "border-line bg-elevated text-ink"
                      }`}
                    >
                      {item.text}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {hasUnread && (
          <button
            type="button"
            onClick={() => scrollToBottom("smooth")}
            className="absolute bottom-24 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-full border border-accent bg-bg px-3.5 py-1.5 text-xs font-semibold text-accent transition-colors hover:bg-elevated"
          >
            New messages
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
        )}

        <div className="border-t border-line bg-bg px-4 py-3 sm:px-5">
          {sendError && (
            <p
              role="alert"
              className="mb-2 rounded border border-danger/30 bg-danger/10 px-3 py-1.5 text-xs text-danger"
            >
              {sendError}
            </p>
          )}

          {isAuthenticated ? (
            <form onSubmit={handleSend} className="space-y-1.5">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={handleKeyDown}
                  maxLength={MAX_CHARS}
                  disabled={sending}
                  placeholder="Share your reaction to the match…"
                  aria-label="Chat message"
                  className="h-11 flex-1 rounded-md border border-line bg-surface px-3.5 text-sm text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none disabled:opacity-50"
                />
                <Button
                  type="submit"
                  size="lg"
                  disabled={sending || !draft.trim()}
                  aria-label="Send message"
                  className="h-11 px-4"
                >
                  {sending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  <span className="hidden sm:inline">Send</span>
                </Button>
              </div>
              <div className="flex items-center justify-between text-[11px] text-muted">
                <span>Press Enter to send · AI-moderated</span>
                <span className="font-tabular">
                  {draft.length}/{MAX_CHARS}
                </span>
              </div>
            </form>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 py-1">
              <p className="text-sm text-muted">
                Sign in to post messages in the Stadium Lounge.
              </p>
              <Link to="/login" state={{ from: `/match/${id}/fans` }}>
                <Button size="sm">Log in to chat</Button>
              </Link>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
