# AEO build and review

Read `aeo.config.json` before editing a mirrored source section. Verify each revised claim against its primary source and keep the year, jurisdiction and effective dates with the claim. Leave valid historical figures in their original context.

Generate the mirrors from the normal built site with `python3 scripts/aeo_build_linter.py --config aeo.config.json --build-dir dist --write`. Run the same command without `--write` before opening a pull request. Keep calculator inputs and individualized results out of mirrors. Keep `toolautosubmit` off WebMCP forms.

The Python linter is maintained in `Oak-Main/master-aeo-core`. Update the copy from a reviewed core release.
