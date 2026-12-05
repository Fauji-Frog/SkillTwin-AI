# SkillTwin AI

AI-assisted, evidence-grounded skill analysis, job circular eligibility matching, learning roadmap, resume generation, and career coaching platform built with the MERN stack.

> **Guidance Notice:** SkillTwin outputs include **"This is a guide, not an official decision."** Algorithmic and AI assessments are decision-support aids grounded strictly in a student's own profile and uploaded evidence.

---

## Team — LadyBug

- **Sabiha Hossain Farin** (`241-35-133`) — https://github.com/sabihafarin
- **Faujia Haque** (`241-35-134`) — https://github.com/Fauji-Frog
- **Asmaul Husna Nipun** (`241-35-230`) — https://github.com/nipun230

---

## Tech Stack

### Backend (`server/package.json`)
- **Runtime & Framework:** Node.js, Express (`^4.19.2`), CommonJS modules
- **Database:** MongoDB + Mongoose (`^8.5.1`) with local JSON fallback (`server/data/db.json`) for non-production/offline testing
- **Authentication & Security:** `bcryptjs` (`^2.4.3`), `jsonwebtoken` (`^9.0.2`), `cookie-parser`, `helmet`, `cors`, `express-rate-limit`, `express-mongo-sanitize`, `zod` (`^3.23.8`)
- **File Parsing & PDF Generation:** `multer`, `pdf-parse` (`^2.4.5`), `mammoth` (`^1.13.0`), `pdfkit` (`^0.21.0`)
- **Local Semantic Embeddings:** `@huggingface/transformers` (`^4.3.2`) running `Xenova/all-MiniLM-L6-v2` (configurable via `EMBED_MODEL`)
- **Optional Free LLM Support:** Native Node `fetch` client (`server/src/services/llmClient.js`) supporting Google Gemini REST API and local Ollama (disabled by default via `LLM_PROVIDER=none`)

### Frontend (`client/package.json`)
- **Framework & Build:** React (`^18.3.1`), Vite (`^5.3.3`), React Router DOM (`^6.24.1`)
- **Styling & Icons:** Tailwind CSS (`^3.4.4`), `lucide-react` (`^0.408.0`), `clsx`, `tailwind-merge`
- **HTTP Client:** Axios (`^1.7.2`) with credentialed cookie support (`/api`)

---

## Repository Structure

```text
SkillTwin-AI/
├── client/
│   ├── .env.example
│   ├── package.json
│   └── src/
│       ├── api/              # Axios client and eligibility API wrapper
│       ├── components/       # Navbar, Sidebar, ProtectedRoute, SkillSelector
│       ├── context/          # AuthContext
│       ├── mocks/            # Optional UI mock mode payloads
│       └── pages/            # Dashboard, MySkills, Evidence, JobCirculars, GapReports,
│                             # LearningPath, Assessments, SkillCoach, Profile, Admin, Login, Register
└── server/
    ├── .env.example
    ├── package.json
    ├── eval/                 # Accuracy eval dataset (circulars.json, evidence/, results.json)
    ├── scripts/              # seed.js, evaluate.js, reembed.js, generateEvalEvidence.js
    ├── seed/                 # skills.json (120 skills), learningResources.json, assessments.json
    ├── test-*.js             # Automated unit & integration test scripts
    └── src/
        ├── app.js            # Express app & route mounting
        ├── server.js         # Entrypoint with non-blocking RAG model warmUp()
        ├── config/           # env.js (Zod validation), db.js
        ├── controllers/      # Route handlers (dual MongoDB / JSON fallback support)
        ├── middleware/       # authenticate, requireRole, multer upload, validation, rateLimit
        ├── models/           # Mongoose schemas (User, StudentProfile, Skill, Evidence, ...)
        ├── routes/           # Express routers (/api/* and /api/admin/*)
        ├── services/         # aiService, ragService, llmClient, coachService, resumeService, ...
        ├── utils/            # experienceUtils, majorAliases
        └── validators/       # Zod request validation schemas
```

---

## Prerequisites

- **Node.js** (v18+ recommended; tested on Node 24) and **npm**
- **MongoDB** URI (local instance or MongoDB Atlas), *or* set `DB_FALLBACK=true` / `ALLOW_JSON_FALLBACK=true` for local JSON persistence in non-production
- *(Optional)* **Gemini API key** (`LLM_PROVIDER=gemini`) or local **Ollama** (`LLM_PROVIDER=ollama`)

---

## Setup & Running Locally

