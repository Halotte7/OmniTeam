import { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { moneyText } from '../core/money'
import { findModels, type Choice, type Market, type Offer } from '../core/catalog'
import { services, type Provider } from '../shared'

type Props = {
  provider: Provider
  value: string
  account?: string[]
  market?: Market
  select: (id: string, filtering?: boolean) => void
  switchTo?: (provider: Provider, id: string) => void
}

export function ratesText(offer: Pick<Offer, 'input' | 'output'>) {
  return '$' + moneyText(offer.input) + ' / $' + moneyText(offer.output)
}
export function ModelPicker({ provider, value, account, market, select, switchTo }: Props) {
  const local = provider === 'ollama'
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const [expanded, show] = useState(!value)
  const [hot, highlight] = useState(-1)
  const [limit, more] = useState(40)
  const [browse, browsing] = useState(!value)
  const ids = findModels(provider, '', account, market)
  const matches =
    !browse && value.trim() ? findModels(provider, value, account, market, !!switchTo) : ids
  const shown = matches.slice(0, limit)
  const open = expanded && shown.length > 0
  const active = hot >= 0 && hot < shown.length && open ? hot : -1
  const reset = () => {
    highlight(-1)
    more(40)
  }
  function pick(item: Choice) {
    if (item.provider !== provider) return switchTo?.(item.provider, item.id)
    select(item.id)
    show(false)
    reset()
  }
  useEffect(() => {
    if (!account?.length) return
    browsing(true)
    show(account.length > 1 || !account.includes(value))
    reset()
  }, [account])
  useEffect(() => {
    if (active >= 0) document.getElementById(listId + '-' + active)?.scrollIntoView({ block: 'nearest' })
  }, [listId, active])
  return (
    <section className="model-picker">
      <div className="picker-title">
        <label htmlFor={listId + '-id'}>{local ? '本机模型' : '选择模型'}</label>
        {open && !browse && value.trim() ? (
          <small>{matches.length} 个匹配</small>
        ) : account?.length ? (
          <small>
            {local ? '已安装' : '账号返回'} {account.length} 个
          </small>
        ) : (
          !!ids.length && <small>{ids.length} 个参考型号</small>
        )}
      </div>
      <div className="picker-input">
        <Search size={16} />
        <input
          ref={input}
          id={listId + '-id'}
          value={value}
          aria-label="模型 ID"
          role="combobox"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? listId + '-' + active : undefined}
          onFocus={(e) => {
            show(true)
            browsing(true)
            reset()
            e.currentTarget.select()
          }}
          onChange={(e) => {
            select(e.target.value, true)
            browsing(false)
            show(true)
            reset()
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Escape' && expanded) {
              e.preventDefault()
              e.stopPropagation()
              show(false)
              reset()
            } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && matches.length) {
              e.preventDefault()
              show(true)
              const next =
                e.key === 'ArrowDown'
                  ? Math.min(matches.length - 1, active + 1)
                  : active > 0
                    ? active - 1
                    : 0
              if (next >= limit) more(limit + 40)
              highlight(next)
            } else if (e.key === 'Enter') {
              e.preventDefault()
              if (active >= 0) pick(shown[active])
              else if (
                open &&
                (matches.length === 1 || shown[0].id.toLowerCase() === value.trim().toLowerCase())
              )
                pick(shown[0])
              else {
                select(value.trim())
                show(false)
                reset()
              }
            }
          }}
          placeholder={
            local
              ? '搜索本机模型或输入名称'
              : switchTo
                ? '搜索模型或服务商，如 DeepSeek'
                : '搜索或输入完整模型 ID'
          }
          maxLength={120}
        />
        {value && (
          <button
            type="button"
            aria-label="清空型号"
            className="bare icon"
            onClick={() => {
              select('')
              show(true)
              reset()
              input.current?.focus()
            }}
          >
            <X />
          </button>
        )}
        {!!ids.length && (
          <button
            className="bare icon"
            aria-label={open ? '收起型号' : '展开型号'}
            onClick={() => {
              show(!open)
              browsing(true)
              reset()
            }}
          >
            <ChevronDown />
          </button>
        )}
      </div>
      {open && (
        <div className="model-results" role="listbox" aria-label="可选型号" id={listId}>
          {shown.map((item, i) => {
            const { id, offer, account: listed } = item
            return (
              <button
                className={'lookup-option' + (active === i ? ' highlight' : '')}
                tabIndex={-1}
                key={item.provider + ':' + id}
                id={listId + '-' + i}
                role="option"
                aria-label={id}
                aria-selected={value === id && item.provider === provider}
                onPointerDown={(e) => {
                  if (e.pointerType === 'mouse') e.preventDefault()
                }}
                onClick={() => pick(item)}
              >
                <strong>{id}</strong>
                {item.provider !== provider && (
                  <small className="listed">切到 {services[item.provider][0]}</small>
                )}
                {listed && <small className="listed">{local ? '本机' : '账号'}</small>}
                {offer && <span title="美元 / 百万 Token，输入和输出">{ratesText(offer)}</span>}
                {value === id && item.provider === provider && <Check />}
              </button>
            )
          })}
          {matches.length > limit && (
            <button className="bare" onClick={() => more(limit + 40)}>
              更多型号 · 还有 {matches.length - limit} 个
            </button>
          )}
        </div>
      )}
      {open && !local && <small>美元 / 百万 Token　输入价 / 输出价</small>}
    </section>
  )
}
