import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseLimits } from '../src/providers/limits'
import { validLimits } from '../src/shared'

const now = 2000000000000
const primary = { usedPercent: 0, windowDurationMins: 300, resetsAt: now / 1000 + 60 }
const secondary = { usedPercent: 95, windowDurationMins: 10080, resetsAt: now / 1000 + 10000 }

test('official limits prefer codex and retain no credits, identities, unrelated buckets or account data', () => {
  const packet = {
    rateLimits: { limitId: 'other', primary },
    rateLimitsByLimitId: {
      codex: {
        limitId: 'codex',
        primary: { ...primary, ignored: 'private' },
        secondary,
        credits: 'private',
      },
      other: { primary },
    },
    account: 'private',
  }
  assert.deepEqual(parseLimits(packet, now), { at: now, windows: [primary, secondary] })
  assert.deepEqual(parseLimits({ rateLimits: { primary, secondary: null } }, now), {
    at: now,
    windows: [primary],
  })
})
test('missing percentages or unrelated buckets never turn into synthetic zeroes', () => {
  for (const bad of [false, '0', -1, 101, null, undefined, NaN, Infinity])
    assert.equal(parseLimits({ rateLimits: { primary: { usedPercent: bad } } }, now), undefined)
  assert.equal(parseLimits({ rateLimits: { limitId: 'other', primary } }, now), undefined)
  assert.equal(parseLimits({ rateLimitsByLimitId: { other: { primary } } }, now), undefined)
  assert.equal(parseLimits(null, now), undefined)
})
test('snapshots expire on resets, ten minutes, or backwards clock changes', () => {
  const packet = { at: now, windows: [primary, secondary] }
  assert.equal(validLimits(packet, now - 1), undefined)
  assert.deepEqual(validLimits(packet, now + 60000), { at: now, windows: [secondary] })
  assert.equal(validLimits(packet, now + 600000), undefined)
  assert.equal(parseLimits({ rateLimits: { primary } }, now + 60000), undefined)
})
