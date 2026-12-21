// Preserve text (including an initial zero and a trailing dot) in the editor.
// Never use parseFloat on a partial paste or treat a malformed price as free.
export function moneyValue(raw: string, kind: 'rate' | 'budget'): number | undefined {
  const text = raw
    .trim()
    .replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace('。', '.')
  if (!/^(?:\d+|\d*\.\d+)$/.test(text)) return
  const amount = Number(text)
  if (amount > (kind === 'rate' ? 100000 : 10000)) return
  if (amount === 0 && (kind === 'rate' || /[1-9]/.test(text))) return
  // Reject precision loss instead of silently changing a typed limit.
  const canonical = text.replace(/^0+(?=\d)/, '').replace(/^\./, '0.')
  if (
    moneyText(amount) !==
    (canonical.includes('.') ? canonical.replace(/0+$/, '').replace(/\.$/, '') : canonical)
  )
    return
  return amount
}

export function moneyText(value?: number | null) {
  if (value == null) return ''
  const [sig, exponent] = String(value).split('e-')
  if (!exponent) return sig
  return '0.' + '0'.repeat(Number(exponent) - 1) + sig.replace('.', '')
}
