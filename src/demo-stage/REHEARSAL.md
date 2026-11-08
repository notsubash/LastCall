# Rehearsal: Lastcall demo (signed-out page) and practice run (Try page)

Gold: `hero-demo` (kept: a quiet well, the hero window inset one gutter and run off the bottom, named `data-target`s,
cursor beats with a rest point, satellites that pay off at their beat, a poster that holds the result). Changed: a wide
hero at 1088 x 440 so the whole stage fits the first screen at 1280 x 800 and 1366 x 768; three labelled places
instead of one product: Lastcall (window titled "Lastcall", the app's rail and Timeline row), the demo shop (window
titled "Demo shop", navy bar, its own serif signage, bleeding off the right), and "Your Buffer queue (simplified)"
(a plain panel with Queue and Drafts, bleeding off the bottom). The compact design is one surface with three labelled
bands that runs off the bottom.

Beats: 1 the cursor presses Mark sold out (price rolls, stamp lands) ... 2 the post turns Stale (the chip flaps over,
yellow rule, stakes line and Hold post open their space; the headline rolls) ... 3 the cursor presses Hold post: the row
lifts over a dashed gap, and in the Buffer panel the post card travels from Queue to Drafts and takes a `held: sold out`
tag ... 4 Mark in stock: the row settles, Fresh and Restored; the card travels back to Queue at 14:30 ... the Restored
line closes and the board reads as it opened. Loop about 13 s. The Stale email from the first version was cut: four
objects crowded the frame, and the Buffer panel tells the more important truth.

Practice run: the same scene, real buttons. The next control rings, and a "Press this" hint points at it with a
marching dotted arrow from its right side; the step rail and a one-line caption say what is happening.

Captured: 1440 wide (dark default and light), 390 compact, the practice still at 1440 and 390, the practice run
stepped through by script at both widths, the landing at 1440 x 900, 1366 x 768 and 1280 x 800.

Gate: `rehearsal passed` on the landing loop wide dark, wide light and 390, and on the practice still at 1440 and 390
(film.mjs --gate, Edge via CHROME_PATH, dev build served by the preview server).

Film: twin satellites (shop and Buffer one width on one edge) -> the shop bleeds right and starts 56px left of the
panel. Uneven gutters on whole panels and on cards inside two side-by-side lists -> Queue over Drafts, full-width
cards, the panel bleeds off the bottom. Uneven inset on window bars (kit's title box) -> titles sit left after the
lights. Compact: three floating panels failed gutters -> one stacked surface. Earlier rounds: see git history.
Left standing (not gate lines): `lopsided` on the kit Button's icon side, `hard edge` on icons in collapsing lines,
`appears with no entrance` on the Buffer card's words as it remounts in its new list (it travels in from the other
list), near-aligned list labels.

Review: no separate fresh-eye reviewer; checked by eye against the gold and the real Timeline.
Not checked: Safari and Firefox, a real touch device, keyboard-only use of the practice run beyond focus order.
