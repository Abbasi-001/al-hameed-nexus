/** WhatsApp click-to-chat link. Pakistani local numbers (03xx…) become 92 3xx…; returns null if unusable. */
export function whatsappLink(phone: string | null | undefined, defaultCountry = "92"): string | null {
  if (!phone) return null;
  let d = phone.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = defaultCountry + d.slice(1);
  return /^\d{8,15}$/.test(d) ? `https://wa.me/${d}` : null;
}
