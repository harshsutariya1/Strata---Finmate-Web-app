import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, CloudOff, Loader2, Send, ShieldCheck, Trash2 } from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { buildPrivacyStrippedAIContext } from '../lib/analytics';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { ChartSpec, formatMonthLabel } from '../types/finance';
import { InlineReportChart } from './InlineReportChart';

const STARTER_PROMPTS = [
  'Generate a visual spending trend report over the last 4 months',
  'Break down my top spending categories and credit card usage this month',
  'Which recurring subscriptions cost me the most right now?',
  'Where can I realistically cut 15% of my monthly spending?',
];

interface AnalystViewProps {
  activeMonth: string;
}

export const AnalystView: React.FC<AnalystViewProps> = ({ activeMonth }) => {
  const {
    profile,
    accounts,
    transactions,
    budgets,
    chatMessages,
    appendChatMessage,
    clearChatHistory,
  } = useVault();
  const isOnline = useOnlineStatus();

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [ephemeralExtras, setEphemeralExtras] = useState<
    Record<string, { highlights: string[]; followUps: string[] }>
  >({});
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const financialContext = useMemo(
    () =>
      buildPrivacyStrippedAIContext(
        transactions,
        accounts,
        budgets,
        activeMonth,
        profile.monthlyBudget
      ),
    [transactions, accounts, budgets, activeMonth, profile.monthlyBudget]
  );

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages.length, sending]);

  const sendQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || sending) return;
    if (!isOnline) {
      setError('You are currently offline. Reconnect to query the AI financial analyst — your previous reports remain viewable above.');
      return;
    }

    setError('');
    setInput('');
    setSending(true);

    try {
      await appendChatMessage('user', question, null);

      const historyPayload = chatMessages.slice(-6).map((m) => ({
        role: m.role,
        text: m.text,
      }));

      const res = await fetch('/api/ai/chat-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question,
          currency: profile.currency,
          history: historyPayload,
          financialContext,
        }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `Analyst service returned HTTP ${res.status}.`);
      }

      const data = (await res.json()) as {
        answer: string;
        highlights?: string[];
        followUps?: string[];
        chartSpec?: ChartSpec | null;
      };

      await appendChatMessage('assistant', data.answer, data.chartSpec ?? null, {
        highlights: data.highlights,
        followUps: data.followUps,
      });

      if ((data.highlights && data.highlights.length > 0) || (data.followUps && data.followUps.length > 0)) {
        setEphemeralExtras((prev) => ({
          ...prev,
          [data.answer.slice(0, 48)]: {
            highlights: data.highlights || [],
            followUps: data.followUps || [],
          },
        }));
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not reach the AI financial analyst. Please try again.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-11.5rem)] lg:h-[calc(100vh-8.5rem)] rounded-2xl border border-[#E5E7EB] dark:border-[#23272B] bg-white dark:bg-[#111315] overflow-hidden">
      {/* Header Bar */}
      <div className="px-5 py-3.5 border-b border-[#E5E7EB] dark:border-[#23272B] flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#111315] dark:text-[#F4F5F6]">
            Financial Intelligence Analyst
          </h2>
          <p className="text-xs text-[#5C636E] dark:text-[#8E959E] flex items-center gap-1.5 mt-0.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>
              Privacy-stripped ledger context ({formatMonthLabel(activeMonth)}) · Zero account numbers sent
            </span>
          </p>
        </div>
        {chatMessages.length > 0 && (
          <button
            type="button"
            onClick={() => void clearChatHistory()}
            className="min-h-[36px] px-3 inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#23272B] text-xs font-medium text-[#5C636E] dark:text-[#8E959E] hover:text-red-500 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
        )}
      </div>

      {/* Chat Thread */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {chatMessages.length === 0 ? (
          <div className="max-w-xl mx-auto py-8 text-center">
            <div className="w-11 h-11 rounded-2xl border border-[#E5E7EB] dark:border-[#23272B] bg-[#FAFAFA] dark:bg-[#090A0B] flex items-center justify-center mx-auto text-emerald-500">
              <BarChart3 className="w-5 h-5" />
            </div>
            <h3 className="mt-4 text-base font-semibold text-[#111315] dark:text-[#F4F5F6]">
              Ask anything about your spending habits
            </h3>
            <p className="mt-1.5 text-sm text-[#5C636E] dark:text-[#8E959E] leading-relaxed">
              Query your real transactions, inspect category and credit spending, detect subscription drift, or generate custom visual spending trend charts directly inside the conversation.
            </p>

            <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendQuestion(prompt)}
                  disabled={sending}
                  className="rounded-xl border border-[#E5E7EB] dark:border-[#23272B] bg-[#FAFAFA] dark:bg-[#090A0B] hover:border-emerald-500/60 p-3.5 text-xs font-medium text-[#111315] dark:text-[#F4F5F6] transition-colors cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          chatMessages.map((msg) => {
            const extras =
              msg.highlights || msg.followUps
                ? { highlights: msg.highlights || [], followUps: msg.followUps || [] }
                : ephemeralExtras[msg.text.slice(0, 48)];

            return (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-2xl rounded-2xl px-4 py-3.5 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[#111315] dark:bg-[#F4F5F6] text-white dark:text-[#090A0B]'
                      : 'w-full border border-[#E5E7EB] dark:border-[#23272B] bg-white dark:bg-[#14171A] text-[#111315] dark:text-[#F4F5F6]'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{msg.text}</p>

                  {msg.role === 'assistant' && extras && extras.highlights.length > 0 && (
                    <ul className="mt-3 space-y-1.5 border-t border-[#E5E7EB] dark:border-[#23272B] pt-3 text-xs text-[#5C636E] dark:text-[#A0A8B0]">
                      {extras.highlights.map((h, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="font-mono text-emerald-500">0{i + 1}</span>
                          <span>{h}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {msg.role === 'assistant' && msg.chartSpec && (
                    <InlineReportChart spec={msg.chartSpec} currency={profile.currency} />
                  )}

                  {msg.role === 'assistant' && extras && extras.followUps.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-[#E5E7EB] dark:border-[#23272B] flex flex-wrap gap-2">
                      {extras.followUps.map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => void sendQuestion(f)}
                          disabled={sending}
                          className="text-left rounded-lg border border-[#E5E7EB] dark:border-[#23272B] bg-[#FAFAFA] dark:bg-[#090A0B] hover:border-emerald-500/60 px-2.5 py-1.5 text-xs text-[#111315] dark:text-[#F4F5F6] transition-colors cursor-pointer"
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {sending && (
          <div className="flex justify-start">
            <div className="inline-flex items-center gap-2.5 rounded-2xl border border-[#E5E7EB] dark:border-[#23272B] bg-[#FAFAFA] dark:bg-[#090A0B] px-4 py-3 text-xs text-[#5C636E] dark:text-[#8E959E]">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
              Analyzing ledger figures and building visual report...
            </div>
          </div>
        )}

        <div ref={scrollEndRef} />
      </div>

      {/* Input Composer */}
      <div className="p-3.5 sm:p-4 border-t border-[#E5E7EB] dark:border-[#23272B] bg-[#FAFAFA] dark:bg-[#0D0F11]">
        {error && (
          <p className="mb-2.5 text-xs text-red-500" role="alert">
            {error}
          </p>
        )}
        {!isOnline && (
          <div className="mb-2.5 flex items-center gap-1.5 text-xs text-amber-500">
            <CloudOff className="w-3.5 h-3.5" />
            Offline mode active — reconnect to run new AI queries.
          </div>
        )}
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={sending || !isOnline}
            maxLength={800}
            placeholder="Ask about spending trends, categories, or request a visual chart..."
            aria-label="Ask financial analyst"
            className="flex-1 min-h-[46px] rounded-xl border border-[#E5E7EB] dark:border-[#23272B] bg-white dark:bg-[#111315] px-4 text-sm text-[#111315] dark:text-[#F4F5F6] placeholder:text-[#8E959E] focus:outline-none focus:border-emerald-500 disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={sending || !input.trim() || !isOnline}
            aria-label="Send query"
            className="min-h-[46px] min-w-[46px] px-4 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 dark:bg-emerald-500 text-white dark:text-[#090A0B] text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-40 cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Ask</span>
          </button>
        </form>
      </div>
    </div>
  );
};
