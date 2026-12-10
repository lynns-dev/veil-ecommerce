export function checkoutDiscountCents(total, discount) {
  const subtotal = Math.max(0, Math.round(Number(total) * 100));
  const value = Number(discount?.value);
  if (!Number.isFinite(subtotal) || !Number.isFinite(value) || value <= 0) return 0;
  const saving = discount.type === 'percent' ? Math.round(subtotal * value / 100)
    : discount.type === 'fixed' ? Math.round(value * 100) : 0;
  return Math.min(subtotal, saving);
}

export function chooseCheckoutDiscount(total, selected, automatic) {
  if (!automatic) return selected;
  // If shoppers already have this code stored, use the latest amount
  // fetched from the same store the server uses to validate their payment.
  if (selected?.code?.toUpperCase() === automatic.code.toUpperCase()) return automatic;
  return checkoutDiscountCents(total, selected) >= checkoutDiscountCents(total, automatic)
    ? selected : automatic;
}
