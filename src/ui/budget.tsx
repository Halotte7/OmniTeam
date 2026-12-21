import { moneyText, moneyValue } from '../core/money'

export function Budget({ value, change }: { value: string; change: (raw: string) => void }) {
  const budget = value === '' ? 0 : moneyValue(value, 'budget')
  return (
    <div className="task-budget">
      <div className="row">
        <label>
          本轮 API 预算
          <span className="currency-field">
            <b>$</b>
            <input
              aria-label="本轮 API 预算（美元）"
              value={value}
              placeholder="0"
              type="text"
              inputMode="decimal"
              aria-invalid={budget === undefined}
              maxLength={32}
              spellCheck={false}
              autoComplete="off"
              onFocus={(e) => e.currentTarget.select()}
              onMouseUp={(e) => {
                if (e.currentTarget.selectionStart !== e.currentTarget.selectionEnd) e.preventDefault()
              }}
              onChange={(e) => change(e.target.value)}
            />
          </span>
        </label>
        <div className="budget-choices" role="group" aria-label="快捷预算">
          {[0, 0.1, 0.5, 1].map((n) => (
            <button
              key={n}
              aria-pressed={budget === n}
              className={budget === n ? 'active' : ''}
              onClick={() => change(n ? moneyText(n) : '')}
            >
              {n ? '$' + n : '关闭'}
            </button>
          ))}
        </div>
      </div>
      {budget === undefined ? (
        <p role="alert">输入 0 至 10,000 之间的金额，可用小数，如 0.05。</p>
      ) : (
        <small>
          {budget === 0
            ? '选择金额后才能使用 API。订阅与本地模型不占用预算。'
            : '按所选模型的单价估算并预留。实际扣费以厂商账单为准。'}
        </small>
      )}
    </div>
  )
}
