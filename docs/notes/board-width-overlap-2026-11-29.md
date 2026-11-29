# Wider board cards and saved projects (2026-11-29)

Board pin labels went from 8.8px to 11px. `boardCardWidth()` (src/canvas/boardWidth.ts) now makes a card as wide as its catalog width, or wider when the longest left and right labels plus the MCU box need more. 53 of 68 boards widen (ESP32-S3 212 to 251, STM32F407 Discovery 214 to 326). Labels over 16 characters are cut with an ellipsis; the hover tip shows the whole label.

## What is checked

- `src/__tests__/boardWidth.test.ts`: every board's labels and MCU box fit side by side; no card is 400px or wider.
- `src/__tests__/demoNoOverlap.test.ts`: no part or board in a bundled demo sits on top of a board card. It found one: m5stack-core-espidf (R1 and the LED were moved right).

## Known gap

A project saved before this change, with a part or another board placed close to the right edge of a board, can now have that part under the wider card. Nothing moves it automatically. Ledger row: `board-width-saved-project-overlap` in docs/ledgers/known-gaps.json.
