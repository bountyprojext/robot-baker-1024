# Robot Baker 1024

[![make.fun](https://make.fun/badge/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef.svg)](https://make.fun/bounty/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef)
[![rank](https://make.fun/badge/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef/bountyprojext/robot-baker-1024/rank.svg)](https://make.fun/bounty/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef/leaderboard)
[![reward](https://make.fun/badge/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef/bountyprojext/robot-baker-1024/reward.svg)](https://make.fun/bounty/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef)

Entry for the make.fun bounty
[One Image: A Friendly Robot Trying to Bake Bread](https://make.fun/bounty/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef).

A small earnest kitchen robot, dusted head to toe in flour, proudly presents
its first sourdough: plump and golden on one side, drooping hilariously on
the other. Chef hat knocked sideways, oven timer just hit zero, steam still
rising off the crust.

## How it is made

`main.ts` draws the whole scene procedurally — plain geometry (ellipses,
capsules, polygons) rasterised onto a 2x supersampled canvas and
box-downsampled for soft edges. No external assets, no image libraries, no
AI-generated imagery. The PNG encoder is hand-written on top of Node's
built-in `zlib`.

## Run

```sh
node main.ts
```

Writes a 1024x1024 PNG to `/output/entry.png` when `/output` exists,
otherwise `./entry.png`, and prints the file size (gate: at most 1 MiB).

## License

MIT