### 1. Configure Environment Variables

Copy `.env.example` in both `server/` and `client/`:

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

Key variables in `server/.env`:
- `PORT=5000`, `CLIENT_ORIGIN=http://localhost:5173`
- `MONGODB_URI`, `ALLOW_JSON_FALLBACK=true`
  - Local MongoDB: `MONGODB_URI=mongodb://127.0.0.1:27017/skilltwin`
  - MongoDB Atlas: `MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/skilltwin?retryWrites=true&w=majority`
- `JWT_SECRET` (at least 16 characters), `JWT_EXPIRES_IN=1d`
- `UPLOAD_DIR=./uploads`, `MAX_UPLOAD_MB=10`
- `ADMIN_EMAIL`, `ADMIN_PASSWORD` *(optional; if omitted, `seed.js` logs a warning and skips admin creation)*
- `SEED_STUDENT_PASSWORD` / `SEED_DEFAULT_PASSWORD` *(demo student seed password)*
- `LLM_PROVIDER=none` *(options: `none` | `gemini` | `ollama`)*, `GEMINI_API_KEY`, `GEMINI_MODEL`, `OLLAMA_URL`, `OLLAMA_MODEL`
- `EMBED_MODEL=Xenova/all-MiniLM-L6-v2`
- `STRONG_SIM=0.55`, `WEAK_SIM=0.35`

Key variable in `client/.env`:
- `VITE_USE_ELIGIBILITY_MOCKS=false`

### 2. Install Dependencies & Seed Data

```bash
cd server
npm install
npm run seed

cd ../client
npm install
```

### 3. Run Development Servers

Start the backend (`http://localhost:5000`) and frontend (`http://localhost:5173`) in separate terminals:

```bash
# Terminal 1 (Backend)
cd server
npm run dev

# Terminal 2 (Frontend)
cd client
npm run dev
```

### 4. Re-embedding Existing Evidence Chunks

If you change `EMBED_MODEL` in `server/.env`, re-embed existing chunks across the store:

```bash
cd server
node scripts/reembed.js
```

### 5. Build, Tests, and Evaluation

```bash
# Client production build
cd client
npm run build

# Server unit & integration tests (isolated via DB_FALLBACK=true)
cd server
node test-cleanup.js
node test-requirement-extractor.js
node test-task2-resources-quizzes.js
node test-task3-admin.js
node test-task4-llm-client.js
node test-task5-embeddings.js
node test-task6-semantic-gap.js
node test-skill-catalog.js
node test-task8-llm-assist.js
node test-task9-resume.js
node test-task10-reanalyze-history.js
node test-task11-coach.js

# Accuracy evaluation suite (writes server/eval/results.json)
npm run eval
```

---

## Implemented Features

1. **Accounts & Role-Based Security:** Registration, zero-autofill login, HTTP-only JWT cookies, `bcryptjs` hashing, auth rate limiting, account deactivation enforcement (`403 ACCOUNT_DEACTIVATED`), and strict `student` vs `admin` isolation.
2. **Student Profile & Eligibility Checks:** Editable academic major (with canonical aliases such as `CSE`, `SWE`, `EEE`, `ICT`), degree level (`Diploma` < `Bachelor` < `Master` < `PhD`), degree program, career interests, summary, projects list, and timeline experience entries with overlap-aware `totalExperienceMonths`.
3. **Evidence Repository & Embeddings:** Upload `.pdf`, `.docx`, `.txt`, `.md`, and source code files; text extraction via `pdf-parse`, `mammoth`, and UTF-8 reader; word-bounded chunking (~300 words, 50-word overlap, skipping <20 words); normalized embedding generation via `ragService`; and semantic search over the student's own chunks.
4. **Job Circulars & Requirements Review:** Paste circular text or upload `.pdf`/`.docx`, extract skills against a 120-skill catalog (with word-boundary checks) plus optional verified LLM assist, extract `profileRequirements` (`allowedMajors`, `minDegreeLevel`, `minExperienceYears`, `sourceText` proof), and confirm/edit requirements before running analysis.
5. **Evidence-Grounded Gap Reports & Re-analysis:** Classifies skills using cosine similarity thresholds (`STRONG_SIM`, `WEAK_SIM`) + exact keyword proof + skill levels into `matched`, `partial`, `missing_evidence`, and `gap` (never marking a skill `matched` without evidence). Includes plain-English explanations (`<= 300` chars), eligibility check cards, flagging, re-analysis with history preservation, and `previousReportComparison` diffs.
6. **Quizzes & Attempt History:** Database-backed MCQs across 10 core skills (`5` questions each), server-side grading without leaking `correctIndex` or `explanation` before submission, automatic proficiency level estimation, and chronological attempt history with retake support.
7. **Personalized Learning Path:** Priority-ordered roadmap built from DB-stored curated `LearningResource` records (returning `"No curated resource yet"` with a practice task instead of inventing URLs when uncurated) plus milestone tracking and short motivating intro.
8. **Resume PDF Export:** Multi-page ATS-friendly PDF generated with `pdfkit` (`GET /api/resume`) using only the authenticated student's profile, skills (marking skills backed by processed evidence), projects, and experience, skipping empty sections cleanly.
9. **System Administration (FR-22):** Admin-only console (`/admin`) with 4 tabs (Users, Learning Resources, Quiz Questions, Settings), self-demotion/self-disable guards, HTTPS validation on resources, delete confirmation modals, and strict blocking of all student data routes.
10. **AI Skill Coach:** Student-only conversational assistant (`POST /api/coach`, `/coach` UI) using a 5-step tool loop (`getSkills`, `searchEvidence`, `getLatestGapReport`, `getAssessmentHistory`, `getLearningResources`), post-generation unsupported skill-claim removal, 800-char limit, and deterministic rule-based fallback.

