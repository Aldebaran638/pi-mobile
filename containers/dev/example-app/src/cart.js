// Small offline-testable shopping cart used as the dev-container sample project.
export function subtotal(items) {
  return items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

export function discount(items, rate) {
  const base = subtotal(items);
  const clamped = Math.min(Math.max(rate, 0), 0.5);
  return Math.round(base * clamped * 100) / 100;
}

export function total(items, rate = 0) {
  return Math.round((subtotal(items) - discount(items, rate)) * 100) / 100;
}
