export type Evidence = 'research' | 'practice'

export interface KnowledgePassage {
  number: number
  chunk_id: number
  document_id: number
  title: string
  heading: string | null
  content: string
  evidence: Evidence
  citation: string | null
  url: string | null
  score: number
  cited: boolean
}

export type AnswerStatus = 'answered' | 'ai_not_configured' | 'ai_error'

export interface AskResponse {
  question: string
  status: AnswerStatus
  answer: string | null
  notice: string | null
  model: string | null
  passages: KnowledgePassage[]
  /** Whether the user's food log, targets or profile were sent to the model with the question. */
  used_personal_data: boolean
}
