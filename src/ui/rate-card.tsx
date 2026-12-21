import { CheckCircle2, ChevronRight, Pencil, RotateCcw } from 'lucide-react'
import { differentRates, fx, sources, type Offer } from '../core/catalog'
import { moneyText, moneyValue } from '../core/money'
import type { Profile } from '../shared'

export type RateMode = 'saved' | 'auto' | 'manual'
export function RateCard({
  mode,
  select,
  offer,
  original,
  raw,
  type,
  loading,
}: {
  mode: RateMode
  select: (mode: RateMode) => void
  offer?: Offer
  original?: Profile
  raw: string[]
  type: (next: string[]) => void
  loading: boolean
}) {
  const data = mode === 'saved' ? original : offer
  const fill = () => {
    type([moneyText(data?.input), moneyText(data?.output)])
    select('manual')
  }
  const back = () => select(original && original.input != null ? 'saved' : 'auto')
  if (mode === 'manual') {
    return (
      <div className="custom-price">
        <div className="picker-title">
          <strong>自定义单价</strong>
          <button className="bare" onClick={back}>
            <RotateCcw />
            {original?.input != null ? '保留原价' : '恢复自动'}
          </button>
        </div>
        <div className="formgrid">
          {['输入', '输出'].map((label, i) => (
            <label key={i}>
              {label}单价
              <input
                type="text"
                inputMode="decimal"
                spellCheck={false}
                maxLength={32}
                value={raw[i]}
                autoComplete="off"
                placeholder={i ? '0.6' : '0.035'}
                onChange={(e) => type(raw.map((v, k) => (k === i ? e.target.value : v)))}
                aria-invalid={!!raw[i] && moneyValue(raw[i], 'rate') === undefined}
              />
            </label>
          ))}
        </div>
        <p>美元 / 百万 Token。两项均需大于 0，可输入小数。</p>
      </div>
    )
  }
  if (data?.input == null || data.output == null) {
    return (
      <div className="rate-card pending-price">
        <strong>{loading ? '正在查询价格…' : '暂未匹配价格'}</strong>
        <p>可以先保存。价格确定前，这个连接不会接收任务。</p>
        <button className="bare" onClick={fill}>
          <Pencil />
          自定义单价
        </button>
      </div>
    )
  }
  const meta = data.pricing
  const label = mode === 'saved' ? '保留已保存的价格' : data.input === 0 ? '目录标注免费' : '已自动匹配'
  const updated = offer && original && original.input != null && differentRates(original, offer)
  const reference =
    offer &&
    offer.input === data.input &&
    offer.output === data.output &&
    meta?.source === offer.pricing.source &&
    offer.pricing.asOf === meta.asOf
      ? offer
      : undefined
  return (
    <div className="rate-card">
      <div className="picker-title">
        <strong>
          <CheckCircle2 />
          {label}
        </strong>
        <button className="bare" onClick={fill} aria-label="自定义单价">
          <Pencil />
          修改
        </button>
      </div>
      <div className="rate-values">
        <div>
          输入 <b>${moneyText(data.input)}</b>
        </div>
        <div>
          输出 <b>${moneyText(data.output)}</b>
        </div>
        <span>/ 百万 Token</span>
      </div>
      <details className="price-attribution">
        <summary>
          <ChevronRight />
          {meta ? sources[meta.source] + ' · ' + meta.asOf : '手动设置'}
          {meta?.bands?.length ? ' · 阶梯计价' : ''}
        </summary>
        {reference?.note && <p>{reference.note}</p>}
        {reference?.cny && (
          <p>
            原价 ¥{reference.cny[0]} / ¥{reference.cny[1]}。按欧洲央行 {fx.date} 参考汇率，1 美元约合{' '}
            {fx.cnyPerUsd.toFixed(4)} 元。
          </p>
        )}
        {meta?.bands?.map((b) => (
          <p key={b.from}>
            输入达 {b.from.toLocaleString()} Token 后，${moneyText(b.input)} / ${moneyText(b.output)}
          </p>
        ))}
        <p>用于预算估算。折扣、缓存及实际扣费以厂商账单为准。</p>
      </details>
      {updated &&
        (mode === 'saved' ? (
          <button className="bare compare-price" onClick={() => select('auto')}>
            应用目录价 ${moneyText(offer.input)} / ${moneyText(offer.output)}
          </button>
        ) : (
          <button className="bare compare-price" onClick={back}>
            <RotateCcw /> 恢复原价 ${moneyText(original.input)} / ${moneyText(original.output)}
          </button>
        ))}
    </div>
  )
}
