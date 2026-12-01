/** Format API decimal quantities without converting them to floating point. */
export function formatQuantity(value) {
    const decimal = /^([+-]?)(\d+)(?:[.,](\d+))?$/.exec(value.trim());
    if (!decimal)
        return value;
    const [, sign, digits, fraction = ''] = decimal;
    const integer = digits.replace(/^0+(?=\d)/, '');
    const decimals = fraction.replace(/0+$/, '');
    const prefix = sign === '-' && (integer !== '0' || decimals) ? '-' : '';
    return `${prefix}${integer}${decimals ? `,${decimals}` : ''}`;
}
