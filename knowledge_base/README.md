# Knowledge base

Curated fitness notes that the AI coach retrieves from (retrieval-augmented generation).

Each `.md` file is one document. The front matter holds its metadata:

| Key | Meaning |
|---|---|
| `title` | Shown as the source name in answers |
| `topics` | Comma-separated keywords, added to each chunk's text to help retrieval |
| `evidence` | `research` (summarises published studies) or `practice` (coaching guidance written for this app) |
| `citation` | The references the note summarises, one per line |
| `url` | Optional link to the main reference |

Each `## ` section becomes one retrievable chunk, so keep sections self-contained.

The notes are short summaries written for this app, in our own words. Check the citations
before relying on them for anything beyond a starter app.

Load or refresh the knowledge base after editing (unchanged files are skipped):

```powershell
cd backend; .venv\Scripts\python -m app.ai.ingest
```
