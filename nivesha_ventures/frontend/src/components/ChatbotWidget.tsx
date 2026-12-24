import React, { useState, useRef, useEffect } from 'react';
import { User, AIChatMessage } from '../shared/types';
import { Api } from '../shared/api';

type ChatPerspective = 'AUTO' | 'FOUNDER' | 'INVESTOR' | 'BOTH';

interface ChatbotWidgetProps {
  currentUser: User | null;
  selectedVentureId?: string | null;
  onSelectVenture?: (ventureId: string) => void;
  compactOnLanding?: boolean;
}

const getInitialGreeting = (user: User | null): string => {
  if (user?.role === 'FOUNDER') {
    return `Hi ${user.full_name}, I can help you structure your raise, understand investor expectations, or check platform rules.`;
  }
  if (user?.role === 'INVESTOR') {
    return `Hi ${user.full_name}, ask me about vetted ventures, ticket fit, or how founders structure deals.`;
  }
  return `Welcome to Nivesha Ventures. Sign in to explore ventures, perspectives, or platform rules.`;
};

const getInitialActions = (user: User | null): string[] => {
  if (user?.role === 'FOUNDER') {
    return [
      'Should I offer debt or equity?',
      'What do investors check first?',
      'What is the ₹10L baseline?',
    ];
  }
  return [
    'I have ₹5L to invest — what fits?',
    'Which deals have verified GST?',
    'How does matching work?',
  ];
};

/** Renders **bold** spans cleanly and strips raw markdown headings/brackets. */
const renderFormattedMessage = (text: string) => {
  const cleaned = text
    .replace(/^#{1,4}\s+/gm, '')
    .replace(/\[([A-Z_]+)\]/g, (_, code) =>
      code.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c: string) => c.toUpperCase())
    );

  return cleaned.split('\n').map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <div key={lineIdx} style={{ marginBottom: line.trim() === '' ? '6px' : '3px' }}>
        {parts.map((part, pIdx) => {
          if (part.startsWith('**') && part.endsWith('**')) {
            return <strong key={pIdx} style={{ fontWeight: 600, color: 'inherit' }}>{part.slice(2, -2)}</strong>;
          }
          return <span key={pIdx}>{part}</span>;
        })}
      </div>
    );
  });
};

