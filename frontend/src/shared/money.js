/** Fixed-scale (4 decimal places) money parsing, arithmetic, and formatting without floats. */
export const MONEY_SCALE = 4;
const SCALE_FACTOR = 10000n;
const ZERO_DECIMAL_CURRENCIES = new Set(['CLP', 'ISK', 'JPY', 'KRW', 'PYG', 'UGX', 'VND']);
const THREE_DECIMAL_CURRENCIES = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);
export function minorUnits(currency) {
    const code = (currency ?? '').trim().toUpperCase();
    if (ZERO_DECIMAL_CURRENCIES.has(code))
        return 0;
    if (THREE_DECIMAL_CURRENCIES.has(code))
        return 3;
    return 2;
}
export function normalizeMoneyInput(value) {
    return value.trim().replace(',', '.');
}
function parseScaledDecimal(value, maxFrac) {
    if (value == null)
        return null;
    const clean = normalizeMoneyInput(value);
    if (!clean)
        return null;
    const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(clean);
    if (!match)
        return null;
    const [, sign, intPart, fracPart = ''] = match;
    if (fracPart.length > maxFrac)
        return null;
    const raw = BigInt(intPart + fracPart);
    return { units: sign && raw !== 0n ? -raw : raw, fracLen: fracPart.length };
}
/** Parse a decimal money string (up to 4 fractional digits) into scaled-4 integer units. */
export function parseMoney(value) {
    const parsed = parseScaledDecimal(value, MONEY_SCALE);
    if (!parsed)
        return null;
    return parsed.units * 10n ** BigInt(MONEY_SCALE - parsed.fracLen);
}
export function moneyOrZero(value) {
    if (typeof value === 'bigint')
        return value;
    return parseMoney(value) ?? 0n;
}
/** Integer division with half-away-from-zero rounding (matches Go Money and PostgreSQL round). */
function divRoundHalfUp(num, denom) {
    const q = num / denom;
    const rem = num % denom;
    if (rem === 0n)
        return q;
    const absRem = rem < 0n ? -rem : rem;
    if (absRem * 2n >= denom)
        return num >= 0n ? q + 1n : q - 1n;
    return q;
}
export function roundMoney(value, decimals = 2) {
    const units = moneyOrZero(value);
    if (decimals >= MONEY_SCALE)
        return units;
    const target = decimals < 0 ? 0 : decimals;
    const factor = 10n ** BigInt(MONEY_SCALE - target);
    return divRoundHalfUp(units, factor) * factor;
}
export function addMoney(...values) {
    return values.reduce((sum, value) => sum + moneyOrZero(value), 0n);
}
export function sumMoney(values) {
    return values.reduce((sum, value) => sum + moneyOrZero(value), 0n);
}
export function subMoney(a, b) {
    return moneyOrZero(a) - moneyOrZero(b);
}
export function compareMoney(a, b) {
    const left = moneyOrZero(a);
    const right = moneyOrZero(b);
    return left < right ? -1 : left > right ? 1 : 0;
}
/** Multiply a scale-4 unit price by a decimal quantity (up to 6 decimals), rounding half-up to scale 4. */
export function multiplyMoneyByQuantity(unitPrice, quantity) {
    const price = moneyOrZero(unitPrice);
    const qty = parseScaledDecimal(quantity, 6);
    if (!qty)
        return 0n;
    const product = price * qty.units;
    if (qty.fracLen === 0)
        return product;
    return divRoundHalfUp(product, 10n ** BigInt(qty.fracLen));
}
/** Format a scaled-4 bigint or decimal string rounded half-up to the requested decimal places. */
export function formatMoneyAmount(value, decimals = 2) {
    let units;
    if (typeof value === 'bigint') {
        units = value;
    }
    else if (value == null || value.trim() === '') {
        units = 0n;
    }
    else {
        const parsed = parseMoney(value);
        if (parsed === null)
            return value;
        units = parsed;
    }
    const target = decimals < 0 ? 0 : decimals;
    let scaled;
    if (target < MONEY_SCALE) {
        scaled = divRoundHalfUp(units, 10n ** BigInt(MONEY_SCALE - target));
    }
    else if (target > MONEY_SCALE) {
        scaled = units * 10n ** BigInt(target - MONEY_SCALE);
    }
    else {
        scaled = units;
    }
    const neg = scaled < 0n;
    const digits = (neg ? -scaled : scaled).toString();
    if (target === 0)
        return neg ? `-${digits}` : digits;
    const padded = digits.length <= target ? `${'0'.repeat(target - digits.length + 1)}${digits}` : digits;
    const out = `${padded.slice(0, -target)}.${padded.slice(-target)}`;
    return neg ? `-${out}` : out;
}
/** Format a monetary total/payment rounded to the currency's minor units (2 for ARS). */
export function formatMoney(currency, value, decimals) {
    return `${currency} ${formatMoneyAmount(value, decimals ?? minorUnits(currency))}`;
}
/** Format a catalog/unit price preserving up to 4 fractional digits without float conversion. */
export function formatUnitPrice(currency, value) {
    if (value == null || value.trim() === '')
        return formatMoney(currency, 0n);
    const parsed = parseScaledDecimal(value, MONEY_SCALE);
    if (!parsed)
        return `${currency} ${value}`;
    const decimals = Math.max(minorUnits(currency), parsed.fracLen);
    const units = parsed.units * 10n ** BigInt(MONEY_SCALE - parsed.fracLen);
    return `${currency} ${formatMoneyAmount(units, decimals)}`;
}
/** Validate that cash received covers amount + tip using exact scale-4 comparison. */
export function cashCovers(cashReceived, amount, tip) {
    const cash = parseMoney(cashReceived);
    const base = parseMoney(amount);
    const tipUnits = tip != null && tip.trim() !== '' ? parseMoney(tip) : 0n;
    if (cash === null || base === null || tipUnits === null)
        return false;
    if (cash < 0n || base < 0n || tipUnits < 0n)
        return false;
    return cash >= base + tipUnits;
}
/** Compute non-negative change at scale 4 for a cash payment. */
export function cashChange(cashReceived, amount, tip) {
    const cash = parseMoney(cashReceived);
    const base = parseMoney(amount);
    const tipUnits = tip != null && tip.trim() !== '' ? parseMoney(tip) : 0n;
    if (cash === null || base === null || tipUnits === null)
        return 0n;
    const diff = cash - (base + tipUnits);
    return diff > 0n ? diff : 0n;
}
export const ZERO_MONEY = 0n * SCALE_FACTOR;
