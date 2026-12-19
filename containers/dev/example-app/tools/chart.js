// Draws a tiny bar chart PNG for the sample project using only Node built-ins.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import zlib from "node:zlib";
import { subtotal } from "../src/cart.js";

const size = 160;
const bars = [
  { label: "Mon", value: 18 },
  { label: "Tue", value: 31 },
  { label: "Wed", value: 24 },
  { label: "Thu", value: 40 },
];

function crc32(buffer) {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function render(rows) {
  const pixels = Buffer.alloc(size * size * 3, 0x18);
  const max = Math.max(...rows.map((row) => row.value), subtotal([]) + 1);
  rows.forEach((row, index) => {
    const height = Math.round((row.value / max) * (size - 30));
    const width = 24;
    const left = 16 + index * 32;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = ((size - 10 - y) * size + left + x) * 3;
        pixels[offset] = 0x5c;
        pixels[offset + 1] = 0x85;
        pixels[offset + 2] = 0xff;
      }
    }
  });
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (size * 3 + 1)] = 0;
    pixels.copy(raw, y * (size * 3 + 1) + 1, y * size * 3, (y + 1) * size * 3);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const target = resolve(process.argv[2] ?? "out/chart.png");
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, render(bars));
console.log(`wrote ${target} (badge total ${subtotal([{ price: 1, quantity: bars.length }])})`);
