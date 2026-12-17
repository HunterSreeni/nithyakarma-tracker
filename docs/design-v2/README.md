# Nithyakarma v2 design directions

Exported from the Claude design artifact "Nithyakarma v2 design directions" (2026-12-05).
Open `project/canvas.json` boards in the design canvas, or the `.dc.html` files directly.

| Board | What |
|---|---|
| `project/Main.dc.html` | v2 foundations: palette, type scale, buttons and chips |
| `project/a/` | Direction A - Path (Duolingo-inspired) |
| `project/b/` | Direction B - Calm ritual (Headspace / Finch-inspired) |
| `project/c/` | Direction C - Focused tiles (Streaks-inspired) |
| `project/web/` | Web - responsive Today dashboard |

## Decision (Sreeni, 2026-12-17)

- The app goes with a **B + C** mix: B's calm ritual feel with C's focused tiles.
- The marketing site (`site/`) adopts the **v2 foundations palette** (Main board) that Direction B is built on.

## v2 foundations (from Main board)

- Saffron ramp: 50 FFF6EC, 100 FFE8CF, 200 FFD09E, 300 FFB366, 400 brand FF9933, 500 F07F12, 600 D9660A, 700 action C2410C, 800 9A3412, 900 6B230B
- Neutrals: surface FFFFFF, paper FAF7F2, 100 F3EEE6, line ECE5DA, 300 DCD2C3, 400 B5A895, 500 8A7E6E, text-2 6B6156, 800 2E2820, ink 1C1712
- Sandhya accents: Pratah C2410C on FFF1E3, Madhyahna 946F10 on FBF3DC, Sayam 3B3F8F on ECEDF8
- Semantic: done 117A38, missed B91C1C, punya 946F10, freeze 1D4E89
- Type: Sora display, DM Sans body. Display 34, title 22, body 17 (15 compact), caption 13
- Controls: 48 px minimum targets, radius 14 controls, 20 cards, full for chips
