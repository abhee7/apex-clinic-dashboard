/* Link builders for calling, WhatsApp and email (Indian mobile numbers, stored as 10 digits). */

const tenDigits = (phone: string): string => phone.replace(/\D/g, "").slice(-10);

/** "tel:+919800012345" */
export function telHref(phone: string): string {
  return `tel:+91${tenDigits(phone)}`;
}

/** "https://wa.me/919800012345", optionally with a prefilled message. */
export function whatsappHref(phone: string, text?: string): string {
  return `https://wa.me/91${tenDigits(phone)}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

/** "mailto:…" with the local part and domain URI-encoded. */
export function mailtoHref(email: string): string {
  return `mailto:${email.split("@").map(encodeURIComponent).join("@")}`;
}
