// https://p.ip.fi/l2IQ
import { useState, useEffect, useRef } from "react";

// ── Config ──────────────────────────────────────────────────────────────
// Set VITE_API_URL in your .env file:
//   development: http://localhost:3000
//   production:  https://api.yourdomain.com
const API = import.meta.env.VITE_API_URL;

// One session ID per browser session — isolates this user's
// document from everyone else's in the database
const SESSION_ID = crypto.randomUUID();

// ── CDN libs for reading PDF and DOCX in the browser ───────────────────
const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
const PDFJS_WORKER = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
const MAMMOTH = "https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js";

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error("Failed to load " + src));
    document.head.appendChild(s);
  });
}

// ── Extract plain text from PDF / DOCX / TXT / MD ──────────────────────
async function extractText(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf")) {
    const buf = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    let text = "";
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      text += content.items.map((it) => it.str).join(" ") + "\n\n";
    }
    return text;
  }
  if (name.endsWith(".docx")) {
    const arrayBuffer = await file.arrayBuffer();
    const result = await window.mammoth.extractRawText({ arrayBuffer });
    return result.value;
  }
  if (name.endsWith(".txt") || name.endsWith(".md")) {
    return await file.text();
  }
  throw new Error("Unsupported file. Use PDF, DOCX, TXT or MD.");
}

