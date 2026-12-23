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

## Problems and suggestions

Please open an [issue](https://github.com/LaughingBeagles/lot23-pixinsight/issues) and include the PixInsight console text.

## Making a release

1. Update `VERSION` and the version history in the script.
2. Run `python3 build.py`, which rebuilds the package and `docs/updates.xri`.
3. Commit and push. GitHub Pages serves the `docs` folder.

## Licence

[MIT](LICENSE). Copyright (c) 2026 Pete Murdoch.

This is an independent project. It is not made or endorsed by Pleiades Astrophoto.
