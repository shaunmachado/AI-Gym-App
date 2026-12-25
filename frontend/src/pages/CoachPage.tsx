import { BookOpen, Bot, ExternalLink, Info, Send, Utensils } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Button, Card, ErrorText } from '../components/ui'
import { ApiError } from '../services/api'
import { answerBlocks, knowledgeApi, parseAnswerLine } from '../services/knowledge'
import type { AskResponse, KnowledgePassage } from '../types/knowledge'

const EXAMPLES = [
  'How many sets per week should I do for chest?',
  'My bench press is stuck. What should I change?',
  'How long should I rest between squat sets?',
  'When should I take a deload week?',
  'Am I eating enough protein?',
]

const COMING_NEXT = [
  'Chat about your own workout history and progress',
  'Progressive overload recommendations you can accept or reject',
  'Post-workout analysis',
  'AI-generated programs you approve',
]

function focusSource(number: number) {
  const element = document.getElementById(`source-${number}`)
  element?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  element?.focus({ preventScroll: true })
}

function AnswerLine({ line, numbers }: { line: string; numbers: Set<number> }) {
  return (
    <>
      {parseAnswerLine(line).map((piece, i) => {
        if (piece.kind === 'text') return <span key={i}>{piece.text}</span>
        if (piece.kind === 'bold') return <strong key={i}>{piece.text}</strong>
        if (!numbers.has(piece.number)) return null // never link to a source that was not supplied
        return (
          <button
            key={i}
            type="button"
            onClick={() => focusSource(piece.number)}
            aria-label={`Source ${piece.number}`}
            className="mx-0.5 inline-grid h-5 min-w-5 place-items-center rounded-md bg-accent/15 px-1 align-text-top
              text-xs font-semibold text-accent hover:bg-accent/25"
          >
            {piece.number}
          </button>
        )
      })}
    </>
  )
}

