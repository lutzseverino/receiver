# Check the channel contracts

Each channel's HTML contract is structural. Its typed reader gives the
display its page model, and a shared reader supplies navigation and controls.
The Node test runs those same readers on every built HTML page in every locale,
with and without fixture posts, and checks that the models are complete.
This enforces the two layers staying in step as required by [ADR 0001](0001-draw-real-pages-on-the-display.md).
