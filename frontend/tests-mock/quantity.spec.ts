import { expect, test } from '@playwright/test'
import { formatQuantity } from '../src/shared/quantity'

test('formats decimal quantities with a local comma and without losing precision', () => {
  for (const [input, expected] of [
    ['1.000000', '1'],
    ['0.000000', '0'],
    ['1.250000', '1,25'],
    ['0.000001', '0,000001'],
    ['12345678901234567890.123456', '12345678901234567890,123456'],
    ['0002.500000', '2,5'],
    ['2,500000', '2,5'],
    ['-0.000000', '0'],
    ['-1.250000', '-1,25'],
    [' 3.100000 ', '3,1'],
    ['', ''],
    ['invalid', 'invalid'],
  ]) expect(formatQuantity(input), input).toBe(expected)
})
