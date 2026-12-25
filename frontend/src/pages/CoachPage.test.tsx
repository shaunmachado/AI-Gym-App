import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../services/api'
import { answerBlocks, knowledgeApi, parseAnswerLine } from '../services/knowledge'
import type { AskResponse, KnowledgePassage } from '../types/knowledge'
import CoachPage from './CoachPage'

const passage = (number: number, overrides: Partial<KnowledgePassage> = {}): KnowledgePassage => ({
  number,
  chunk_id: number * 10,
  document_id: number,
  title: `Note ${number}`,
  heading: `Section ${number}`,
  content: `Content of note ${number}.`,
  evidence: 'research',
  citation: `Author ${number}. Study. 2020.`,
  url: null,
  score: 0.8,
  cited: false,
  ...overrides,
})

const response = (overrides: Partial<AskResponse>): AskResponse => ({
  question: 'How long should I rest?',
  status: 'answered',
  answer: null,
  notice: null,
  model: 'claude-opus-5-5',
  passages: [],
  used_personal_data: false,
  ...overrides,
})

describe('CoachPage', () => {
  it('asks a question and shows the answer with its cited sources', async () => {
    const ask = vi.spyOn(knowledgeApi, 'ask').mockResolvedValue(
      response({
        answer: 'Rest **2 to 3 minutes** on big lifts [1].\n- Shorter for curls [2]\n- Ignore [9]',
        passages: [passage(1, { cited: true }), passage(2, { cited: true }), passage(3, { evidence: 'practice' })],
      }),
    )
    render(<CoachPage />)
    await userEvent.type(screen.getByLabelText('Ask a training question'), 'How long should I rest?')
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }))

    expect(ask).toHaveBeenCalledWith('How long should I rest?')
    expect(await screen.findByText('2 to 3 minutes')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Source 1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Source 2' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Source 9' })).not.toBeInTheDocument()

    const sources = screen.getByRole('region', { name: 'Sources' })
    expect(within(sources).getByText('Sources cited')).toBeInTheDocument()
    expect(within(sources).getByText('Also relevant')).toBeInTheDocument()
    expect(within(sources).getByText('Coaching practice')).toBeInTheDocument()
    expect(within(sources).getByText('Author 1. Study. 2020.')).toBeInTheDocument()
    expect(screen.queryByText('Used your food log')).not.toBeInTheDocument()
    expect(screen.getByText(/Answers can use your food log and nutrition targets/)).toHaveTextContent(
      'does not see your workout history yet',
    )
  })

  it('labels answers that used the food log', async () => {
    const ask = vi.spyOn(knowledgeApi, 'ask').mockResolvedValue(
      response({
        question: 'Am I eating enough protein?',
        answer: 'You averaged 120 g a day against your 160 g target.',
        used_personal_data: true,
      }),
    )
    render(<CoachPage />)
    await userEvent.click(screen.getByRole('button', { name: 'Am I eating enough protein?' }))
    expect(ask).toHaveBeenCalledWith('Am I eating enough protein?')
    expect(await screen.findByText('Used your food log')).toBeInTheDocument()
    expect(screen.getByText('You averaged 120 g a day against your 160 g target.')).toBeInTheDocument()
  })

  it('shows the notes and the notice when no API key is configured', async () => {
    vi.spyOn(knowledgeApi, 'ask').mockResolvedValue(
      response({
        status: 'ai_not_configured',
        notice: 'Written answers need an Anthropic API key.',
        passages: [passage(1)],
      }),
    )
    render(<CoachPage />)
    await userEvent.click(screen.getByRole('button', { name: EXAMPLES_FIRST }))
    expect(await screen.findByText('Written answers need an Anthropic API key.')).toBeInTheDocument()
    expect(screen.getByText('Most relevant notes')).toBeInTheDocument()
    expect(screen.getByText('Content of note 1.')).toBeInTheDocument()
  })

  it('shows an error when the request fails', async () => {
    vi.spyOn(knowledgeApi, 'ask').mockRejectedValue(new ApiError(500, 'Server exploded'))
    render(<CoachPage />)
    await userEvent.type(screen.getByLabelText('Ask a training question'), 'Deload?{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('Server exploded')
  })
})

const EXAMPLES_FIRST = 'How many sets per week should I do for chest?'

describe('answer parsing', () => {
  it('splits text, bold and citation markers', () => {
    expect(parseAnswerLine('A **b** [1, 2] c[3]')).toEqual([
      { kind: 'text', text: 'A ' },
      { kind: 'bold', text: 'b' },
      { kind: 'text', text: ' ' },
      { kind: 'cite', number: 1 },
      { kind: 'cite', number: 2 },
      { kind: 'text', text: ' c' },
      { kind: 'cite', number: 3 },
    ])
  })

  it('groups bullets into lists', () => {
    expect(answerBlocks('Intro\n\n- one\n- two\n1. three\nEnd')).toEqual([
      { kind: 'p', line: 'Intro' },
      { kind: 'list', items: ['one', 'two', 'three'] },
      { kind: 'p', line: 'End' },
    ])
  })
})
