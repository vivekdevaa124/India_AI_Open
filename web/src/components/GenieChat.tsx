import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { streamGenieChat } from '../api';
import type { CartSummary, ChatMessage, ToolTraceEvent, User } from '../types';
import { ToolTraceCard } from './ToolTraceCard';

interface Props {
  user: User;
  agentMode: string;
  messages: ChatMessage[];
  onMessagesChange: (updater: (prev: ChatMessage[]) => ChatMessage[]) => void;
  onCartUpdate: (cart: CartSummary) => void;
  onModeUpdate?: (mode: string) => void;
  onOpenOrders: () => void;
}

const QUICK_PROMPTS = [
  'What dishes are available right now?',
  'Order something spicy under ₹300 in 30 minutes',
  'Mujhe kuch teekha veg khana chahiye 300 ke andar',
  'Make it two',
  'Swap the paneer for something less spicy',
  'Order 10 paneer biryanis for the office',
  'Something nice',
  'I want prawn curry',
  'Track my order',
];

function formatSimpleMarkdown(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em class="text-zinc-600">$1</em>')
    .replace(/\n/g, '<br/>');
}

export function GenieChat({
  user,
  agentMode,
  messages,
  onMessagesChange,
  onCartUpdate,
  onModeUpdate,
  onOpenOrders,
}: Props) {
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [liveTools, setLiveTools] = useState<ToolTraceEvent[]>([]);
  const [liveDraft, setLiveDraft] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceOut, setVoiceOut] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<unknown>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, liveDraft, liveTools]);

  function speakText(text: string) {
    if (!voiceOut || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const plain = text.replace(/\*\*/g, '').replace(/\*/g, '').replace(/[🎉🛑⚠️🛡️💡]/g, '');
      const utter = new SpeechSynthesisUtterance(plain.slice(0, 420));
      utter.lang = 'en-IN';
      utter.rate = 1.02;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore synthesis errors
    }
  }

  function toggleVoiceInput() {
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
    };

    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) {
      alert('Voice input requires Chrome/Edge Web Speech API support.');
      return;
    }

    if (listening && recognitionRef.current) {
      (recognitionRef.current as { stop: () => void }).stop();
      setListening(false);
      return;
    }

    const rec = new Rec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  }

  async function sendMessage(textOverride?: string) {
    const text = (textOverride ?? input).trim();
    if (!text || streaming) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
    };

    const historySnapshot = [...messages];
    onMessagesChange((prev) => [...prev, userMsg]);
    setInput('');
    setStreaming(true);
    setLiveTools([]);
    setLiveDraft('');

    const toolsCollected: ToolTraceEvent[] = [];

    await streamGenieChat(text, historySnapshot, {
      onTool: (trace) => {
        toolsCollected.push(trace);
        setLiveTools([...toolsCollected]);
      },
      onDelta: (chunk) => {
        setLiveDraft((prev) => prev + chunk);
      },
      onDone: (payload) => {
        const botMsg: ChatMessage = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: payload.reply,
          timestamp: new Date().toISOString(),
          tool_calls: payload.tool_calls || toolsCollected,
          confirmation: payload.confirmation,
          clarifying: payload.clarifying,
          latency_ms: payload.latency_ms,
          mode: payload.mode,
        };
        onMessagesChange((prev) => [...prev, botMsg]);
        setLiveTools([]);
        setLiveDraft('');
        setStreaming(false);
        if (payload.mode && onModeUpdate) onModeUpdate(payload.mode);
        if (payload.cart) onCartUpdate(payload.cart);
        speakText(payload.reply);
      },
      onError: (msg) => {
        onMessagesChange((prev) => [
          ...prev,
          {
            id: `e_${Date.now()}`,
            role: 'assistant',
            content: `Sorry, something went wrong: ${msg}`,
            timestamp: new Date().toISOString(),
          },
        ]);
        setLiveTools([]);
        setLiveDraft('');
        setStreaming(false);
      },
    });
  }

  return (
    <div className="flex h-full flex-col rounded-2xl border border-zinc-200/80 bg-white/90 shadow-sm backdrop-blur-sm overflow-hidden">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 bg-gradient-to-r from-orange-50/80 via-white to-amber-50/40 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-sm">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-zinc-900">Genie AI Concierge</h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 border border-emerald-200">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                MCP Live
              </span>
            </div>
            <p className="text-[11px] text-zinc-500">
              Engine: <span className="font-mono text-zinc-700">{agentMode}</span> · Speaks English &amp; Hinglish
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setVoiceOut((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
            voiceOut
              ? 'border-orange-300 bg-orange-50 text-orange-700'
              : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
          }`}
          title="Toggle spoken responses"
        >
          {voiceOut ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
          {voiceOut ? 'Voice On' : 'Voice Off'}
        </button>
      </div>

      {/* Chat Stream */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 scrollbar-thin">
        {messages.map((msg, idx) => {
          const isUser = msg.role === 'user';
          const isLatestConfirmation =
            msg.confirmation &&
            idx === messages.length - 1 &&
            !streaming;

          return (
            <div
              key={msg.id}
              className={`flex flex-col gap-2 animate-fade-up ${isUser ? 'items-end' : 'items-start'}`}
            >
              {/* Visible MCP tool trace cards */}
              {!isUser && msg.tool_calls && msg.tool_calls.length > 0 && (
                <div className="w-full max-w-[90%] space-y-1.5">
                  <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    <ShieldCheck className="h-3 w-3 text-emerald-600" />
                    {msg.tool_calls.length} MCP Tool Call{msg.tool_calls.length > 1 ? 's' : ''}
                    {msg.latency_ms ? ` · ${msg.latency_ms}ms` : ''}
                  </div>
                  {msg.tool_calls.map((tc) => (
                    <ToolTraceCard key={tc.id} trace={tc} />
                  ))}
                </div>
              )}

              <div
                className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-xs ${
                  isUser
                    ? 'bg-zinc-900 text-white rounded-br-sm'
                    : 'bg-[#f8f5f1] text-zinc-800 border border-zinc-200/70 rounded-bl-sm'
                }`}
              >
                <div
                  dangerouslySetInnerHTML={{
                    __html: formatSimpleMarkdown(msg.content),
                  }}
                />
                {!isUser && msg.clarifying && (
                  <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-amber-100/80 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                    <Sparkles className="h-3 w-3" /> Clarifying question
                  </div>
                )}
              </div>

              {/* Actionable Confirmation Card */}
              {isLatestConfirmation && msg.confirmation && (
                <div className="w-full max-w-[88%] rounded-xl border border-orange-200 bg-orange-50/80 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-orange-900 flex items-center gap-1.5">
                      {msg.confirmation.requires_high_value_confirmation ? (
                        <AlertTriangle className="h-4 w-4 text-rose-600" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4 text-orange-600" />
                      )}
                      Order Preview Ready
                    </span>
                    <span className="font-mono text-[10px] text-orange-700">
                      {msg.confirmation.confirmation_id}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        sendMessage(
                          msg.confirmation!.requires_high_value_confirmation
                            ? `yes, confirm ₹${msg.confirmation!.total}`
                            : 'yes',
                        )
                      }
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition ${
                        msg.confirmation.requires_high_value_confirmation
                          ? 'bg-rose-600 hover:bg-rose-700'
                          : 'bg-orange-600 hover:bg-orange-700'
                      }`}
                    >
                      {msg.confirmation.requires_high_value_confirmation
                        ? `Yes, Confirm ₹${msg.confirmation.total}`
                        : `Yes, Place Order (₹${msg.confirmation.total})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => sendMessage('clear my cart')}
                      className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {!isUser && /Order\s+\*\*ORD_/.test(msg.content) && /placed|place ho gaya/i.test(msg.content) && (
                <button
                  type="button"
                  onClick={onOpenOrders}
                  className="text-xs font-semibold text-orange-600 hover:underline"
                >
                  Open Live Order Tracker →
                </button>
              )}
            </div>
          );
        })}

        {/* Active streaming state */}
        {streaming && (
          <div className="flex flex-col items-start gap-2 animate-fade-up">
            {liveTools.length > 0 && (
              <div className="w-full max-w-[90%] space-y-1.5">
                {liveTools.map((tc) => (
                  <ToolTraceCard key={tc.id} trace={tc} />
                ))}
              </div>
            )}
            <div className="max-w-[88%] rounded-2xl rounded-bl-sm border border-orange-200/70 bg-orange-50/40 px-4 py-3 text-sm text-zinc-800">
              {liveDraft ? (
                <span
                  dangerouslySetInnerHTML={{ __html: formatSimpleMarkdown(liveDraft) }}
                />
              ) : (
                <span className="inline-flex items-center gap-2 text-xs text-zinc-500">
                  <span className="h-2 w-2 rounded-full bg-orange-500 animate-ping" />
                  Calling Twiggy MCP tools safely…
                </span>
              )}
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Quick Prompts */}
      <div className="border-t border-zinc-100 bg-zinc-50/60 px-4 py-2">
        <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={streaming}
              onClick={() => sendMessage(q)}
              className="shrink-0 rounded-full border border-zinc-200 bg-white px-3 py-1 text-[11px] font-medium text-zinc-700 transition hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700 disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="flex items-center gap-2 border-t border-zinc-100 bg-white p-3"
      >
        <button
          type="button"
          onClick={toggleVoiceInput}
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition ${
            listening
              ? 'border-rose-300 bg-rose-50 text-rose-600 animate-pulse'
              : 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-orange-300 hover:text-orange-600'
          }`}
          title={listening ? 'Stop listening' : 'Voice order (Web Speech API)'}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>

        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={`Ask Genie in English or Hinglish (${user.city} · ${user.diet})…`}
          className="flex-1 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 text-sm outline-none transition focus:border-orange-400 focus:bg-white focus:ring-2 focus:ring-orange-100"
        />

        <button
          type="submit"
          disabled={streaming || !input.trim()}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-600 text-white transition hover:bg-orange-700 disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
