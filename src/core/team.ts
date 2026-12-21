import { services, hasRates, type Role, type Provider, type Profile, type RequestSpec } from '../shared'

// Groups describe known connection operators, not the lineage of model weights.
// Custom gateways cannot prove independence, even if they use a familiar model ID.
export function family(provider: Provider) {
  switch (provider) {
    case 'openai':
    case 'codex':
      return 'OpenAI'
    case 'claude':
    case 'claudeCode':
    case 'claudePlan':
      return 'Anthropic'
    case 'kimi':
    case 'kimiCode':
      return 'Moonshot'
    case 'zcode':
    case 'glm':
      return 'Z.ai'
    case 'ollama':
      return 'Ollama 本地'
    case 'compatible':
    case 'openrouter':
      return undefined
    default:
      return services[provider][0]
  }
}

function matches(p: Profile, role: Role) {
  return p.enabled && p.skills.includes(role.skill) && (!role.pin || p.id === role.pin)
}

export function reviewBoundary(
  roles: Role[],
  models: Profile[],
  spec: Pick<RequestSpec, 'localOnly' | 'budget'>,
) {
  const reviewer = roles.find((r) => r.id === 'reviewer')
  if (!reviewer || spec.localOnly) return
  const eligible = models.filter(
    (p) => family(p.provider) && (services[p.provider][1] !== 'api' || (spec.budget > 0 && hasRates(p))),
  )
  // Stable first match in the authorized list. Bindings always take priority.
  for (const p of eligible) {
    if (!matches(p, reviewer)) continue
    const reserved = family(p.provider)!
    if (
      roles.every(
        (r) =>
          r.id === 'reviewer' || eligible.some((m) => family(m.provider) !== reserved && matches(m, r)),
      )
    )
      return reserved
  }
}

export function withinBoundary(p: Profile, role: Role, reserved?: string) {
  if (!reserved) return true
  const group = family(p.provider)
  return !!group && (role.id === 'reviewer' ? group === reserved : group !== reserved)
}