export const ChatbotWidget: React.FC<ChatbotWidgetProps> = ({
  currentUser,
  selectedVentureId,
  onSelectVenture,
  compactOnLanding = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [perspective, setPerspective] = useState<ChatPerspective>('AUTO');
  const [messages, setMessages] = useState<AIChatMessage[]>([
    { role: 'assistant', content: getInitialGreeting(currentUser) },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [suggestedActions, setSuggestedActions] = useState<string[]>(getInitialActions(currentUser));
  const [recommendedVentureIds, setRecommendedVentureIds] = useState<string[]>([]);
  const [uncertaintyNote, setUncertaintyNote] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Reset chat state when authenticated account or role changes
  useEffect(() => {
    setMessages([{ role: 'assistant', content: getInitialGreeting(currentUser) }]);
    setSuggestedActions(getInitialActions(currentUser));
    setRecommendedVentureIds([]);
    setUncertaintyNote(null);
    setPerspective('AUTO');
  }, [currentUser?.id, currentUser?.role]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const handleSend = async (messageText?: string) => {
    const textToSend = messageText || input;
    if (!textToSend.trim() || loading) return;

    const userMsg: AIChatMessage = { role: 'user', content: textToSend };
    setMessages((prev) => [...prev, userMsg]);
    if (!messageText) setInput('');
    setLoading(true);
    setUncertaintyNote(null);

    try {
      const context =
        currentUser?.role === 'FOUNDER'
          ? 'FOUNDER'
          : currentUser?.role === 'REVIEWER'
            ? 'REVIEWER'
            : 'INVESTOR';
      const res = await Api.sendAIChat(
        textToSend,
        context,
        selectedVentureId || undefined,
        messages,
        perspective
      );

      setMessages((prev) => [...prev, { role: 'assistant', content: res.reply }]);
      if (res.suggested_actions && res.suggested_actions.length > 0) {
        setSuggestedActions(res.suggested_actions.slice(0, 3));
      }
      setRecommendedVentureIds(res.recommended_venture_ids || []);
      setUncertaintyNote(res.uncertainty_notes?.[0] || null);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: `Sorry, I couldn't process that right now: ${err.message}` },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ position: 'fixed', bottom: compactOnLanding ? '16px' : '24px', right: compactOnLanding ? '16px' : '24px', zIndex: 900 }}>
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          data-assistant-launcher=""
          aria-label={compactOnLanding ? 'Open Ottobon Assistant' : undefined}
          title={compactOnLanding ? 'Nivesha Assistant' : undefined}
          style={
            compactOnLanding
              ? {
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '44px',
                  height: '44px',
                  padding: 0,
                  backgroundColor: '#0f172a',
                  color: '#ffffff',
                  border: '1px solid rgba(255, 255, 255, 0.16)',
                  borderRadius: '9999px',
                  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.24)',
                  cursor: 'pointer',
                }
              : {
                  display: 'flex',
                  alignItems: 'center',
                  gap: '9px',
                  padding: '12px 20px',
                  backgroundColor: '#0f172a',
                  color: '#ffffff',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                  borderRadius: '9999px',
                  boxShadow: '0 10px 28px rgba(0, 0, 0, 0.22)',
                  cursor: 'pointer',
                  fontFamily: 'var(--font-sans)',
                  fontSize: '14px',
                  fontWeight: 600,
                }
          }
        >
          <svg width={compactOnLanding ? '18' : '16'} height={compactOnLanding ? '18' : '16'} viewBox="0 0 24 24" fill="none" stroke="#d4af37" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" />
          </svg>
          {!compactOnLanding && (
            <span>{currentUser?.role === 'FOUNDER' ? 'Founder Co-pilot' : 'Nivesha Assistant'}</span>
          )}
        </button>
      )}

      {isOpen && (
        <div
          style={{
            width: '410px',
            maxWidth: 'calc(100vw - 32px)',
            height: '580px',
            maxHeight: 'calc(100vh - 48px)',
            backgroundColor: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '18px',
            boxShadow: '0 24px 56px -12px rgba(15, 23, 42, 0.25)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            fontFamily: 'var(--font-sans)',
          }}
        >
          {/* Clean Header */}
          <div style={{ padding: '14px 16px', backgroundColor: '#0f172a', color: '#ffffff' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#d4af37' }} />
                <span style={{ fontSize: '14.5px', fontWeight: 700, letterSpacing: '-0.01em' }}>
                  Nivesha Assistant
                </span>
              </div>
              <button
                onClick={() => setIsOpen(false)}
                aria-label="Close assistant"
                style={{ background: 'none', border: 'none', color: '#cbd5e1', fontSize: '18px', cursor: 'pointer', padding: '2px 4px', lineHeight: 1 }}
              >
                ✕
              </button>
            </div>

            {/* Segmented Perspective Bar */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px', backgroundColor: 'rgba(255,255,255,0.08)', padding: '3px', borderRadius: '8px' }}>
              {(
                [
                  { id: 'AUTO', label: 'Auto' },
                  { id: 'FOUNDER', label: 'Founder' },
                  { id: 'INVESTOR', label: 'Investor' },
                  { id: 'BOTH', label: 'Both' },
                ] as const
              ).map((p) => {
                const active = perspective === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPerspective(p.id)}
                    style={{
                      padding: '5px 6px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: active ? '#d4af37' : 'transparent',
                      color: active ? '#0f172a' : '#cbd5e1',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Messages Stream */}
          <div
            style={{
              flex: 1,
              padding: '16px',
              overflowY: 'auto',
              backgroundColor: '#f8fafc',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            {messages.map((m, idx) => {
              const isAssistant = m.role === 'assistant';
              return (
                <div
                  key={idx}
                  style={{
                    alignSelf: isAssistant ? 'flex-start' : 'flex-end',
                    maxWidth: '88%',
                    backgroundColor: isAssistant ? '#ffffff' : '#0f172a',
                    color: isAssistant ? '#1e293b' : '#f8fafc',
                    border: isAssistant ? '1px solid #e2e8f0' : 'none',
                    borderRadius: isAssistant ? '4px 14px 14px 14px' : '14px 4px 14px 14px',
                    padding: '11px 14px',
                    fontSize: '13.5px',
                    lineHeight: 1.55,
                    boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
                  }}
                >
                  {renderFormattedMessage(m.content)}
                </div>
              );
            })}

            {uncertaintyNote && (
              <div style={{ fontSize: '11.5px', color: '#92400e', backgroundColor: '#fffbeb', border: '1px solid #fde68a', padding: '7px 10px', borderRadius: '8px' }}>
                {uncertaintyNote}
              </div>
            )}

            {recommendedVentureIds.length > 0 && onSelectVenture && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {recommendedVentureIds.map((vid) => (
                  <button
                    key={vid}
                    type="button"
                    onClick={() => onSelectVenture(vid)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '8px',
                      border: '1px solid #0f172a',
                      backgroundColor: '#ffffff',
                      color: '#0f172a',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    View Venture Brief &rarr;
                  </button>
                ))}
              </div>
            )}

            {loading && (
              <div style={{ alignSelf: 'flex-start', fontSize: '12.5px', color: '#64748b' }}>
                Thinking...
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Wrapped Suggestion Chips (No horizontal clipping) */}
          {suggestedActions.length > 0 && (
            <div
              style={{
                padding: '10px 14px',
                backgroundColor: '#ffffff',
                borderTop: '1px solid #e2e8f0',
                display: 'flex',
                flexWrap: 'wrap',
                gap: '6px',
              }}
            >
              {suggestedActions.map((action, i) => (
                <button
                  key={i}
                  onClick={() => handleSend(action)}
                  style={{
                    padding: '5px 10px',
                    fontSize: '11.5px',
                    borderRadius: '999px',
                    backgroundColor: '#f8fafc',
                    border: '1px solid #cbd5e1',
                    color: '#334155',
                    cursor: 'pointer',
                    fontWeight: 500,
                    textAlign: 'left',
                  }}
                >
                  {action}
                </button>
              ))}
            </div>
          )}

          {/* Input Box */}
          <div style={{ padding: '12px 14px', borderTop: '1px solid #e2e8f0', backgroundColor: '#ffffff' }}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              style={{ display: 'flex', gap: '8px' }}
            >
              <input
                type="text"
                placeholder="Ask a question..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
                style={{
                  flex: 1,
                  padding: '9px 12px',
                  border: '1px solid #cbd5e1',
                  borderRadius: '10px',
                  fontSize: '13.5px',
                  background: '#f8fafc',
                  outline: 'none',
                }}
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                style={{
                  padding: '0 16px',
                  backgroundColor: '#0f172a',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '10px',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: loading || !input.trim() ? 'not-allowed' : 'pointer',
                  opacity: loading || !input.trim() ? 0.6 : 1,
                }}
              >
                Send
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