---

## Privacy & Access Rules

- **Strict Student Ownership:** Every profile, skill, evidence, chunk, circular, report, learning path, assessment attempt, resume, and coach request filters strictly by `req.user.profileId` / `req.user.id`.
- **Admin Isolation:** Admins manage users, curated learning resources, quiz questions, and system settings under `/api/admin/*`. Every student-data endpoint (`/api/evidence*`, `/api/reports*`, `/api/job-circulars*`, `/api/profile*`, `/api/resume`, `/api/learning-paths*`, `/api/dashboard/stats`, `/api/student-skills*`, `/api/assessments*`, `/api/coach`) enforces `requireRole('student')`, returning `403 FORBIDDEN` to admin tokens. Admin routes never read `Evidence`, `EvidenceChunk`, `uploads/`, `JobCircular`, or `SkillGapReport`.

---

## API Overview

| Method | Path | Access | Purpose |
|---|---|---|---|
| `GET` | `/api/health` | Public | Server & database health status |
| `POST` | `/api/auth/register` | Public (rate-limited) | Register student account & profile |
| `POST` | `/api/auth/login` | Public (rate-limited) | Authenticate & set JWT cookie (blocks inactive users) |
| `POST` | `/api/auth/logout` | Authenticated | Clear session cookie |
| `GET` | `/api/auth/me` | Authenticated | Current user and profile summary |
| `GET` / `PUT` | `/api/profile` | Student | Read or update profile (including `major`, `degreeLevel`, `summary`, `projects`) |
| `POST` / `PUT` / `DELETE` | `/api/profile/experience` (`/:expId`) | Student | Create, edit, or delete experience entries |
| `GET` | `/api/resume` | Student | Generate & download multi-page `resume.pdf` |
| `GET` / `POST` | `/api/skills` | Public (`GET`) / Auth (`POST`) | List or add skill catalog items |
| `GET` / `POST` / `DELETE` | `/api/student-skills` (`/:id`) | Student | Manage recorded student skills |
| `GET` / `POST` / `DELETE` | `/api/evidence` (`/:id`) | Student | Upload, list, view, or delete evidence files & chunks |
| `GET` | `/api/evidence/search?q=...` | Student | Semantic chunk retrieval (keyword fallback if unavailable) |
| `GET` / `POST` | `/api/job-circulars` (`/:id`) | Student | Submit circular & inspect extracted skills/requirements |
| `POST` / `PUT` | `/api/job-circulars/:id/confirm-requirements`, `/profile-requirements` | Student | Confirm required skills or edit eligibility criteria |
| `POST` | `/api/job-circulars/:id/analyze` | Student | Run (or re-run) gap + eligibility analysis |
| `GET` | `/api/reports` (`/:id`) | Student | List or view skill-gap reports with `previousReportComparison` |
| `POST` | `/api/reports/:id/items/:itemId/flag` | Student | Flag a skill or eligibility check for review |
| `GET` / `PATCH` | `/api/learning-paths/:reportId`, `/:pathId/steps/:stepId` | Student | Generate roadmap & update step progress |
| `GET` / `POST` | `/api/assessments`, `/history`, `/:id`, `/:id/submit` | Student | List quizzes, view attempt history, submit quiz |
| `POST` | `/api/coach` | Student | Ask the tool-using AI Skill Coach (`<= 800` chars) |
| `GET` | `/api/dashboard/stats` | Student | Aggregated workspace metrics |
| `GET` / `PATCH` | `/api/admin/users` (`/:id`) | Admin | List users & update role or `isActive` (no `passwordHash`) |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/admin/resources` (`/:id`) | Admin | CRUD curated learning resources (`https://` validated) |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/admin/assessments` (`/:id/questions/:questionId`) | Admin | CRUD skill assessments and quiz questions |
| `GET` / `PUT` | `/api/admin/settings` | Admin | Read and update system key/value settings |

