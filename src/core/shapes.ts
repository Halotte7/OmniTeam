import type { Role } from '../shared'

// Ollama accepts a JSON schema in "format". Keep validation in protocol.ts authoritative
// because remote providers and CLI tools can still return arbitrary text.
type Shape = Record<string, unknown>
const text = { type: 'string' }
const obj = (properties: Record<string, Shape>, required = Object.keys(properties)): Shape => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const array = (items: Shape, maxItems: number, minItems = 0) => ({
  type: 'array',
  items,
  minItems,
  maxItems,
})
const identifiers = ['a', 'b', 'c', 'd', 'e', 'f']
export function planShape(roles: Role[], max: number) {
  const id = { type: 'string', enum: identifiers.slice(0, max) }
  return obj({
    strategy: text,
    jobs: array(
      obj({
        id,
        role: { type: 'string', enum: roles.map((r) => r.id) },
        task: text,
        deps: array(id, max),
        level: { type: 'integer', enum: [1, 2, 3] },
      }),
      max,
      1,
    ),
  })
}
export function draftShape(allowFiles: boolean, peers?: string[]) {
  const fields: Record<string, Shape> = {
    message: text,
    files: allowFiles ? array(obj({ path: text, content: text }), 10) : { const: [] },
  }
  if (peers?.length)
    fields.ask = {
      anyOf: [{ type: 'null' }, obj({ to: { type: 'string', enum: peers }, question: text })],
    }
  return obj(fields, ['message', 'files'])
}
export const answerShape = obj({ message: text })
export const reviewShape = obj({
  approved: { type: 'boolean' },
  feedback: text,
  delivery: text,
  memory: text,
  mustChange: array(text, 10),
})
