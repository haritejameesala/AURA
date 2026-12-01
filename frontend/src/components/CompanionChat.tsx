import { useEffect, useRef, useState } from "react";

type Emotion = "neutral" | "happy" | "curious" | "concerned" | "sad" | "excited";
type Expression = "neutral" | "happy" | "angry" | "sad" | "surprised" | "relaxed";
type Gesture = "none" | "wave" | "nod" | "shakeHead" | "explain" | "point" | "celebrate" | "dance" | "stop";
type Message = { role: "user" | "assistant"; content: string };
type Reply = {
  reply: string;
  model: string;
  plan: {
    emotion: Emotion;
    expression: Expression;
    gesture: Gesture;
    delivery: "conversational" | "gentle" | "excited" | "playful" | "serious" | "empathetic";
    vocalizations: { kind: string; intensity: number; placement: string }[];
    pause_ms: number;
  };
};

type Props = {
  onConversationState: (state: "idle" | "listening" | "thinking" | "speaking") => void;
  onEmotion: (emotion: Emotion) => void;
  onExpression: (expression: Expression) => void;
  onGesture: (gesture: Gesture) => void;
  onSpeechLevel: (level: number) => void;
};

const API = (import.meta as any).env?.VITE_API_BASE_URL || "http://127.0.0.1:8000";
const starter: Message[] = [
  { role: "assistant", content: "Hey! I'm AURA. Talk to me or type anything — I'm right here." },
];