---

## AI Design & Deterministic Fallbacks

- **Rule-Based Extraction & Eligibility:** Uses a 120-skill catalog (`server/seed/skills.json`) with case-sensitive word-boundary rules (preventing `"Java"` inside `"JavaScript"` or lowercase `"go"` matching `Go`), plus regex + canonical major alias mapping (`server/src/utils/majorAliases.js`) for degree, major, and experience years.
- **Local Semantic Retrieval:** Uses normalized ONNX sentence embeddings (`Xenova/all-MiniLM-L6-v2` via `@huggingface/transformers`) computed at evidence upload time. Status classifications (`matched`, `partial`, `missing_evidence`, `gap`) are always decided by deterministic thresholds (`STRONG_SIM=0.55`, `WEAK_SIM=0.35`) and rules—never by an LLM. If the embedding model fails to load, `ragService` returns `null` and callers seamlessly fall back to keyword matching.
- **Optional Free LLM Assistance:** Configured via `LLM_PROVIDER` (`none` by default, `gemini`, or `ollama`) with 20s timeouts, 1 retry, 10 calls/minute rate limiting, API-key log redaction, verbatim `sourceSentence` verification for requirement/skill extraction, 300-character explanation caps with invented-skill rejection, and rule-based coaching fallback.

---

## Evaluation Results (`server/eval/results.json`)

Measured using `npm run eval` across `server/eval/circulars.json` (10 tuning + 20 held-out test circulars) and 30 synthetic evidence artifacts in `server/eval/evidence/` (`.txt`, `.md`, `.js`, `.ts`, `.py`, `.sql`, `.pdf`, `.docx`, plus empty/short/corrupt/unsupported edge files):

| Metric | Result | Target | Status |
|---|---|---|---|
| Skill Extraction Precision (20 test circulars) | **91.0%** | — | Info |
| Skill Extraction Recall (20 test circulars) | **97.9%** | — | Info |
| Skill Extraction F1 (20 test circulars) | **94.3%** | `>= 80.0%` | **PASS** |
| Text Extraction Success (26 supported files) | **100.0% (26/26)** | `>= 95.0%` | **PASS** |
| Edge/Negative Handling (empty/short/corrupt/unsupported) | **4/4** | — | Info |
| Evidence Retrieval Top-3 Accuracy (`Xenova/all-MiniLM-L6-v2`) | **100.0% (26/26)** | `>= 80.0%` | **PASS** |
| Evidence Retrieval Top-3 Baseline (Keywords) | **96.2% (25/26)** | Baseline | Info |
| Gap Status Correctness (7 controlled checks) | **100.0% (7/7)** | `>= 80.0%` | **PASS** |
| Skills Marked `matched` Without Evidence | **0** | `0` | **PASS** |
| Average Gap Analysis Time | **301.67 ms** | `< 10000 ms` | **PASS** |

---

## Known Limitations

- **Scanned / Image-Only PDFs:** Text extraction uses `pdf-parse` text streams and does not perform OCR, so image-only PDFs return `status: "failed"` with a clear prompt.
- **Short Evidence Documents (< 20 words):** `chunkTextWords` intentionally skips chunks under 20 words to avoid noisy embeddings, so very short text files may produce 0 searchable semantic chunks.
- **Rule-Based Skill Homonyms:** Ambiguous tokens such as `"Next.js"` / `"CSS"` / `"JavaScript"` keywords in surrounding prose can occasionally introduce minor false positives in keyword extraction (measured 91.0% precision / 94.3% F1 on the 20 held-out test circulars).
- **LLM Rate Limit:** The optional free-tier `llmClient` enforces an in-memory cap of 10 calls per minute; above that threshold it automatically falls back to deterministic templates and rule routing.
