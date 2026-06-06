import { useState, useEffect, useRef } from "react";

// ── Config ──────────────────────────────────────────────────────────────
const API = import.meta.env.VITE_API_URL;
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
      setStatus(`"${file.name}" — ${data.chunks} chunks indexed. Ask anything about it.`);
    } catch (err) {
      setStatus("Error: " + err.message);
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  }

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

  const isError = status.startsWith("Error") || status.startsWith("Failed");

  return (
    <div className="lj-page" style={S.page}>
      <div style={S.wrap}>

        {/* ── Header ── */}
        <header style={S.header}>
          <h1 style={S.h1}>Chat with your file</h1>
          <p style={S.sub}>Upload a document and interrogate it.</p>
        </header>

        {/* ── Drop zone ── */}
        <label
          className="drop-zone"
          style={{ ...S.drop, opacity: libsReady && !busy ? 1 : 0.45 }}
        >
          <input
            type="file"
            accept=".pdf,.docx,.txt,.md"
            onChange={handleFile}
            disabled={!libsReady || busy}
            style={{ display: "none" }}
          />
          <span style={S.dropTitle}>{fileName || "Choose a file"}</span>
          <span style={S.dropHint}>
            {libsReady ? "PDF · DOCX · TXT · MD" : "Loading parsers…"}
          </span>
        </label>

        {/* ── Status ── */}
        {status && (
          <div style={{ ...S.status, color: isError ? C.error : C.onSurfaceVariant }}>
            {status}
          </div>
        )}

        {/* ── Chat panel ── */}
        <div style={S.chat}>

          {/* Messages */}
          <div style={S.messages} ref={scrollRef}>
            {messages.length === 0 && (
              <div style={S.placeholder}>
                {indexed ? "Ask a question about your document." : "Upload a file to begin."}
              </div>
            )}

            {messages.map((m, i) => (
              <div key={i} style={S.msgRow}>
                <span style={S.who}>
                  {m.role === "user" ? "You" : m.role === "error" ? "Error" : "Assistant"}
                </span>
                <div style={{
                  ...S.textBlock,
                  ...(m.role === "user" ? S.blockUser :
                    m.role === "error" ? S.blockErr : S.blockBot),
                }}>
                  {m.content}
                </div>
              </div>
            ))}

            {busy && messages[messages.length - 1]?.role === "user" && (
              <div style={S.msgRow}>
                <span style={S.who}>Assistant</span>
                <div style={{ ...S.textBlock, ...S.blockBot }}>
                  <em style={{ color: C.onSurfaceVariant, fontStyle: "italic" }}>thinking…</em>
                </div>
              </div>
            )}
          </div>

          {/* Composer */}
          <div style={S.composer}>
            <input
              className="composer-input"
              placeholder={indexed ? "Ask a question…" : "Upload a file first"}
              value={question}
              disabled={!indexed || busy}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && ask()}
            />
            <button
              style={{ ...S.askBtn, opacity: indexed && !busy ? 1 : 0.35 }}
              onClick={ask}
              disabled={!indexed || busy}
            >
              Ask
            </button>
          </div>
        </div>

        {/* ── Footnote ── */}
        <p style={S.footnote}>
          † Your file is processed locally in the browser — only extracted plain text reaches the server.
        </p>
      </div>
    </div>
  );
}

// ── Design tokens (from DESIGN.md — "The Editorial Monolith") ──────────
const C = {
  ochre: "#CC7722",   // primary CTA / accent
  ink: "#1a1c1c",   // deepest text / borders
  inkFaint: "rgba(26,28,28,0.10)", // subtle structural borders
  background: "#f9f9f9",   // page / secondary surfaces
  surface: "#ffffff",   // white workspace panel
  surfaceDim: "#f3f3f3",   // hover state
  onSurface: "#1a1c1c",
  onSurfaceVariant: "#444748",
  outline: "#747878",
  outlineVariant: "#c4c7c8",
  error: "#ba1a1a",
  errorContainer: "#ffdad6",
  onError: "#93000a",
};

const serif = "'Playfair Display', serif";
const sans = "'Inter', sans-serif";
const mono = "'Courier Prime', monospace";

