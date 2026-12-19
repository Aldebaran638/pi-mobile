import assert from "node:assert/strict";
import { test } from "node:test";
import { discount, subtotal, total } from "../src/cart.js";

const items = [
  { name: "book", price: 12.5, quantity: 2 },
  { name: "pen", price: 1.2, quantity: 5 },
];

test("subtotal sums price times quantity", () => {
  assert.equal(subtotal(items), 31);
});

test("discount is capped at half the subtotal", () => {
  assert.equal(discount(items, 0.8), 15.5);
});

test("total applies the discount rate", () => {
  assert.equal(total(items, 0.1), 27.9);
  assert.equal(total(items), 31);
});
