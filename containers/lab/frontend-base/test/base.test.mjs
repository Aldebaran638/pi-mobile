import assert from "node:assert/strict";
import { test } from "node:test";
import { bookmarks } from "../src/exercise/bookmarks/data.js";
import { workshop } from "../src/exercise/signup/data.js";
import { trips } from "../src/exercise/trip/data.js";

test("bookmarks start with four entries across two categories", () => {
  assert.equal(bookmarks.length, 4);
  assert.deepEqual([...new Set(bookmarks.map((item) => item.category))].sort(), ["开发", "设计"]);
  assert.equal(bookmarks.filter((item) => item.title.includes("手册")).length, 2);
});

test("signup starts with two remaining seats", () => {
  assert.equal(workshop.capacity - workshop.bookedByOthers, 2);
  assert.equal(workshop.mySeats, 0);
});

test("trips start across two days in time order", () => {
  assert.equal(trips.length, 3);
  assert.deepEqual(trips.filter((item) => item.day === 1).map((item) => item.time), ["09:00", "15:00"]);
  assert.equal(trips.find((item) => item.place === "码头")?.day, 1);
});
