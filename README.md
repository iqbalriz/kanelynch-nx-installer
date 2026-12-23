<p align=center><img src="icon.png" width=160 alt=""></p>

# kanelynch-nx-installer: Kane & Lynch: Dead Men

The web installer for [kanelynch-nx](https://github.com/iqbalriz/kanelynch-nx) (Kane & Lynch: Dead Men on the Nintendo
Switch, from the ultimate base), made from
[renut_nx_ultimate_installer](https://github.com/ChanseyIsTheBest/renut_nx_ultimate_installer).

**https://iqbalriz.github.io/kanelynch-nx-installer/**

The player gives the page their Xbox 360 disc of the game (an `.iso` or the extracted folder), Title Update #2 (its
`LIVE` package or folder; the port runs the update's code, so it is required: without it the game stops at its
dirty-disc message) and, optionally, the DLC "The Dope Bag". In the browser, with nothing uploaded, the page writes
`switch/kanelynch-nx/` with:

- **338 shaders**: 68 in `default.xex` (the update's patch applied), 250 in 11 records (each a scene's `.fxc` member of
  its `.zip`, `deflate_raw`; Kane & Lynch's zips keep 4 bytes after each deflate stream inside the member's size, so a
  record's `stored` is the stream's own length; the port's `tools/kanelynch_shader_records.py`), and 20 that the game
  makes at run time, built into the release NRO (`release/kanelynch-nx.nro`, `BANJO_RENUT_RELEASE_SHADERS`).
- **The shader variants compiled for the Switch**, at a coverage the player picks: **95 %** (2,640 variants, the
  default, about 36 MB on the SD card) or **99 %** (5,276, about 44 MB; the page's estimate says 69 MB, one mean size
  for both levels; both with the raw vertex inputs' constants and the generic variants, `make_release.py
  --variant-arg=--raw-inputs=<pipeline list> --variant-arg=--generic`, since 1.0.2),
  from the console's own pipeline list (`release/pipeline_list.bin`) and the port's predictor. The cuts (score 0.1786 and 0.0421) are where a prediction from the list's first 75 % reached 95 and 99 % of the whole
  list. More coverage: fewer first-time shader compiles while playing, a longer install. No dictionaries: trained on
  the game's shaders, they would put game-derived bytes on the page.
- **The game's files** as they are or LZ4-packed (the scenes' `.whd` sound tables), the update's `default.xexp` next to
  `default.xex` and its `KaneAndLynch.zip` and `data.zip` in `update_root/` (the folder the NRO reads), the DLC
  packages in `dlc/` (read in place), and the folder index (no scan at the first start).
- **The sound as Opus** (an option, on by default): the PCM sound of `XBox2_{Def,Fre,Ger,Ita,Spa}.str` and the scenes'
  WAV banks as `.opcm` (CELT-only; 4-8 channel music as stereo pairs), about 3.2 GB to 0.9 GB; the XMA sounds, headers
  and lip-sync data are kept byte for byte. Needs the browser's Opus encoder (WebCodecs).
- **The movies as H.265** (an option, on by default): the 15 WMV movies re-encoded in their ASF files at 0.35 of their
  video bitrate, about 733 MB to 265 MB, which the Switch's video hardware plays through the port's movie hook
  (culdcept-nx's). Needs the browser's H.265 encoder; without it the original movies are kept and the port decodes
  them on the CPU, exactly as the game's decoder.

What this fork changed from the template (9633385): `game.json` (the files, the update in `update_root/`, the DLC, the
Opus sound and H.265 movies), `lib/ioi.js` for Glacier's sound files, `update.folder` in `lib/update.js`, pgr3-nx-installer's `tools/make_release.py` (the records' `nro_shaders`), `py/`,
`wasm/renut_hlsl` and `wasm/uam` from the port (its translator and uam patches, with `lib/variants.js`'s cache tag
`uam110-sw8-bnx7` since 1.0.1, `bnx6` before: the template's uam made a cache the console refused), and the title update step as
pgr3-nx-installer's ("Add Title Update #2").

Tested with `test/full_node.mjs` on the disc image, the title update package and the DLC, `test/check_zip.py` on its
zip and `test/check_release.py` on the commit; then on the console (2026-12-08): a new user's install from the page
plays, and the game keeps the page's shader cache (about 10 variants compiled in a session, against about 146 with the
template's uam).

**1.0.0** (2026-12-08, by Iqbalriz): `release/kanelynch-nx.nro` is kanelynch-nx 1.0.0 (PGO+LTO trained on the
junkyard fight and the police-car explosion, 60 fps by default, the release-shaders build). The page's icon is the
game's cover art.

**1.0.1** (2026-12-20, by Iqbalriz): kanelynch-nx 1.0.1, rebased on the latest base (about 9 % more frames a
second in the first mission on the console) with the DLC crash fixed; `py/`, `wasm/renut_hlsl` and `wasm/uam` from
it again (cache tag `bnx7`), and the 95 % / 99 % shader levels predicted from the pipelines of every recorded session.

**1.0.2** (2026-12-23, by Iqbalriz): the same NRO as 1.0.1; the page now compiles the vertex shader variants the game
really asks for (the raw vertex inputs' constants). In an emulator run into the first mission 1.0.1's package compiled
78 shaders while playing, this one none.

Making a release, testing locally and how the page works: see
[renut_nx_ultimate_installer](https://github.com/ChanseyIsTheBest/renut_nx_ultimate_installer)'s README.

## License

GPL-3.0 ([LICENSE](LICENSE)); the libraries and tools it carries are listed in [NOTICES.md](NOTICES.md). Kane & Lynch is
a trademark of IO Interactive. Not affiliated with or endorsed by IO Interactive, Square Enix, Microsoft or Nintendo.
You must provide your own legally obtained copy of the game.
