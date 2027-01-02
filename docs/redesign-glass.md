# The glass design

Reelkeeper's look since 2027-01-01. It replaced the contact sheet
(docs/redesign-d.md).

## Parts

- **Panels** (`.glass`, index.css): a see-through tint, a light sheen from the
  top left and a 2px outline, 22px round. The outline is 2px because 1px fades
  out at rounded corners on an ordinary screen.
- **Long panels** (`.glass-long`): poster grids, tables and lists that can be
  thousands of rows tall. A flat, stronger tint, and never a blur: blurring one
  that size needs more memory than iPhone Safari allows a tab.
- **Floating glass** (`.glass-pop`): dialogs, menus, notices and bars. Nearly
  solid.
- **Menu:** floats at the left. Below 1024px it becomes a bar at the bottom
  (Home, Movies, Wanted, Queue, More); More opens the whole menu. Things fixed
  to the bottom of the window leave room for it with `--dock`.
- **Header:** the page title, Jump to and the account menu share one line.
- **Posters:** the quality sits on the poster, the title, year and state under
  it. A selected or focused poster gets an outline in the accent colour. Titles
  not on disk yet have greyed artwork.
- **Type:** Hanken Grotesk (SIL OFL, self-hosted with @fontsource) in sentence
  case. It replaced three families with one variable file. A monospace font
  only for paths, release names and keys.

## Backgrounds

`components/Background.tsx`, chosen in Settings, General, Appearance and
remembered per browser: projector beam (the default), glow from your artwork,
amber glow, violet and cyan glow, poster wall, film still, out-of-focus lights,
film reel.

- Nothing moves. Drifting dust in the beam was tried: it was distracting and
  cost a third of a processor core.
- The three made from artwork use the library's own posters; a movie's or
  show's page uses its own. They fall back to the beam when there's none.
- The sharp ones (wall, still, lights, reel) are frosted behind panels on wide
  screens and get a stronger tint on small ones.
- The violet and cyan glow brings a violet accent, unless a Custom one is set.
- A Custom accent also colours the beam and the film reel, at full strength: a
  tint as pale as the amber beam's looks grey in most colours. The other
  backgrounds keep their own colours.
- Their strengths (styles/background.css) keep page text outside panels near
  4.5:1 or better. Measure again after changing one.

## Themes

Dark, Light, High contrast and Custom (Dark or Light with your accent). High
contrast is solid, with no picture, and meets 7:1.