function Answer({ answer, passages }: { answer: string; passages: KnowledgePassage[] }) {
  const numbers = new Set(passages.map((p) => p.number))
  return (
    <div className="space-y-3 text-[15px] leading-relaxed text-neutral-200">
      {answerBlocks(answer).map((block, i) =>
        block.kind === 'p' ? (
          <p key={i}>
            <AnswerLine line={block.line} numbers={numbers} />
          </p>
        ) : (
          <ul key={i} className="list-disc space-y-1 pl-5">
            {block.items.map((item, j) => (
              <li key={j}>
                <AnswerLine line={item} numbers={numbers} />
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  )
}

function EvidenceBadge({ evidence }: { evidence: KnowledgePassage['evidence'] }) {
  return evidence === 'research' ? (
    <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-300">Research</span>
  ) : (
    <span className="rounded-md bg-neutral-500/20 px-2 py-0.5 text-xs text-neutral-300">Coaching practice</span>
  )
}

function SourceCard({ passage, dim }: { passage: KnowledgePassage; dim: boolean }) {
  return (
    <article
      id={`source-${passage.number}`}
      tabIndex={-1}
      aria-label={`Source ${passage.number}: ${passage.title}`}
      className={`rounded-xl border border-line bg-surface-2 p-4 focus:border-accent focus:outline-none ${dim ? 'opacity-70' : ''}`}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="grid size-6 place-items-center rounded-md bg-accent/15 text-xs font-semibold text-accent">
          {passage.number}
        </span>
        <h3 className="font-medium">
          {passage.title}
          {passage.heading && <span className="text-muted"> · {passage.heading}</span>}
        </h3>
        <EvidenceBadge evidence={passage.evidence} />
      </div>
      <p className="whitespace-pre-line text-sm leading-relaxed text-neutral-300">{passage.content}</p>
      {(passage.citation || passage.url) && (
        <details className="mt-3 text-xs text-muted">
          <summary className="cursor-pointer select-none hover:text-neutral-300">References</summary>
          {passage.citation && <p className="mt-2 whitespace-pre-line">{passage.citation}</p>}
          {passage.url && (
            <a
              href={passage.url}
              target="_blank"
              rel="noreferrer noopener"
              className="mt-2 inline-flex items-center gap-1 text-accent hover:underline"
            >
              Open main reference <ExternalLink size={12} aria-hidden />
            </a>
          )}
        </details>
      )}
    </article>
  )
}

function Sources({ result }: { result: AskResponse }) {
  if (result.passages.length === 0) return null
  const answered = result.status === 'answered'
  const cited = answered ? result.passages.filter((p) => p.cited) : result.passages
  const other = answered ? result.passages.filter((p) => !p.cited) : []
  return (
    <section className="space-y-3" aria-label="Sources">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-muted">
        <BookOpen size={16} aria-hidden /> {answered ? 'Sources cited' : 'Most relevant notes'}
      </h2>
      {cited.map((p) => (
        <SourceCard key={p.chunk_id} passage={p} dim={false} />
      ))}
      {other.length > 0 && (
        <>
          <h2 className="pt-2 text-sm font-semibold text-muted">Also relevant</h2>
          {other.map((p) => (
            <SourceCard key={p.chunk_id} passage={p} dim />
          ))}
        </>
      )}
    </section>
  )
}

export default function CoachPage() {
  const [question, setQuestion] = useState('')
  const [result, setResult] = useState<AskResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function ask(text: string) {
    const trimmed = text.trim()
    if (trimmed.length < 3 || busy) return
    setQuestion(trimmed)
    setBusy(true)
    setError(null)
    try {
      setResult(await knowledgeApi.ask(trimmed))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reach the coach. Try again.')
    } finally {
      setBusy(false)
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    void ask(question)
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-accent/15 text-accent">
          <Bot size={20} aria-hidden />
        </span>
        <div>
          <h1 className="text-2xl font-bold">AI Coach</h1>
          <p className="text-sm text-muted">Answers from a curated, cited knowledge base and your food log</p>
        </div>
      </div>

      <Card>
        <form onSubmit={onSubmit} className="space-y-3">
          <label htmlFor="coach-question" className="block text-sm text-muted">
            Ask a training question
          </label>
          <textarea
            id="coach-question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void ask(question)
              }
            }}
            rows={3}
            maxLength={1000}
            placeholder="e.g. How often should I train each muscle?"
            className="w-full resize-none rounded-xl border border-line bg-surface-2 px-4 py-3 text-base text-neutral-100
              placeholder:text-neutral-500 focus:border-accent focus:outline-none"
          />
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                disabled={busy}
                onClick={() => void ask(example)}
                className="rounded-full border border-line px-3 py-1.5 text-xs text-neutral-300 hover:border-neutral-500
                  disabled:opacity-50"
              >
                {example}
              </button>
            ))}
          </div>
          <Button type="submit" disabled={busy || question.trim().length < 3} className="flex items-center justify-center gap-2">
            <Send size={16} aria-hidden /> {busy ? 'Thinking…' : 'Ask'}
          </Button>
        </form>
      </Card>

      {error && <ErrorText>{error}</ErrorText>}

      {result && !busy && (
        <div className="space-y-4" aria-live="polite">
          {result.answer && (
            <Card>
              <p className="mb-3 text-sm text-muted">{result.question}</p>
              {result.used_personal_data && (
                <p className="mb-3 inline-flex items-center gap-1.5 rounded-md bg-sky-500/15 px-2 py-0.5 text-xs text-sky-300">
                  <Utensils size={12} aria-hidden /> Used your food log
                </p>
              )}
              <Answer answer={result.answer} passages={result.passages} />
            </Card>
          )}
          {result.notice && (
            <p className="flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
              <Info size={16} className="mt-0.5 shrink-0" aria-hidden />
              <span>{result.notice}</span>
            </p>
          )}
          {!result.answer && result.passages.length === 0 && !result.notice && (
            <p className="text-sm text-muted">No notes in the knowledge base match that question yet.</p>
          )}
          <Sources result={result} />
          <p className="text-xs text-muted">
            General training information, not medical advice. Answers can use your food log and nutrition targets,
            but the coach does not see your workout history yet.
          </p>
        </div>
      )}

      <Card>
        <h2 className="mb-2 text-sm font-semibold text-muted">Coming next</h2>
        <ul className="list-inside list-disc space-y-1 text-sm text-neutral-300">
          {COMING_NEXT.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </Card>
    </div>
  )
}
