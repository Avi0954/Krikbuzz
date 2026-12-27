import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import {
  Check,
  Copy,
  Database,
  Loader2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { askMatchQuestion } from "../api/matches.js";
import { MatchSubNav } from "../components/match/index.js";
import { Badge, Button } from "../components/ui/index.js";
import { useMatchStream } from "../context/MatchStreamContext.jsx";
import { useToast } from "../context/ToastContext.jsx";

const SUGGESTED_QUESTIONS = [
  "Who is the top scorer?",
  "What is the current run rate?",
  "How many wickets have fallen?",
  "Which bowler has taken the most wickets?",
  "Summarize the match so far.",
];

const FOLLOW_UP_QUESTIONS = [
  "How many extras have been conceded?",
  "What is the current score and overs?",
  "Who hit the most sixes?",
];

function friendlyAskError(err) {
  if (err?.code === "ECONNABORTED" || /timeout/i.test(err?.message || "")) {
    return "The AI analyst took too long to respond. Please try asking again.";
  }
  if (err?.status === 503) {
    return "The AI analyst is temporarily unavailable. You can still browse live scores and the scorecard.";
  }
  if (err?.status === 404) {
    return "Match data could not be found for this match ID.";
  }
  return "Could not retrieve an answer right now. Please try again.";
}

export default function AskMatchPage() {
  const { id = "demo" } = useParams();
  const toast = useToast();
  const { match } = useMatchStream();

  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [aiStatus, setAiStatus] = useState("ready"); // "ready" | "unavailable"
  const [copiedId, setCopiedId] = useState(null);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);
  const bottomRef = useRef(null);

  const toggleVoiceInput = () => {
    const SpeechRecognition =
      typeof window !== "undefined"
        ? window.SpeechRecognition || window.webkitSpeechRecognition
        : null;
    if (!SpeechRecognition) {
      toast.info("Voice input is not supported in this browser.");
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => setListening(true);
    recognition.onerror = () => {
      setListening(false);
      toast.error("Could not capture voice input.");
    };
    recognition.onend = () => setListening(false);
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) {
        setQuestion(transcript);
        submitQuestion(transcript);
      }
    };
    recognitionRef.current = recognition;
    recognition.start();
  };

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, loading]);

  const submitQuestion = async (rawText) => {
    const cleaned = String(rawText ?? question).trim();
    if (!cleaned || loading) return;

    const userMsg = {
      id: `u-${Date.now()}`,
      role: "user",
      text: cleaned,
    };
    setMessages((prev) => [...prev, userMsg]);
    setQuestion("");
    setLoading(true);

    try {
      const data = await askMatchQuestion(id, cleaned);
      setAiStatus("ready");
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text:
            data?.answer ||
            "I cannot answer that from the available match data.",
          isError: false,
        },
      ]);
    } catch (err) {
      if (err?.status === 503) setAiStatus("unavailable");
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          text: friendlyAskError(err),
          isError: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async (msgId, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(msgId);
      toast.success("Answer copied to clipboard");
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      toast.error("Could not copy answer");
    }
  };

  const handleSubmitForm = (event) => {
    event.preventDefault();
    submitQuestion(question);
  };

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submitQuestion(question);
    }
  };

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Header */}
      <header className="flex flex-col gap-3 border-b border-line pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">
            <Sparkles className="h-3.5 w-3.5" />
            Grounded Match Intelligence
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            ASK THE MATCH
          </h1>
          <p className="mt-1 text-xs text-muted">
            {match ? match.title : `Match ID: ${id}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={aiStatus === "ready" ? "accent" : "warning"}>
            {aiStatus === "ready" ? "Analyst Ready" : "AI Limited"}
          </Badge>
          {messages.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setMessages([])}
              aria-label="Clear conversation"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </Button>
          )}
        </div>
      </header>

      <MatchSubNav matchId={id} />

      {/* Grounding source banner */}
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-surface px-4 py-2.5 text-xs text-muted">
        <Database className="h-3.5 w-3.5 shrink-0 text-accent" />
        <span>
          Every response is grounded strictly in persisted deliveries from
          PostgreSQL. Numerical facts are validated server-side before display.
        </span>
      </div>

      {/* Analyst Workspace */}
      <section className="flex min-h-[460px] flex-col overflow-hidden rounded-md border border-line bg-surface">
        <div className="kb-scroll flex-1 space-y-5 overflow-y-auto px-4 py-6 sm:px-6">
          {messages.length === 0 ? (
            <div className="mx-auto max-w-2xl space-y-6 py-8 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-md border border-accent/40 bg-accent/10 text-accent">
                <Sparkles className="h-6 w-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-2xl font-bold text-ink">
                  Interrogate the live scorecard
                </h2>
                <p className="text-sm text-muted">
                  Ask about top scorers, bowling figures, run rate, extras, or
                  match state. Questions outside stored match data are refused.
                </p>
              </div>

              <div className="flex flex-wrap justify-center gap-2 pt-2">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => submitQuestion(q)}
                    className="rounded-md border border-line bg-elevated px-3.5 py-2 text-left text-xs font-medium text-ink transition-colors hover:border-accent/60 hover:text-accent"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {messages.map((msg) => {
                if (msg.role === "user") {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-md border border-line bg-elevated px-4 py-2.5 text-sm text-ink sm:max-w-[70%]">
                        {msg.text}
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={msg.id} className="flex items-start gap-3 animate-fade-up">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-accent/40 bg-accent/10 text-accent">
                      <Sparkles className="h-4 w-4" />
                    </span>

                    <div
                      className={`max-w-[88%] flex-1 space-y-2.5 rounded-md border px-4 py-3.5 sm:max-w-[78%] ${
                        msg.isError
                          ? "border-warning/40 bg-warning/8"
                          : "border-accent/25 bg-bg"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-accent">
                          {msg.isError ? "Service Notice" : "Match Analyst · Verified DB"}
                        </span>
                        {!msg.isError && (
                          <button
                            type="button"
                            onClick={() => handleCopy(msg.id, msg.text)}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted transition-colors hover:bg-elevated hover:text-ink"
                            aria-label="Copy answer"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="h-3 w-3 text-accent" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                Copy
                              </>
                            )}
                          </button>
                        )}
                      </div>
                      <p className="text-sm leading-relaxed text-ink">
                        {msg.text}
                      </p>
                    </div>
                  </div>
                );
              })}

              {loading && (
                <div className="flex items-start gap-3" role="status" aria-live="polite">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-accent/40 bg-accent/10 text-accent">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <div className="flex items-center gap-2.5 rounded-md border border-line bg-bg px-4 py-3 text-xs text-muted">
                    <span>Verifying match facts</span>
                    <span className="inline-flex items-center gap-1" aria-hidden="true">
                      <span className="kb-typing-dot h-1.5 w-1.5 rounded-full bg-accent" />
                      <span className="kb-typing-dot h-1.5 w-1.5 rounded-full bg-accent" />
                      <span className="kb-typing-dot h-1.5 w-1.5 rounded-full bg-accent" />
                    </span>
                  </div>
                </div>
              )}

              {!loading && messages.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-2">
                  {FOLLOW_UP_QUESTIONS.map((fq) => (
                    <button
                      key={fq}
                      type="button"
                      onClick={() => submitQuestion(fq)}
                      className="rounded border border-line bg-elevated/60 px-2.5 py-1.5 text-[11px] text-muted transition-colors hover:border-accent/50 hover:text-ink"
                    >
                      {fq}
                    </button>
                  ))}
                </div>
              )}
              <div ref={bottomRef} />
            </>
          )}
        </div>

        {/* Input composer */}
        <form
          onSubmit={handleSubmitForm}
          className="border-t border-line bg-bg px-4 py-3 sm:px-6"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={handleKeyDown}
              maxLength={300}
              disabled={loading}
              placeholder="Ask about top scorer, run rate, wickets, or match summary…"
              aria-label="Ask a match question"
              className="h-11 flex-1 rounded-md border border-line bg-surface px-3.5 text-sm text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none disabled:opacity-50"
            />
            <button
              type="button"
              onClick={toggleVoiceInput}
              disabled={loading}
              aria-label={listening ? "Stop voice input" : "Ask by voice"}
              title={listening ? "Listening… click to stop" : "Ask by voice"}
              className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border transition-colors disabled:opacity-50 ${
                listening
                  ? "border-accent bg-accent/15 text-accent animate-pulse"
                  : "border-line bg-surface text-muted hover:border-muted/60 hover:text-ink"
              }`}
            >
              {listening ? (
                <MicOff className="h-4 w-4" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
            </button>
            <Button
              type="submit"
              size="lg"
              disabled={loading || !question.trim()}
              className="h-11 px-4"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span className="hidden sm:inline">Ask</span>
            </Button>
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted">
            <span>Grounded in PostgreSQL deliveries · No invented stats</span>
            <span className="font-tabular">{question.length}/300</span>
          </div>
        </form>
      </section>
    </div>
  );
}
