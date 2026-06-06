import dotenv from "dotenv";
import express from "express";
import cors from "cors";

dotenv.config();
console.log("KEY:", process.env.OPENAI_API_KEY?.slice(0, 8));
console.log("DB:", process.env.PG_CONNECTION);
const app = express();
app.use(cors());
app.use(express.json({ limit: "10mb" }));

app.get("/", (req, res) => {
  res.json({ status: "RAG backend running" });
});

const PORT = process.env.PORT || 3000;
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters"
import { OpenAIEmbeddings } from "@langchain/openai";
import { PGVectorStore } from "@langchain/pgvector";
import pg from "pg";

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.PG_CONNECTION,
});

const embeddings = new OpenAIEmbeddings({
  model: "text-embedding-3-small",
  apiKey: process.env.OPENAI_API_KEY,
});

const vectorStoreConfig = {
  pool,
  tableName: "documents",
  columns: {
    idColumnName: "id",
    vectorColumnName: "embedding",
    contentColumnName: "content",
    metadataColumnName: "metadata",
  },
};

// ── Index route ─────────────────────────────────────────────────────────
app.post("/index", async (req, res) => {
  const { text, sessionId } = req.body;
  if (!text || !sessionId) return res.status(400).json({ error: "text and sessionId required" });
  try {
    const splitter = new RecursiveCharacterTextSplitter({
      chunkSize: 1000,
      chunkOverlap: 200,
    });
    const chunks = await splitter.splitText(text);
    const store = await PGVectorStore.initialize(embeddings, vectorStoreConfig);
    await store.addDocuments(
      chunks.map((chunk) => ({
        pageContent: chunk,
        metadata: { sessionId },
      }))
    );
    res.json({ success: true, chunks: chunks.length });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ── Chat route ──────────────────────────────────────────────────────────
app.post("/chat", async (req, res) => {
  const { question, sessionId } = req.body;
  if (!question || !sessionId) return res.status(400).json({ error: "question and sessionId required" });
  try {
    const store = await PGVectorStore.initialize(embeddings, vectorStoreConfig);
    const retriever = store.asRetriever({
      k: 3,
      filter: { sessionId },
    });
    const docs = await retriever.invoke(question);
    const context = docs.map((d) => d.pageContent).join("\n\n");

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [
          {
            role: "system",
            content:
              "Answer the question using ONLY the context below. " +
              "If the answer is not in the context, say you don't know.\n\nContext:\n" + context,
          },
          { role: "user", content: question },
        ],
      }),
    });
    const data = await response.json();
    res.json({ answer: data.choices[0].message.content });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => console.log(`Server running on port ${PORT}`));