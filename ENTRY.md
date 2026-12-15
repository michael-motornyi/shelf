# Project Specification: ScreenMind (AI Screenshot Parser & Memory Vault)

## 1. Objective
Build a full-stack web application that allows me to upload phone screenshots, automatically extracts structured information using a Vision-Language Model (VLM), stores the parsed entities in a local database, and provides a searchable, filterable library.

**Phase 1 Focus:** Recognizing and parsing **Movies & TV Shows** from screenshots (e.g., Netflix/Letterboxd/IMDb screens, Instagram reels, or social media recommendations).
**Architecture Goal:** Design the ingestion and extraction pipeline to be modular so new categories (e.g., books, places, articles, products) can be added easily in the future.

## 2. Tech Stack
- **Framework:** Next.js
- **Database:** SQLite with Prisma ORM (zero-config local storage)
- **AI / Vision Extraction:** Configurable provider supporting OpenAI-compatible Vision APIs (e.g., `gpt-4o-mini` or local `Ollama` with `llava`/`llama3.2-vision` via environment variables)
- **Validation:** Zod (for strict JSON schema enforcement on LLM outputs)
- **UI Components:** Lucide React icons, clean card-based responsive layout (mobile-friendly for uploading directly from a phone browser)

## 3. Core Data Model (`prisma/schema.prisma`)
Design a schema that separates the raw screenshot from the polymorphic parsed items:
- `Screenshot`: `id`, `imageUrl` (stored locally in `/public/uploads`), `rawOcrSummary`, `category` (e.g., `"MOVIE"`, `"UNKNOWN"`), `status` (`PENDING`, `PROCESSED`, `FAILED`), `createdAt`.
- `MovieItem`: `id`, `screenshotId` (relation), `title`, `releaseYear` (nullable), `mediaType` (`MOVIE` | `TV_SHOW`), `genre` (JSON string or comma-separated), `streamingPlatform` (nullable, detected from UI context), `synopsis` (short AI-generated or extracted summary), `confidenceScore`, `watched` (boolean, default false), `userNotes` (nullable), `createdAt`.

## 4. Architecture & Modularity Requirements
Create a clean `/src/lib/parsers/` directory:
- `classifier.ts`: First-pass prompt/logic that inspects the image and determines its category (`MOVIE`, `OTHER`).
- `movieParser.ts`: Takes the screenshot, sends it to the Vision LLM with a strict Zod schema (`MovieExtractionSchema`), and extracts:
  - Movie/Show Title (cleaned of UI clutter like "Watch Now" or battery icons)
  - Release Year (if visible or inferable with high confidence)
  - Media Type (Movie vs. TV Series)
  - Platform/Source (e.g., Netflix, YouTube, TikTok, Letterboxd, IMDb)
  - Brief context/notes visible in the screenshot (e.g., "Recommended by @user" or rating)
- `registry.ts`: A central router mapping categories to their respective parsers so adding a `bookParser.ts` later only requires registering it here.

## 5. Features & User Flow
1. **Upload & Capture View:**
   - Drag-and-drop zone + mobile-friendly file picker (`accept="image/*"`, supporting multiple files at once).
   - Automatic upload -> classification -> extraction pipeline with loading states.
2. **Movie Vault (Dashboard):**
   - Responsive grid displaying movie cards with the original screenshot thumbnail (clickable to view full-size), extracted title, year, platform badge, and watched toggle.
   - Search bar (filters by title, platform, or notes) and filter tabs (`All`, `Unwatched`, `Watched`).
3. **Detail & Edit Drawer/Modal:**
   - View the full original screenshot alongside the extracted fields.
   - Allow manual editing of extracted fields in case the AI misread a title.
   - Delete item + cleanup associated image file.

## 6. Execution Plan
Please implement this step-by-step:
1. Initialize the Next.js project structure, install dependencies (`prisma`, `@prisma/client`, `zod`, `lucide-react`, `openai`), and configure `.env.example` with `VISION_API_BASE_URL`, `VISION_API_KEY`, and `VISION_MODEL`.
2. Set up the SQLite database and Prisma schema, and run the initial migration.
3. Build the modular Vision LLM client and the `movieParser` using structured outputs (`zodResponseFormat` or JSON mode).
4. Create the API routes (`POST /api/upload`, `GET /api/movies`, `PATCH /api/movies/[id]`, `DELETE /api/movies/[id]`).
5. Build the responsive frontend UI (Upload dropzone, Movie Grid, Detail Modal).
6. Verify there are no TypeScript or lint errors and provide instructions on how to run it locally.
