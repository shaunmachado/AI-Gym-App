import { describe, expect, it, vi } from 'vitest'
import { forgetEditorDrafts } from './editorDraft'

describe('forgetEditorDrafts', () => {
  it('drops the drafts of every editor and user, wherever they are among the other things in storage', () => {
    const keys = [
      'nutrition-draft:4:recipe:new',
      'first-other-thing',
      'nutrition-draft:4:recipe:3',
      'nutrition-draft:4:meal:new',
      'second-other-thing',
      'nutrition-draft:9:meal:12',
      // Not a draft: the name only looks like one.
      'my-nutrition-draft:4:meal:new',
    ]
    for (const key of keys) sessionStorage.setItem(key, 'x')

    forgetEditorDrafts()
    expect(Object.keys(sessionStorage).sort()).toEqual(['first-other-thing', 'my-nutrition-draft:4:meal:new', 'second-other-thing'])

    // Nothing left to drop is fine too.
    forgetEditorDrafts()
    expect(sessionStorage).toHaveLength(3)
  })

  it('leaves the drafts of the one user it is told to, and of nobody whose number only starts the same', () => {
    const mine = ['nutrition-draft:4:recipe:new', 'nutrition-draft:4:meal:12']
    for (const key of [...mine, 'nutrition-draft:41:recipe:new', 'nutrition-draft:9:meal:new', 'other']) sessionStorage.setItem(key, 'x')

    forgetEditorDrafts(4)
    expect(Object.keys(sessionStorage).sort()).toEqual(['nutrition-draft:4:meal:12', 'nutrition-draft:4:recipe:new', 'other'])

    // A user who has none loses nothing, and the others lose theirs.
    forgetEditorDrafts(0)
    expect(Object.keys(sessionStorage)).toEqual(['other'])
  })

  it('does nothing when storage is switched off', () => {
    vi.spyOn(Storage.prototype, 'key').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    })
    sessionStorage.setItem('nutrition-draft:4:meal:new', 'x')
    expect(() => forgetEditorDrafts()).not.toThrow()
  })
})