// ── Main component ──────────────────────────────────────────────────────
export default function App() {
  const [libsReady, setLibsReady] = useState(false);
  const [fileName, setFileName] = useState("");
  const [status, setStatus] = useState("");
  const [indexed, setIndexed] = useState(false);
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef(null);

  useEffect(() => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400;12..96,500;12..96,600;12..96,700&family=JetBrains+Mono:wght@400;500&display=swap";
    document.head.appendChild(link);
    (async () => {
      try {
        await Promise.all([loadScript(PDFJS), loadScript(MAMMOTH)]);
        if (window.pdfjsLib) window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
        setLibsReady(true);
      } catch (e) {
        setStatus("Failed to load file parsers: " + e.message);
      }
    })();
  }, []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages]);

  // ── Upload: extract text in browser → send to Express /index ───────────
  async function handleFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setMessages([]);
    setIndexed(false);
    setBusy(true);
    try {
      setStatus("Reading file…");
      const text = await extractText(file);
      if (!text.trim()) throw new Error("No text found — is the PDF made of scanned images?");

      setStatus("Chunking and indexing…");
      const res = await fetch(`${API}/index`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, sessionId: SESSION_ID }),
      });
      if (!res.ok) throw new Error("Indexing failed: " + await res.text());
      const data = await res.json();

      setIndexed(true);
      setStatus(`"${file.name}" indexed — ${data.chunks} chunks. Ask anything about it.`);
    } catch (err) {
      setStatus("Error: " + err.message);
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  }

  // ── Chat: send question to Express /chat → get answer ──────────────────
  async function ask() {
    const q = question.trim();
    if (!q || !indexed || busy) return;
    setQuestion("");
    setMessages((m) => [...m, { role: "user", content: q }]);
    setBusy(true);
    try {
      const res = await fetch(`${API}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, sessionId: SESSION_ID }),
      });
      if (!res.ok) throw new Error("Chat failed: " + await res.text());
      const data = await res.json();
      setMessages((m) => [...m, { role: "assistant", content: data.answer }]);
    } catch (err) {
      setMessages((m) => [...m, { role: "error", content: err.message }]);
    } finally {
      setBusy(false);
    }
  }

  // ── Render ──────────────────────────────────────────────────────────────
  return (
    <div style={S.page}>
      <div style={S.wrap}>

        <header style={S.header}>
          <h1 style={S.h1}>Chat with your file</h1>
          <p style={S.sub}>upload a PDF or DOCX and ask questions about it</p>
        </header>

        <label style={{ ...S.drop, opacity: libsReady && !busy ? 1 : 0.5 }}>
          <input
            type="file"
            accept=".pdf,.docx,.txt,.md"
            onChange={handleFile}
            disabled={!libsReady || busy}
            style={{ display: "none" }}
          />
          <span style={S.dropTitle}>{fileName || "Choose a file"}</span>
          <span style={S.dropHint}>
            {libsReady ? "PDF · DOCX · TXT · MD" : "loading parsers…"}
          </span>
        </label>

        {status && (
          <div style={{ ...S.status, color: status.startsWith("Error") ? "#b0432a" : teal }}>
            {status}
          </div>
        )}

        <div style={S.chat}>
          <div style={S.messages} ref={scrollRef}>
            {messages.length === 0 && (
              <div style={S.placeholder}>
                {indexed ? "Ask a question about your file." : "Upload a file to begin."}
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} style={{ ...S.msg, alignSelf: m.role === "user" ? "flex-end" : "flex-start" }}>
                <div style={S.who}>
                  {m.role === "user" ? "you" : m.role === "error" ? "error" : "assistant"}
                </div>
                <div style={{
                  ...S.bubble,
                  ...(m.role === "user" ? S.bubbleUser :
                    m.role === "error" ? S.bubbleErr : S.bubbleBot),
                }}>
                  {m.content}
                </div>
              </div>
            ))}
            {busy && messages[messages.length - 1]?.role === "user" && (
              <div style={{ ...S.msg, alignSelf: "flex-start" }}>
                <div style={S.who}>assistant</div>
                <div style={{ ...S.bubble, ...S.bubbleBot, color: soft }}>thinking…</div>
              </div>
            )}
          </div>

          <div style={S.composer}>
            <input
              style={S.composerInput}
              placeholder={indexed ? "Ask a question…" : "Upload a file first"}
              value={question}
              disabled={!indexed || busy}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && ask()}
            />
            <button
              style={{ ...S.askBtn, opacity: indexed && !busy ? 1 : 0.4 }}
              onClick={ask}
              disabled={!indexed || busy}
            >
              {busy ? "…" : "Ask"}
            </button>
          </div>
        </div>

        <p style={S.footnote}>
          Your file is read locally — only plain text is sent to the backend for processing.
        </p>
      </div>
    </div>
  );
}

// ── Styles ──────────────────────────────────────────────────────────────
const ink = "#1b1b1f";
const soft = "#6b6b73";
const line = "#e3e1da";
const teal = "#0d7066";
const paper = "#faf9f5";
const mono = "'JetBrains Mono', monospace";
const sans = "'Bricolage Grotesque', sans-serif";

const S = {
  page: { minHeight: "100vh", background: paper, color: ink, fontFamily: sans, padding: "32px 16px" },
  wrap: { maxWidth: 720, margin: "0 auto" },
  header: { borderBottom: `2px solid ${ink}`, paddingBottom: 14, marginBottom: 22 },
  h1: { fontFamily: sans, fontWeight: 700, fontSize: 34, margin: 0, letterSpacing: "-1px" },
  sub: { color: soft, margin: "6px 0 0", fontSize: 15 },

  drop: {
    display: "flex", flexDirection: "column", alignItems: "center", gap: 5,
    cursor: "pointer", padding: "28px 20px", border: `2px dashed ${line}`,
    borderRadius: 12, background: "#fff", marginBottom: 14, transition: "border-color 0.2s",
  },
  dropTitle: { fontFamily: sans, fontWeight: 600, fontSize: 17 },
  dropHint: { fontFamily: mono, fontSize: 11, color: soft, letterSpacing: "0.5px" },

  status: { fontFamily: mono, fontSize: 12, marginBottom: 14, lineHeight: 1.5 },

  chat: {
    border: `1.5px solid ${line}`, borderRadius: 12, background: "#fff",
    display: "flex", flexDirection: "column", height: 480, overflow: "hidden",
  },
  messages: { flex: 1, overflowY: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 14 },
  placeholder: { margin: "auto", color: soft, fontSize: 15 },
  msg: { maxWidth: "86%", display: "flex", flexDirection: "column", gap: 3 },
  who: { fontFamily: mono, fontSize: 9, letterSpacing: "1px", textTransform: "uppercase", color: soft },
  bubble: { padding: "10px 14px", borderRadius: 10, fontSize: 15, lineHeight: 1.6, whiteSpace: "pre-wrap" },
  bubbleUser: { background: ink, color: paper },
  bubbleBot: { background: "#f1efe8", borderLeft: `3px solid ${teal}` },
  bubbleErr: { background: "#fbe6e0", borderLeft: "3px solid #b0432a", color: "#8a3216", fontStyle: "italic" },

  composer: { display: "flex", borderTop: `1.5px solid ${line}` },
  composerInput: {
    flex: 1, border: "none", outline: "none", padding: "13px 15px",
    fontFamily: sans, fontSize: 15, background: "transparent", color: ink,
  },
  askBtn: {
    border: "none", background: ink, color: paper,
    fontFamily: mono, fontSize: 13, padding: "0 22px", cursor: "pointer",
  },

  footnote: { fontFamily: mono, fontSize: 11, color: soft, textAlign: "center", marginTop: 14 },
};