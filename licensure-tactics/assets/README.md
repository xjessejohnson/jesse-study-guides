# Licensure Tactics assets

The game loads its art from the repo-level `/assets` folder (the page reaches it with `../assets/`), not from this folder.

Files the game uses today:
- Hero sprites: `front-idle.webp`, `back-idle.webp`, `left-idle.webp` and `front|back|left-walk-1.webp` through `-walk-4.webp`. The right-facing view is drawn by mirroring the left sprite.
- Hero portrait: `portrait.webp`
- Tiles in `assets/tiles/`: `iso-grass`, `iso-path`, `iso-stone`, `iso-water`, `iso-cliff-grass`, `iso-cliff-stone`, `iso-tree` (all `.webp`)

Not used yet: `iso-stairs`, `iso-bridge`, `iso-fence`, `iso-bush`, `iso-waterfall`, and the `right-*` sprites. The stairs and bridge art only face one diagonal, so they need extra work before they can survive camera rotation.
