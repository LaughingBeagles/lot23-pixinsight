# PixInsight scripts from LOT23 Observatory

Scripts for [PixInsight](https://pixinsight.com), installed and updated from inside PixInsight.

## Install

1. In PixInsight, open **Resources > Updates > Manage Repositories**.
2. Add this address, including the final slash:

   `https://laughingbeagles.github.io/lot23-pixinsight/`

3. Run **Resources > Updates > Check for Updates**, then apply the update.
4. Restart PixInsight when asked.

The scripts are not signed, so PixInsight may show a warning during installation.

## Scripts

### XISF to FIT

**Script > LOT23 > XISF to FIT**

Converts XISF images to FITS.

- Converts a whole folder, with or without its sub-folders. The sub-folders are recreated in the output folder.
- Handles multi-image files such as WBPP masters, which PixInsight's BatchFormatConversion script rejects.
- Saves the master image alone, or the master and its rejection maps as separate FITS files.
- Saves in the same type as the source, or as 16-bit integer (NINA Style FIT), 32-bit integer, 32-bit floating point or 64-bit floating point.
- Keeps the plate solution of solved images, as standard FITS header entries. Lens distortion data is not included, so positions can be a pixel or two out near the corners.
- Skips FITS files that already exist and never changes the original XISF files.
- Drag the triangle to the workspace to keep your settings as an icon.

If the output folder is left blank, the FITS files go into a `fit` sub-folder inside the input folder.

#### Which FITS type should I use?

If you are not sure, leave it on **Same as source**.

| File | Best type |
|---|---|
| Single subs (lights, darks, flats, bias) | 16-bit integer |
| Master darks, flats and bias | 32-bit floating point |
| Stacked or processed images | 32-bit floating point |

Most cameras save 16-bit whole numbers, so saving a sub as 32-bit doubles the file size and adds no detail.

Averaging many frames gives values between the whole numbers. For example, 1000, 1001 and 1001 average to 1000.67. Floating point keeps the fraction; 16-bit rounds it to 1001. Those small differences are the faint detail that stacking gains.

Changing from 16-bit to 32-bit does not add detail. It only makes a larger file. Going from 32-bit to 16-bit can lose detail, and converting back does not restore it, so keep the original.

### Panel Gradient Removal

**Script > LOT23 > Panel Gradient Removal**

Removes gradients from a folder of stacked mosaic panels, ready for Mega Merge GUI or another mosaic program.

- Corrects every panel and filter in one go, and saves corrected XISF copies ending in `_gr`.
- Picks one version of each WBPP master, for example the auto-cropped one, and leaves out rejection maps and crop masks.
- Keeps the plate solution, FITS keywords, empty edges and overall brightness of each panel.
- Skips panels already done and never changes the original files.

| Method | What it uses |
|---|---|
| Gentle | Straight tilt only |
| Medium | Simple curve |
| Strong | PixInsight's GradientCorrection. Start here |
| GraXpert (AI) | [GraXpert](https://github.com/Steffenhir/GraXpert), a separate free program that you need to install first. Tested with GraXpert 4.0.0 on Windows |

Where nebula fills the panels, removing gradients can make them match less well, or remove faint nebula. Try the original panels first and compare.

If the output folder is left blank, the panels go into a `gradient_removed` sub-folder inside the input folder. To compare methods, use a different output folder for each.

### Mega Merge GUI

**Script > LOT23 > Mega Merge GUI**

A window for `mmm.exe`, the command line version of Mega Merge Mosaic. You need your own copy of `mmm.exe`; it is not included. Tested on Windows with mmm 1.7.0.

- Lists the plate-solved panels in a folder, grouped by filter. Untick any you do not want.
- Shows a quick preview of the mosaic for each filter.
- Merges every filter at full size onto one shared frame, so the results line up with each other.
- Turns mosaics the right way up. mmm 1.7.0 writes them mirrored top to bottom.
- Saves as XISF, or as 16-bit integer, 32-bit integer, 32-bit floating point or 64-bit floating point FITS. Every type keeps the plate solution.
- Never changes the panel files.

The first time you use it, set **Program** (under Options) to the location of `mmm.exe`.

If the output folder is left blank, the mosaics go into a `mosaic` sub-folder inside the panels folder.

## Problems and suggestions

Please open an [issue](https://github.com/LaughingBeagles/lot23-pixinsight/issues) and include the PixInsight console text.

## Making a release

1. Update `VERSION` and the version history in each script that changed.
2. Raise `RELEASE` in `build.py`.
3. Run `python3 build.py`, which rebuilds the package and `docs/updates.xri`.
4. Commit and push. GitHub Pages serves the `docs` folder.

## Licence

[MIT](LICENSE). Copyright (c) 2026 Pete Murdoch.

This is an independent project. It is not made or endorsed by Pleiades Astrophoto.