// ── Styles ──────────────────────────────────────────────────────────────
const S = {
  page: {
    minHeight: "100vh",
    background: C.background,
    color: C.onSurface,
    fontFamily: sans,
  },
  wrap: { maxWidth: 720, margin: "0 auto" },

  header: {
    borderBottom: `1px solid ${C.ink}`,  // full-opacity border for high-focus
    paddingBottom: 24,
    marginBottom: 48,
  },
  h1: {
    fontFamily: serif,
    fontWeight: 700,
    fontSize: 48,
    lineHeight: "56px",
    letterSpacing: "-0.01em",
    color: C.ink,
  },
  sub: {
    fontFamily: sans,
    fontWeight: 400,
    fontSize: 16,
    lineHeight: "24px",
    letterSpacing: "0.015em",
    color: C.onSurfaceVariant,
    marginTop: 8,
  },

  // Drop zone — #f9f9f9 bg with dashed 1px border, label-caps inside
  drop: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 8,
    cursor: "pointer",
    padding: "40px 24px",
    border: `1px dashed ${C.outline}`,
    borderRadius: 0,
    background: C.background,
    marginBottom: 16,
    transition: "border-color 0.15s",
  },
  dropTitle: {
    fontFamily: sans,
    fontWeight: 600,
    fontSize: 12,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    lineHeight: "16px",
    color: C.onSurface,
  },
  dropHint: {
    fontFamily: mono,
    fontSize: 12,
    lineHeight: "16px",
    color: C.onSurfaceVariant,
    letterSpacing: "0",
  },

  // Status — label-caps style
  status: {
    fontFamily: sans,
    fontSize: 12,
    fontWeight: 600,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    lineHeight: "16px",
    marginBottom: 16,
  },

  // Chat panel — white surface on grey page (creates tonal depth)
  chat: {
    border: `1px solid ${C.outlineVariant}`,
    borderRadius: 0,
    background: C.surface,
    display: "flex",
    flexDirection: "column",
    height: 480,
    overflow: "hidden",
  },
  messages: {
    flex: 1,
    overflowY: "auto",
    padding: "24px 24px 8px",
    display: "flex",
    flexDirection: "column",
    gap: 0,
  },
  placeholder: {
    margin: "auto",
    fontFamily: serif,
    fontStyle: "italic",
    fontSize: 16,
    lineHeight: "24px",
    color: C.outline,
  },

  // Text-block message layout (not bubbles)
  msgRow: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
    paddingBottom: 24,
  },
  who: {
    fontFamily: sans,
    fontSize: 12,
    fontWeight: 600,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    lineHeight: "16px",
    color: C.outline,
  },
  textBlock: {
    fontFamily: sans,
    fontSize: 16,
    lineHeight: "28px",
    letterSpacing: "0.01em",
    whiteSpace: "pre-wrap",
    paddingLeft: 12,
  },
  blockUser: {
    borderLeft: `2px solid ${C.ochre}`,
    fontFamily: sans,
    color: C.ink,
  },
  blockBot: {
    borderLeft: "none",
    fontFamily: serif,
    fontSize: 16,
    lineHeight: "28px",
    color: C.onSurface,
    paddingLeft: 0,
  },
  blockErr: {
    borderLeft: `2px solid ${C.error}`,
    color: C.onError,
    fontStyle: "italic",
  },

  // Composer — bottom-border-only input handled via .composer-input CSS class
  composer: {
    display: "flex",
    alignItems: "stretch",
    borderTop: `1px solid ${C.outlineVariant}`,
  },
  askBtn: {
    border: "none",
    background: C.ochre,
    color: "#ffffff",
    fontFamily: sans,
    fontSize: 12,
    fontWeight: 600,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    padding: "0 24px",
    cursor: "pointer",
    borderRadius: 0,
    transition: "opacity 0.15s",
  },

  // Academic footnote — Courier Prime, small
  footnote: {
    fontFamily: mono,
    fontSize: 12,
    lineHeight: "20px",
    color: C.onSurfaceVariant,
    marginTop: 24,
    letterSpacing: 0,
  },
};
