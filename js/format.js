// format.js — one formatter for every figure the site shows or an agent quotes, so the
// page and the chat never disagree about how a number is written.

const WON = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const KO = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 0 });

/**
 * Format an amount as Korean won with the symbol, such as "₩3,203,810".
 *
 * :param amount: A number of won.
 * :return: The formatted string.
 */
export function krw(amount) {
  const sign = amount < 0 ? "-" : "";
  return `${sign}₩${WON.format(Math.abs(Math.round(amount)))}`;
}

/**
 * Format an amount the way a Korean payslip writes it, such as "3,203,810원".
 *
 * :param amount: A number of won.
 * :return: The formatted string.
 */
export function won(amount) {
  const sign = amount < 0 ? "-" : "";
  return `${sign}${KO.format(Math.abs(Math.round(amount)))}원`;
}

/**
 * Format a fraction as a percentage with one decimal, such as "14.6%".
 *
 * :param fraction: A number such as 0.146.
 * :return: The formatted string.
 */
export function percent(fraction) {
  return `${(fraction * 100).toFixed(1)}%`;
}

/**
 * Shorten a large amount for a headline, such as "₩45.0M" or "₩4,500만".
 *
 * :param amount: A number of won.
 * :return: The formatted string.
 */
export function shortWon(amount) {
  if (Math.abs(amount) >= 100000000) {
    return `₩${(amount / 100000000).toFixed(2)}억`;
  }
  if (Math.abs(amount) >= 10000) {
    return `₩${WON.format(Math.round(amount / 10000))}만`;
  }
  return krw(amount);
}
