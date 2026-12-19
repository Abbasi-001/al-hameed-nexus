/** Price of the lifetime blue verified tick, in PKR. Payment is made outside the app (WhatsApp); an administrator approves. */
export const VERIFIED_PRICE_PKR = 1000;

/** Every administrator always carries the blue tick next to their name; everyone else needs an approved purchase (verifiedAt). */
export function hasBlueTick(u: { role: string; verifiedAt?: Date | null }): boolean {
  return u.role === "SUPER_ADMIN" || Boolean(u.verifiedAt);
}

/** WhatsApp number that receives the "I want the tick" message, digits only with country code (set NEXUS_WHATSAPP, e.g. 923001234567). Never hard-coded. */
export function whatsappNumber(): string | null {
  const digits = (process.env.NEXUS_WHATSAPP ?? "").replace(/\D/g, "");
  const n = digits.startsWith("0") ? `92${digits.slice(1)}` : digits;
  return /^\d{11,15}$/.test(n) ? n : null;
}

/** wa.me link with the message already written, or null when no number is configured. */
export function whatsappLink(name: string, username: string): string | null {
  const n = whatsappNumber();
  if (!n) return null;
  const text = `Assalam o Alaikum. I want the blue verified tick (Rs ${VERIFIED_PRICE_PKR.toLocaleString("en-US")}, lifetime) on Al-Hameed Nexus.\nName: ${name}\nUsername: ${username}`;
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}
