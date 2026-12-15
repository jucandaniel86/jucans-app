const ronFormat = new Intl.NumberFormat('ro-RO', { style: 'currency', currency: 'RON' })
const eurFormat = new Intl.NumberFormat('ro-RO', { style: 'currency', currency: 'EUR' })

export function toCents(amount: string) {
  const negative = amount.startsWith('-')
  const [whole = '0', fraction = ''] = (negative ? amount.slice(1) : amount).split('.')
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
  return negative ? -cents : cents
}

export function formatRon(cents: bigint) {
  return formatCurrency(cents, 'RON')
}

export function formatCurrency(cents: bigint, currency: 'RON' | 'EUR') {
  const magnitude = cents < 0n ? -cents : cents
  const fraction = (magnitude % 100n).toString().padStart(2, '0')
  const amount = (currency === 'EUR' ? eurFormat : ronFormat)
    .formatToParts(magnitude / 100n)
    .map((part) => (part.type === 'fraction' ? fraction : part.value))
    .join('')
  return cents < 0n ? `−${amount}` : amount
}

export function roundDivision(value: bigint, divisor: bigint) {
  const magnitude = value < 0n ? -value : value
  const base = divisor < 0n ? -divisor : divisor
  const rounded = (magnitude + base / 2n) / base
  return (value < 0n) !== (divisor < 0n) ? -rounded : rounded
}
