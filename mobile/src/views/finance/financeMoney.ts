const ronFormat = new Intl.NumberFormat('ro-RO', { style: 'currency', currency: 'RON' })

export function toCents(amount: string) {
  const [whole = '0', fraction = ''] = amount.split('.')
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
}

export function formatRon(cents: bigint) {
  const fraction = (cents % 100n).toString().padStart(2, '0')
  return ronFormat
    .formatToParts(cents / 100n)
    .map((part) => (part.type === 'fraction' ? fraction : part.value))
    .join('')
}
