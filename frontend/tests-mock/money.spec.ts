import { expect, test } from '@playwright/test'
import {
  addMoney,
  cashChange,
  cashCovers,
  formatMoney,
  formatMoneyAmount,
  formatUnitPrice,
  multiplyMoneyByQuantity,
  parseMoney,
  roundMoney,
  subMoney,
} from '../src/shared/money'

test('parses and formats fixed-scale money with half-up rounding and no floats', () => {
  expect(parseMoney('0.3333')).toBe(3333n)
  expect(parseMoney('0,3333')).toBe(3333n)
  expect(parseMoney('-12.50')).toBe(-125000n)
  expect(parseMoney('1.23456')).toBeNull()
  expect(parseMoney('invalid')).toBeNull()

  // Half-away-from-zero (mitad hacia arriba), matching Go Money and PostgreSQL round().
  expect(formatMoneyAmount('0.0049', 2)).toBe('0.00')
  expect(formatMoneyAmount('0.0050', 2)).toBe('0.01')
  expect(formatMoneyAmount('0.0250', 2)).toBe('0.03')
  expect(formatMoneyAmount('10.0050', 2)).toBe('10.01')
  expect(formatMoneyAmount('-0.0049', 2)).toBe('0.00')
  expect(formatMoneyAmount('-0.0050', 2)).toBe('-0.01')
  expect(formatMoney('ARS', addMoney('0.3333', '0.0017'))).toBe('ARS 0.34')
  expect(formatMoney('CLP', '10.5000')).toBe('CLP 11')
  expect(formatUnitPrice('ARS', '1200.1234')).toBe('ARS 1200.1234')
  expect(formatUnitPrice('ARS', '2200.0000')).toBe('ARS 2200.0000')
})

test('multiplies 4-decimal prices by quantities and validates cash plus tip exactly', () => {
  // 3 * 0.3333 = 0.9999 at scale 4, rounds half-up to 1.00 when displayed/charged in ARS.
  const line = multiplyMoneyByQuantity('0.3333', '3')
  expect(line).toBe(9999n)
  expect(roundMoney(line, 2)).toBe(10000n)
  expect(formatMoney('ARS', line)).toBe('ARS 1.00')
  expect(subMoney('1.00', '0.33')).toBe(6700n)

  // Cash validation with 4-decimal prices + tip: exact vs one cent short.
  expect(cashCovers('0.50', '0.3333', '0.1667')).toBe(true)
  expect(cashCovers('0.49', '0.3333', '0.1667')).toBe(false)
  expect(cashCovers('0.33', '0.3333', '0.0011')).toBe(false)
  expect(cashCovers('0.3344', '0.3333', '0.0011')).toBe(true)
  expect(cashCovers('0.34', '0.3333', '0.0011')).toBe(true)
  expect(cashCovers('10.00', '10.0050')).toBe(false)
  expect(cashCovers('10.01', '10.0050')).toBe(true)

  expect(formatMoney('ARS', cashChange('1.00', '0.3333', '0.1667'))).toBe('ARS 0.50')
  expect(formatMoney('ARS', cashChange('0.40', '0.3333', '0.1667'))).toBe('ARS 0.00')
})
