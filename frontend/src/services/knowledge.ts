import type { AskResponse, KnowledgePassage } from '../types/knowledge'
import { todayIso } from '../utils/dates'
import { request } from './api'
import { toQuery } from './query'

export const knowledgeApi = {
  /** Sends the device's date as `today`, so the coach reads the same days as the food diary. */
  ask: (question: string) =>
    request<AskResponse>('/ai/knowledge/ask', { method: 'POST', body: JSON.stringify({ question, today: todayIso() }) }),
  search: (q: string, limit = 5) => request<KnowledgePassage[]>(`/ai/knowledge/search${toQuery({ q, limit })}`),
}

export type AnswerPiece = { kind: 'text'; text: string } | { kind: 'cite'; number: number } | { kind: 'bold'; text: string }

/** Split one line of an answer into text, **bold** runs and [n] / [1, 2] citation markers. */
export function parseAnswerLine(line: string): AnswerPiece[] {
  const pieces: AnswerPiece[] = []
  const pattern = /\[(\d+(?:\s*,\s*\d+)*)\]|\*\*(.+?)\*\*/g
  let last = 0
  for (const match of line.matchAll(pattern)) {
    const index = match.index ?? 0
    if (index > last) pieces.push({ kind: 'text', text: line.slice(last, index) })
    if (match[1]) for (const n of match[1].split(',')) pieces.push({ kind: 'cite', number: Number(n.trim()) })
    else pieces.push({ kind: 'bold', text: match[2] })
    last = index + match[0].length
  }
  if (last < line.length) pieces.push({ kind: 'text', text: line.slice(last) })
  return pieces
}

/** Group answer lines into paragraphs and bullet lists. */
export function answerBlocks(answer: string): ({ kind: 'p'; line: string } | { kind: 'list'; items: string[] })[] {
  const blocks: ({ kind: 'p'; line: string } | { kind: 'list'; items: string[] })[] = []
  for (const raw of answer.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const bullet = /^(?:[-*•]|\d+\.)\s+(.*)$/.exec(line)
    const previous = blocks.at(-1)
    if (bullet) {
      if (previous?.kind === 'list') previous.items.push(bullet[1])
      else blocks.push({ kind: 'list', items: [bullet[1]] })
    } else {
      blocks.push({ kind: 'p', line: line.replace(/^#+\s*/, '') })
    }
  }
  return blocks
}
