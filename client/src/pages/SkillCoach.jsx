import React, { useState, useRef, useEffect } from 'react';
import { Bot, Send, AlertCircle, Wrench, ShieldAlert, Sparkles } from 'lucide-react';
import api from '../api/client';

const QUICK_PROMPTS = [
  'Summarize my latest skill gaps',
  'Do I have strong React or Node.js evidence?',
  'Check my quiz assessment history',
  'What should I learn next?'
];

const MAX_CHARS = 800;

export default function SkillCoach() {
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: 'Hello! I am your SkillTwin AI Skill Coach. Ask me about your recorded skills, evidence backing, latest gap report, quiz history, or learning resources.\n\nThis is a guide, not an official decision.',
      mode: 'rules',
      toolsUsed: []
    }
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  async function sendMessage(textToSend) {
    const trimmed = String(textToSend || '').trim();
    if (!trimmed || loading) return;
    if (trimmed.length > MAX_CHARS) {
      setError(`Message must be ${MAX_CHARS} characters or fewer.`);
      return;
    }

    setError('');
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', text: trimmed }]);
    setLoading(true);

    try {
      const res = await api.post('/coach', { message: trimmed });
      const payload = res.data || res;
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: payload.answer || 'No response returned. This is a guide, not an official decision.',
          mode: payload.mode || 'rules',
          toolsUsed: Array.isArray(payload.toolsUsed) ? payload.toolsUsed : []
        }
      ]);
    } catch (err) {
      setError(err.message || 'Skill Coach could not process your request right now.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    sendMessage(input);
  }

  return (
    <div className="max-w-4xl mx-auto flex flex-col h-[calc(100vh-8.5rem)] space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight flex items-center gap-2">
            <Bot className="w-6 h-6 text-[#A3E635]" />
            <span>AI Skill Coach</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Evidence-grounded coaching powered strictly by your profile, gap reports, quizzes, and curated resources.
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#141A14] border border-[#233827] text-[11px] text-slate-300 self-start sm:self-auto">
          <ShieldAlert className="w-3.5 h-3.5 text-[#A3E635] shrink-0" />
          <span>This is a guide, not an official decision.</span>
        </div>
      </div>

      {/* Starter Prompt Chips */}
      <div className="flex flex-wrap gap-2">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => sendMessage(q)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#121822] border border-[#1E293B] text-[11px] text-slate-300 hover:border-[#A3E635] hover:text-[#A3E635] transition-colors disabled:opacity-50"
          >
            <Sparkles className="w-3 h-3 text-[#A3E635]" />
            <span>{q}</span>
          </button>
        ))}
      </div>

      {/* Error Alert */}
      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Chat Messages Area */}
      <div className="flex-1 bg-[#121822] border border-[#1E293B] rounded-2xl p-4 sm:p-6 overflow-y-auto space-y-4">
        {messages.map((msg, idx) => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={idx}
              className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[85%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-xs leading-relaxed whitespace-pre-line ${
                  isUser
                    ? 'bg-[#A3E635] text-black font-medium rounded-br-sm'
                    : 'bg-[#0E1318] border border-[#1E293B] text-slate-200 rounded-bl-sm'
                }`}
              >
                {msg.text}
              </div>

              {!isUser && (
                <div className="flex items-center gap-2 mt-1.5 px-1 flex-wrap">
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#0E1318] border border-[#1E293B] text-slate-400">
                    mode: {msg.mode || 'rules'}
                  </span>
                  {Array.isArray(msg.toolsUsed) && msg.toolsUsed.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded bg-[#182619] border border-[#2E4A28] text-[#A3E635]">
                      <Wrench className="w-2.5 h-2.5" />
                      <span>Tools: {msg.toolsUsed.join(', ')}</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {loading && (
          <div className="flex items-start">
            <div className="bg-[#0E1318] border border-[#1E293B] rounded-2xl rounded-bl-sm px-4 py-3 text-xs text-slate-400 flex items-center gap-2">
              <div className="w-3.5 h-3.5 border-2 border-[#A3E635] border-t-transparent rounded-full animate-spin" />
              <span>Checking your skills, evidence, and reports...</span>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <form onSubmit={handleSubmit} className="bg-[#121822] border border-[#1E293B] rounded-2xl p-3 space-y-2">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            maxLength={MAX_CHARS}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about your gaps, evidence, quizzes, or next steps..."
            className="flex-1 bg-[#0B0F14] border border-[#1E293B] text-xs text-white px-3.5 py-2.5 rounded-xl focus:outline-none focus:border-[#A3E635]"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#A3E635] text-black font-bold text-xs hover:bg-[#BEF264] disabled:opacity-50 transition-colors shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Ask Coach</span>
          </button>
        </div>
        <div className="flex justify-between items-center text-[10px] text-slate-500 px-1">
          <span>Answers are restricted to your own SkillTwin records.</span>
          <span className="font-mono">{input.length}/{MAX_CHARS}</span>
        </div>
      </form>
    </div>
  );
}
