import { services, type Level, type Profile, type Pricing, type Provider } from '../shared'

export type Offer = {
  id: string
  tier?: Level
  input: number
  output: number
  pricing: Pricing
  cny?: [number, number]
  note?: string
}
export type Market = { provider: Provider; offers: Offer[] }
export const sources = {
  official: '官方价目表',
  'models.dev': 'Models.dev 参考',
  openrouter: 'OpenRouter 目录',
}
export const catalogDate = '2026-12-21'
// ECB 2026-12-18. Use the same USD snapshot when offline or resuming a task.
// The original RMB figures remain visible in the editor. See docs/PRICING.md.
export const fx = { date: '2026-12-18', cnyPerUsd: 7.1757 / 1.0704 }
export const usdFromCny = (amount: number) => Math.ceil((amount * 1e6) / fx.cnyPerUsd) / 1e6

type Band = [from: number, input: number, output: number]
type Row = [model: string, input: number, output: number, tier: Level, bands?: Band[]]
function rates(
  rows: Row[],
  currency: 'USD' | 'CNY' = 'USD',
  note?: string,
  source: Pricing['source'] = 'official',
): Offer[] {
  const convert = currency === 'CNY' ? usdFromCny : (n: number) => n
  return rows.map(([id, input, output, tier, bands]) => ({
    id,
    input: convert(input),
    output: convert(output),
    tier,
    ...(currency === 'CNY' ? { cny: [input, output] as [number, number] } : {}),
    ...(note ? { note } : {}),
    pricing: {
      source,
      asOf: catalogDate,
      ...(bands
        ? { bands: bands.map(([from, a, b]) => ({ from, input: convert(a), output: convert(b) })) }
        : {}),
    },
  }))
}
const anthropic = rates([
  ['claude-sonnet-5-5', 2, 10, 2],
  ['claude-haiku-5-5', 0.1, 0.5, 1, [[100001, 0.5, 2.5]]],
  ['claude-opus-5-5', 4, 20, 3],
  ['claude-fable-5-2', 8, 40, 3],
  ['claude-sonnet-5', 2, 10, 2],
  ['claude-opus-5', 5, 25, 3],
  ['claude-sonnet-4-6', 3, 15, 2],
  ['claude-haiku-4-5', 1, 5, 1],
  ['claude-haiku-4-5-20251001', 1, 5, 1],
  ['claude-opus-4-8', 5, 25, 3],
  ['claude-opus-4-7', 5, 25, 3],
  ['claude-opus-4-6', 5, 25, 3],
])
const directory: Partial<Record<Provider, Offer[]>> = {
  openai: rates([
    ['gpt-6.2-sol', 2, 10, 2, [[272001, 4, 15]]],
    ['gpt-6-luna', 0.1, 0.5, 1, [[272001, 0.2, 0.75]]],
    ['gpt-6.3-astra', 8, 40, 3, [[272001, 16, 60]]],
    ['gpt-6.1-terra', 1, 5, 2, [[272001, 2, 7.5]]],
    ['gpt-6.2-astra', 8, 40, 3, [[272001, 16, 60]]],
    ['gpt-6-astra', 10, 50, 3, [[272001, 20, 75]]],
    ['gpt-6.1-sol', 2, 10, 2, [[272001, 4, 15]]],
    ['gpt-6-sol', 2, 10, 2, [[272001, 4, 15]]],
    ['gpt-5.6-sol', 5, 30, 3, [[272001, 10, 45]]],
    ['gpt-5.6-terra', 2, 12, 2, [[272001, 4, 18]]],
    ['gpt-5.6-luna', 0.2, 1.2, 1, [[272001, 0.4, 1.8]]],
    ['gpt-5.5', 5, 30, 3, [[272001, 10, 45]]],
    ['gpt-5.4', 2.5, 15, 3, [[272001, 5, 22.5]]],
    ['gpt-5.4-mini', 0.75, 4.5, 2],
    ['gpt-5.4-nano', 0.2, 1.25, 1],
    ['gpt-5.2', 1.75, 14, 3],
    ['gpt-5.1', 1.25, 10, 3],
    ['gpt-5-mini', 0.25, 2, 2],
    ['gpt-5-nano', 0.05, 0.4, 1],
    ['gpt-4.1', 2, 8, 2],
    ['gpt-4.1-mini', 0.4, 1.6, 1],
    ['gpt-4.1-nano', 0.1, 0.4, 1],
    ['gpt-4o', 2.5, 10, 2],
    ['gpt-4o-mini', 0.15, 0.6, 1],
  ]),
  deepseek: rates(
    [
      ['deepseek-flash', 0.3, 1.2, 2],
      ['deepseek-v4-pro', 1.32, 3.96, 3],
      ['deepseek-v4-flash', 0.3, 1.2, 2],
    ],
    'USD',
    '按高峰时段、未命中缓存估算',
  ),
  claude: anthropic,
  claudeCode: anthropic,
  gemini: rates([
    ['gemini-4-hydrogen', 1.5, 7.5, 2],
    ['gemini-3.5-flash-lite', 0.3, 2.5, 1],
    ['gemini-4-neon', 3, 15, 3],
    ['gemini-4-carbon', 4, 20, 3],
    ['gemini-3.1-flash-lite', 0.25, 1.5, 1],
  ]),
  glm: rates(
    [
      ['glm-5.4', 8, 28, 3],
      ['glm-5.3-flash', 0.8, 2.8, 1],
      ['glm-5.3', 8, 28, 3],
      ['glm-5.3-flashx', 2, 7, 2],
      ['glm-5.2', 8, 28, 3],
      ['glm-5.1', 6, 24, 3, [[32000, 8, 28]]],
      ['glm-5-turbo', 5, 22, 2, [[32000, 7, 26]]],
      ['glm-5', 4, 18, 3, [[32000, 6, 22]]],
      ['glm-4.7-flashx', 0.5, 3, 1],
      ['glm-4.7-flash', 0, 0, 1],
    ],
    'CNY',
  ),
  minimax: rates(
    [
      ['MiniMax-M4', 5, 20, 3],
      ['MiniMax-M3.1-Flash', 1, 4, 1],
      ['MiniMax-M4-Highspeed', 10, 40, 3],
    ],
    'CNY',
  ),
  qwen: rates(
    [
      ['qwen3.8-flash', 0.8, 2.7, 1],
      ['qwen4-max', 10, 30, 3],
      ['qwen3.7-plus', 2, 8, 2, [[256001, 6, 24]]],
      [
        'qwen3.7-flash',
        0.2,
        0.8,
        1,
        [
          [32001, 0.6, 2.4],
          [256001, 1.2, 4.8],
        ],
      ],
      ['qwen3.6-plus', 2, 12, 2, [[256001, 8, 48]]],
      ['qwen3.6-flash', 1.2, 7.2, 1, [[256001, 4.8, 28.8]]],
      [
        'qwen3.5-plus',
        0.8,
        4.8,
        2,
        [
          [128001, 2, 12],
          [256001, 4, 24],
        ],
      ],
      [
        'qwen3.5-flash',
        0.2,
        2,
        1,
        [
          [128001, 0.8, 8],
          [256001, 1.2, 12],
        ],
      ],
      [
        'qwen-plus',
        0.8,
        8,
        2,
        [
          [128001, 2.4, 24],
          [256001, 4.8, 64],
        ],
      ],
      [
        'qwen-flash',
        0.15,
        1.5,
        1,
        [
          [128001, 0.6, 6],
          [256001, 1.2, 12],
        ],
      ],
      ['qwen-max', 2.4, 9.6, 3],
    ],
    'CNY',
    '中国内地标准价，思考与非思考取较高档',
  ),
  kimi: rates(
    [
      ['kimi-k3.1-pro', 1.9437, 10.1671, 3],
      ['kimi-k3', 2.9879, 14.9395, 3],
      ['kimi-k3.1-pro-highspeed', 3.8874, 20.3342, 3],
    ],
    'USD',
    '中国区公开参考价，缓存写入可能另计',
    'models.dev',
  ),
}
export function catalog(provider: Provider): readonly Offer[] {
  return directory[provider] ?? []
}

