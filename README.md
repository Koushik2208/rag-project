# Chat with Your File — RAG App

A full-stack Retrieval-Augmented Generation (RAG) app built entirely in JavaScript. Upload a PDF or DOCX and ask questions about it in a chat interface. The AI answers only from your document — never from its training data.

**Live demo:** https://rag-rho-ashen.vercel.app/
**Blog post:** https://koushik.kreatenvibe.com/blog/i-built-a-rag-app-from-scratch-as-a-javascript-developer-every-step-and-every-error

---

## How It Works

**Index flow** — when you upload a file:
1. Browser extracts text locally using pdf.js (PDF) or mammoth (DOCX)
2. Plain text is sent to the Express backend
3. LangChain splits it into chunks of ~1000 characters with 200 character overlap
4. OpenAI embeds each chunk into a 1536-dimension vector
5. Vectors are stored in pgvector (Postgres) with a session ID

**Chat flow** — when you ask a question:
1. Question is embedded using the same OpenAI model
2. pgvector finds the 3 closest chunks using cosine similarity
3. Only those chunks are sent to gpt-4o-mini as context
4. Answer is returned — grounded only in your document

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React, Vite |
| Backend | Node.js, Express |
| RAG | LangChain.js 1.x |
| Embeddings | OpenAI `text-embedding-3-small` |
| Chat | OpenAI `gpt-4o-mini` |
| Vector DB | pgvector (Postgres 17) |
| Container | Docker |
| Deployment | Cloudflare Tunnel (backend), Vercel (frontend) |

---

## Project Structure

```
rag-project/
├── package.json          ← concurrently dev script
├── backend/
│   ├── index.js          ← Express server with /index and /chat routes
│   ├── .env.example      ← env variable template
│   ├── .gitignore
│   └── package.json
└── frontend/
    ├── src/
    │   └── App.jsx       ← React app with file upload and chat UI
    ├── .env.example
    ├── .gitignore
    └── package.json
```

---

## Running Locally

### Prerequisites

- Node.js 22.12+
- Docker Desktop
- OpenAI API key

### 1. Clone the repo

```bash
git clone https://github.com/Koushik2208/rag-project.git
cd rag-project
```

### 2. Start pgvector with Docker

```bash
docker run -d \
  --name pgvector \
  -e POSTGRES_PASSWORD=1234 \
  -e POSTGRES_DB=ragdb \
  -e POSTGRES_HOST_AUTH_METHOD=trust \
  -p 5433:5432 \
  pgvector/pgvector:0.8.2-pg17-bookworm
```

### 3. Set up the database

Connect to the container and run:

```bash
docker exec -it pgvector psql -U postgres -d ragdb
```

```sql
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE documents (
  id bigserial primary key,
  content text,
  metadata jsonb,
  embedding vector(1536)
);
```

### 4. Configure environment variables

**backend/.env**
```
OPENAI_API_KEY=sk-...your key...
PG_CONNECTION=postgresql://postgres:1234@localhost:5433/ragdb
PORT=3000
```

**frontend/.env**
```
VITE_API_URL=http://localhost:3000
```

### 5. Install dependencies

```bash
# Root (for concurrently)
npm install

# Backend
cd backend
npm install langchain @langchain/core
npm install @langchain/openai
npm install @langchain/pgvector
npm install @langchain/textsplitters
npm install express cors pg

# Frontend
cd ../frontend
npm install
```

> **Note:** Install LangChain packages one by one. Installing all at once causes npm dependency conflicts.

### 6. Run both servers

From the root `rag-project` folder:

```bash
npm run dev
```

Frontend runs on `http://localhost:5173`, backend on `http://localhost:3000`.

---

## Deployment

### Backend — Cloudflare Tunnel

```bash
node --env-file=.env index.js
```

Add a public hostname in Cloudflare Zero Trust pointing to `http://localhost:3000`.

### Frontend — Vercel

Connect the GitHub repo to Vercel, set root directory to `frontend`, and add `VITE_API_URL` as an environment variable pointing to your backend URL.

> **Note:** The live demo frontend is deployed on Vercel. The backend runs locally and requires Docker + the pgvector container to be running. If the demo appears unresponsive, the backend is offline.

---

## Known Limitations

- Vectors are stored in memory/local Docker — restart loses data. For persistence, migrate to a hosted pgvector service like [Neon](https://neon.tech)
- Scanned PDFs (image-only) return no text — requires OCR
- Large documents (100+ pages) may hit OpenAI rate limits during indexing
- Backend must be running locally for the live demo to work

---

## What I Learned

Building this from scratch rather than using a no-code tool made the concepts click — why embeddings need to use the same model for both insert and retrieval, what chunking overlap actually prevents, why top-k retrieval produces better answers than sending the whole document. The full breakdown is in the blog post linked above.

---

## License

MIT
