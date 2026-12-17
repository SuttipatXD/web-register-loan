/** Generates a random 13-digit Thai national-ID number that passes the mod-11 checksum. */
export function generateThaiIdNumber(): string {
  // The first digit is the person's type, 1-8 (0 and 9 are not issued; BeWallet's UAT tool refuses them).
  const digits: number[] = [1 + Math.floor(Math.random() * 8)];
  for (let i = 1; i < 12; i++) {
    digits.push(Math.floor(Math.random() * 10));
  }

  const sum = digits.reduce((acc, digit, index) => acc + digit * (13 - index), 0);
  const checkDigit = (11 - (sum % 11)) % 10;

  return [...digits, checkDigit].join('');
}