// Keep the exact API ID on disk and on the wire. The old and new Flash IDs
// represent a single choice when selecting routes for one credential.
export function routeName(provider: Provider, model: string) {
  const id = model.trim()
  return provider === 'deepseek' && ['deepseek-v4-flash', 'deepseek-v4-flash-vision-exp'].includes(id)
    ? 'deepseek-flash'
    : id
}
const keywords: Partial<Record<Provider, string>> = {
  glm: '智谱清言 bigmodel 智谱AI',
  qwen: '阿里云 通义千问 百炼',
  kimi: '月之暗面 moonshot',
  claude: 'anthropic',
  gemini: '谷歌 google',
  deepseek: '深度求索',
  minimax: '海螺',
}
export type Choice = { provider: Provider; id: string; offer?: Offer; account?: boolean }
// Fuzzy matching is for navigation only. Prices use the selected canonical ID.
function searchKey(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ ._\-/:]/g, '')
}
export function findModels(
  provider: Provider,
  query: string,
  account: string[] = [],
  market?: Market,
  cross = false,
): Choice[] {
  const key = searchKey(query)
  const prices = new Map<string, Offer>()
  for (const offer of catalog(provider)) prices.set(offer.id, offer)
  if (market?.provider === provider && provider !== 'compatible' && services[provider][1] === 'api') {
    for (const offer of market.offers)
      if (prices.get(offer.id)?.pricing.source !== 'official') prices.set(offer.id, offer)
  }
  const ids = new Set([...account, ...prices.keys()])
  const listed = new Set(account)
  const matches = (p: Provider, id: string) =>
    searchKey(id).includes(key) ||
    ((keywords[p] ?? '') + ' ' + services[p][0])
      .split(' ')
      .some((word) => !!word && searchKey(word).includes(key))
  const result: Choice[] = []
  for (const id of ids)
    if (!key || matches(provider, id))
      result.push({ provider, id, account: listed.has(id), offer: prices.get(id) })
  if (cross && catalog(provider).length && key.length >= 2 && !ids.has(query.trim())) {
    for (const p of Object.keys(directory) as Provider[]) {
      if (p === provider || p === 'claudeCode' || (provider === 'claudeCode' && p === 'claude')) continue
      for (const offer of catalog(p))
        if (matches(p, offer.id)) result.push({ provider: p, id: offer.id, offer })
    }
  }
  if (key) result.sort((a, b) => Number(searchKey(b.id) === key) - Number(searchKey(a.id) === key))
  return result
}
export function matchPrice(provider: Provider, id: string, online?: Market) {
  if (services[provider][1] !== 'api' || provider === 'compatible') return
  const local = catalog(provider).find((o) => o.id === id.trim())
  // Community metadata supplements vendor prices, never undercuts a pinned official rate.
  if (local?.pricing.source === 'official') return local
  return (
    (online?.provider === provider ? online.offers.find((o) => o.id === id.trim()) : undefined) ?? local
  )
}
export function pricedFields(offer?: Offer): Pick<Profile, 'input' | 'output' | 'pricing'> {
  return { input: offer?.input ?? null, output: offer?.output ?? null, pricing: offer?.pricing }
}

export function differentRates(profile: Profile, offer = matchPrice(profile.provider, profile.model)) {
  if (!offer) return false
  return (
    profile.input !== offer.input ||
    profile.output !== offer.output ||
    JSON.stringify(profile.pricing?.bands ?? []) !== JSON.stringify(offer.pricing.bands ?? [])
  )
}