export default function CompanionChat({
  onConversationState, onEmotion, onExpression, onGesture, onSpeechLevel,
}: Props) {
  const [messages, setMessages] = useState<Message[]>(starter);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [status, setStatus] = useState("Checking local AI…");
  const [error, setError] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);
  const messagesRef = useRef(messages);
  const requestRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const speechTimerRef = useRef<number | null>(null);
  messagesRef.current = messages;

  useEffect(() => {
    mountedRef.current = true;
    fetch(`${API}/health`).then(r => r.json()).then(data => {
      if (!mountedRef.current) return;
      setStatus(data.ollama === "connected" && data.model_available
        ? `Local AI ready · ${data.model}`
        : data.ollama === "connected" ? `Model missing · ${data.model}` : "Ollama offline");
    }).catch(() => mountedRef.current && setStatus("Backend not connected"));
    return () => {
      mountedRef.current = false;
      requestRef.current?.abort();
      if (speechTimerRef.current !== null) window.clearTimeout(speechTimerRef.current);
      window.speechSynthesis?.cancel();
      recognitionRef.current?.stop?.();
      onSpeechLevel(0);
      onConversationState("idle");
    };
  }, []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, busy]);

  const speak = (text: string, delivery: Reply["plan"]["delivery"]) => {
    if (!voiceEnabled || !("speechSynthesis" in window)) {
      onConversationState("idle");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const preferred = voices.find(v => /female|zira|samantha|aria|jenny|google uk english female/i.test(v.name))
      || voices.find(v => /^en/i.test(v.lang));
    if (preferred) utterance.voice = preferred;
    utterance.lang = preferred?.lang || "en-US";
    utterance.rate = delivery === "gentle" || delivery === "empathetic" ? 0.91
      : delivery === "excited" ? 1.08 : delivery === "playful" ? 1.02 : 0.98;
    utterance.pitch = delivery === "playful" || delivery === "excited" ? 1.12 : 1.04;
    utterance.onstart = () => {
      onConversationState("speaking");
      onSpeechLevel(0.55);
    };
    utterance.onboundary = (event) => {
      const remaining = Math.max(0, text.length - (event.charIndex || 0));
      onSpeechLevel(Math.min(1, 0.25 + remaining / Math.max(1, text.length) * 0.5));
    };
    utterance.onend = () => {
      onSpeechLevel(0);
      onConversationState("idle");
      onEmotion("neutral");
    };
    utterance.onerror = () => {
      onSpeechLevel(0);
      onConversationState("idle");
    };
    window.speechSynthesis.speak(utterance);
  };

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || busy) return;
    window.speechSynthesis?.cancel();
    recognitionRef.current?.stop?.();
    setListening(false);
    setError("");
    const next = [...messagesRef.current, { role: "user" as const, content: text }];
    setMessages(next);
    setDraft("");
    setBusy(true);
    onConversationState("thinking");
    onEmotion("curious");
    const controller = new AbortController();
    requestRef.current = controller;
    try {
      const response = await fetch(`${API}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: next.filter((m, i) => !(i === 0 && m.role === "assistant")),
          session_id: "aura-browser-session",
          personality: "warm, youthful, expressive feminine companion; playful when appropriate, emotionally intelligent, never artificially cheerful",
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.detail || `AI request failed (${response.status})`);
      }
      const data = await response.json() as Reply;
      if (!mountedRef.current) return;
      setMessages(current => [...current, { role: "assistant", content: data.reply }]);
      onEmotion(data.plan?.emotion || "neutral");
      onExpression(data.plan?.expression || "neutral");
      if (data.plan?.gesture && data.plan.gesture !== "none") onGesture(data.plan.gesture);
      const delay = Math.min(1200, Math.max(0, data.plan?.pause_ms || 0));
      if (speechTimerRef.current !== null) window.clearTimeout(speechTimerRef.current);
      speechTimerRef.current = window.setTimeout(() => {
        speechTimerRef.current = null;
        if (mountedRef.current) speak(data.reply, data.plan?.delivery || "conversational");
      }, delay);
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        const message = err instanceof Error ? err.message : "Could not reach AURA's local AI.";
        setError(message);
        setMessages(current => [...current, {
          role: "assistant",
          content: "I can't reach my local AI brain right now. Check that Ollama and the AURA backend are running, then try again.",
        }]);
        onConversationState("idle");
        onEmotion("concerned");
      }
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const toggleMic = () => {
    if (listening) {
      recognitionRef.current?.stop?.();
      setListening(false);
      onConversationState("idle");
      return;
    }
    const SpeechRecognitionCtor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) {
      setError("Speech recognition is unavailable in this browser. Try Chrome or type your message.");
      return;
    }
    const recognition = new SpeechRecognitionCtor();
    recognition.lang = "en-IN";
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onstart = () => {
      setListening(true);
      setError("");
      onConversationState("listening");
    };
    recognition.onresult = (event: any) => {
      let finalText = "";
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) finalText += result[0].transcript;
        else interim += result[0].transcript;
      }
      if (interim) setDraft(interim);
      if (finalText.trim()) {
        setListening(false);
        void send(finalText);
      }
    };
    recognition.onerror = (event: any) => {
      setListening(false);
      onConversationState("idle");
      setError(event.error === "not-allowed" ? "Microphone permission was denied." : "Couldn't hear that clearly. Try again.");
    };
    recognition.onend = () => {
      setListening(false);
      if (!busy) onConversationState("idle");
    };
    recognitionRef.current = recognition;
    recognition.start();
  };

  const stopSpeaking = () => {
    window.speechSynthesis?.cancel();
    if (speechTimerRef.current !== null) window.clearTimeout(speechTimerRef.current);
    speechTimerRef.current = null;
    requestRef.current?.abort();
    onSpeechLevel(0);
    onConversationState("idle");
  };

  return (
    <aside className="aura-chat" aria-label="AURA conversation">
      <div className="aura-chat-head">
        <div className="aura-chat-title"><span className="chat-orb">✦</span><div><strong>Talk to AURA</strong><small>{status}</small></div></div>
        <div className="chat-head-actions">
          <button className={voiceEnabled ? "chat-icon active" : "chat-icon"} title="Toggle spoken replies" onClick={() => setVoiceEnabled(v => !v)}>{voiceEnabled ? "♫" : "♪"}</button>
          <button className="chat-icon" title="Stop speaking" onClick={stopSpeaking}>■</button>
        </div>
      </div>
      <div className="aura-chat-messages" ref={scrollRef}>
        {messages.map((message, index) => (
          <div className={`chat-message ${message.role}`} key={index}>
            <span className="chat-speaker">{message.role === "assistant" ? "AURA" : "YOU"}</span>
            <p>{message.content}</p>
          </div>
        ))}
        {busy && <div className="chat-thinking"><span></span><span></span><span></span><small>AURA is thinking</small></div>}
      </div>
      {error && <div className="chat-error">{error}</div>}
      <form className="aura-chat-compose" onSubmit={e => { e.preventDefault(); void send(draft); }}>
        <button type="button" className={listening ? "chat-mic listening" : "chat-mic"} onClick={toggleMic} title="Speak to AURA">{listening ? "●" : "🎙"}</button>
        <input value={draft} onChange={e => setDraft(e.target.value)} placeholder={listening ? "Listening…" : "Message AURA…"} disabled={busy} />
        <button type="submit" className="chat-send" disabled={busy || !draft.trim()}>↑</button>
      </form>
      <div className="chat-footnote">Local Qwen · Browser voice output (temporary)</div>
    </aside>
  );
}
