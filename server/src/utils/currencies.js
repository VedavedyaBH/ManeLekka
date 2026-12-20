// The currencies an account (or a family's home currency) can be in: [code, name]. Pure data.
export const CURRENCIES = [
    ["INR", "Indian rupee"],
    ["USD", "US dollar"],
    ["EUR", "Euro"],
    ["GBP", "British pound"],
    ["AED", "UAE dirham"],
    ["SAR", "Saudi riyal"],
    ["QAR", "Qatari riyal"],
    ["KWD", "Kuwaiti dinar"],
    ["OMR", "Omani rial"],
    ["BHD", "Bahraini dinar"],
    ["SGD", "Singapore dollar"],
    ["MYR", "Malaysian ringgit"],
    ["THB", "Thai baht"],
    ["HKD", "Hong Kong dollar"],
    ["JPY", "Japanese yen"],
    ["CNY", "Chinese yuan"],
    ["AUD", "Australian dollar"],
    ["NZD", "New Zealand dollar"],
    ["CAD", "Canadian dollar"],
    ["CHF", "Swiss franc"],
    ["SEK", "Swedish krona"],
    ["NOK", "Norwegian krone"],
    ["DKK", "Danish krone"],
    ["ZAR", "South African rand"],
    ["LKR", "Sri Lankan rupee"],
    ["NPR", "Nepalese rupee"],
    ["BDT", "Bangladeshi taka"],
];

const CODES = new Set(CURRENCIES.map(([c]) => c));
/** True for a currency code the app supports ("USD"). */
export const isCurrency = (c) => CODES.has(c);
