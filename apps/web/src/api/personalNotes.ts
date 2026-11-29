import http from './http'

export interface PersonalNoteInput {
  kind: 'knowledge' | 'memory'
  title: string
  content: string
}

export interface PersonalNote extends PersonalNoteInput {
  id: number
  updatedAt: string
}

interface PersonalNotePage {
  items: PersonalNote[]
  before?: number
}

const NOTES_URL = '/api/learning/personal-notes'

export const listPersonalNotes = (before?: number, signal?: AbortSignal) =>
  http.get<PersonalNotePage>(NOTES_URL, { params: { before }, signal }).then((res) => res.data)

export const getPersonalNote = (id: number, signal?: AbortSignal) =>
  http.get<PersonalNote>(`${NOTES_URL}/${id}`, { signal }).then((res) => res.data)

export const createPersonalNote = (note: PersonalNoteInput) =>
  http.post<PersonalNote>(NOTES_URL, note).then((res) => res.data)

export const updatePersonalNote = (id: number, note: PersonalNoteInput) =>
  http.put<PersonalNote>(`${NOTES_URL}/${id}`, note).then((res) => res.data)

export const deletePersonalNote = (id: number) =>
  http.delete(`${NOTES_URL}/${id}`).then(() => undefined)
