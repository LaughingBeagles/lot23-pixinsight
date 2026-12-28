// ============================================================================
// LOT23 - XISF to FIT
// A PixInsight script that converts XISF images to FITS.
//
// What it does
//   - Converts every XISF file in a folder, with or without its sub-folders.
//     Sub-folders are recreated in the output folder.
//   - Handles multi-image files such as WBPP masters. Saves the master image
//     alone, or the master and its rejection maps as separate FITS files.
//   - Saves in the same type as the source, or as 16-bit integer (the type NINA
//     uses), 32-bit integer, 32-bit floating point or 64-bit floating point.
//   - Keeps the plate solution, as standard FITS header entries. Lens distortion
//     data is not included.
//   - Skips FITS files that already exist and never changes the XISF files.
//
// Menu     Script > LOT23 > XISF to FIT
// Source   https://github.com/LaughingBeagles/lot23-pixinsight
//
// Version history
//   1.2.0  2026-12-28  Plate-solved images keep their solution.
//   1.1.0  2026-12-23  Choice of FITS type, with a guide to choosing.
//   1.0.0  2026-12-23  First public release.
// ============================================================================
// MIT License
//
// Copyright (c) 2026 Pete Murdoch
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
// ============================================================================

#feature-id    XISFtoFIT : LOT23 > XISF to FIT
#feature-icon  XISF_to_FIT.svg
#feature-info  Converts XISF images to FITS, including multi-image WBPP masters and \
   whole folder trees.<br/>\
   <br/>\
   Copyright &copy; 2026 Pete Murdoch. Released under the MIT License.

#include <pjsr/Sizer.jsh>
#include <pjsr/FrameStyle.jsh>
#include <pjsr/StdButton.jsh>
#include <pjsr/StdIcon.jsh>
#include <pjsr/DataType.jsh>
#include <pjsr/UndoFlag.jsh>

#define TITLE        "XISF to FIT"
#define VERSION      "1.2.0"
#define SETTINGS_KEY "LOT23_XISFtoFIT"

// ---------------------------------------------------------------------------
// FITS types, in menu order. bits 0 keeps the type of the source image.

var FITS_TYPES = [
   { key: "source", bits: 0,  real: false, label: "Same as source",
     hint: "Recommended. Subs stay 16-bit and masters stay 32-bit floating point." },
   { key: "int16",  bits: 16, real: false, label: "16-bit integer (NINA Style FIT)",
     hint: "Best for single subs. Masters and stacked images lose faint detail." },
   { key: "int32",  bits: 32, real: false, label: "32-bit integer",
     hint: "Rarely needed. Some programs cannot open it." },
   { key: "real32", bits: 32, real: true,  label: "32-bit floating point",
     hint: "Best for masters and stacked images. Adds no detail to 16-bit files." },
   { key: "real64", bits: 64, real: true,  label: "64-bit floating point",
     hint: "Rarely needed. Very large files, and some programs cannot open them." }
];

var TYPE_GUIDE =
   "<p><b>Which FITS type should I use?</b></p>" +
   "<p>If you are not sure, leave it on <b>Same as source</b>.</p>" +
   "<p><b>Single subs (lights, darks, flats, bias): 16-bit integer.</b><br/>" +
   "Most cameras save 16-bit whole numbers, so that is all the detail there is. " +
   "Saving a sub as 32-bit doubles the file size and adds no detail.</p>" +
   "<p><b>Masters and stacked images: 32-bit floating point.</b><br/>" +
   "Averaging many frames gives values between the whole numbers. For example, " +
   "1000, 1001 and 1001 average to 1000.67. Floating point keeps the fraction; " +
   "16-bit rounds it to 1001. Those small differences are the faint detail that " +
   "stacking gains, and they show when the image is stretched.</p>" +
   "<p><b>Does changing from 16-bit to 32-bit add detail?</b><br/>" +
   "No. A larger type only makes a larger file. It cannot add detail that was not " +
   "captured. Going the other way, from 32-bit to 16-bit, can lose detail, and " +
   "converting back does not restore it, so keep the original.</p>" +
   "<p><b>Does it matter if the sub was captured as XISF or FITS?</b><br/>" +
   "No. The pixel values are the same in both.</p>" +
   "<p>Use 16-bit for masters only if a program cannot open floating point files.</p>";

function fitsTypeIndex(key) {
   for (var i = 0; i < FITS_TYPES.length; ++i)
      if (FITS_TYPES[i].key == key)
         return i;
   return 0;
}

// ---------------------------------------------------------------------------
// Path helpers

function normPath(p) {
   p = p.trim().replace(/\\/g, "/").replace(/\/+$/, "");
   if (/^[A-Za-z]:$/.test(p))
      p += "/";
   return p;
}

function joinPath(a, b) {
   return /\/$/.test(a) ? a + b : a + "/" + b;
}

function samePath(a, b) {
   return normPath(a).toLowerCase() == normPath(b).toLowerCase();
}

// ---------------------------------------------------------------------------
// Settings (remembers the last folders and options used)

function loadSettings(p) {
   var v = Settings.read(SETTINGS_KEY + "/inputDir", DataType_String);
   if (Settings.lastReadOK) p.inputDir = v;
   v = Settings.read(SETTINGS_KEY + "/outputDir", DataType_String);
   if (Settings.lastReadOK) p.outputText = v;
   v = Settings.read(SETTINGS_KEY + "/recurse", DataType_Boolean);
   if (Settings.lastReadOK) p.recurse = v;
   v = Settings.read(SETTINGS_KEY + "/mastersOnly", DataType_Boolean);
   if (Settings.lastReadOK) p.mastersOnly = v;
   v = Settings.read(SETTINGS_KEY + "/fitsType", DataType_String);
   if (Settings.lastReadOK) p.fitsType = v;
}

function saveSettings(p) {
   Settings.write(SETTINGS_KEY + "/inputDir", DataType_String, p.inputDir);
   Settings.write(SETTINGS_KEY + "/outputDir", DataType_String, p.outputText);
   Settings.write(SETTINGS_KEY + "/recurse", DataType_Boolean, p.recurse);
   Settings.write(SETTINGS_KEY + "/mastersOnly", DataType_Boolean, p.mastersOnly);
   Settings.write(SETTINGS_KEY + "/fitsType", DataType_String, p.fitsType);
}

// Process icon parameters (used by the new instance triangle)

function exportParameters(p) {
   Parameters.clear();
   Parameters.set("inputDir", p.inputDir);
   Parameters.set("outputDir", p.outputText);
   Parameters.set("recurse", p.recurse);
   Parameters.set("mastersOnly", p.mastersOnly);
   Parameters.set("fitsType", p.fitsType);
}

function importParameters(p) {
   if (Parameters.has("inputDir")) p.inputDir = Parameters.getString("inputDir");
   if (Parameters.has("outputDir")) p.outputText = Parameters.getString("outputDir");
   if (Parameters.has("recurse")) p.recurse = Parameters.getBoolean("recurse");
   if (Parameters.has("mastersOnly")) p.mastersOnly = Parameters.getBoolean("mastersOnly");
   if (Parameters.has("fitsType")) p.fitsType = Parameters.getString("fitsType");
}

// ---------------------------------------------------------------------------
// Conversion

function collectXisf(dir, recurse, skipDir, list) {
   var ff = new FileFind;
   if (ff.begin(joinPath(dir, "*"))) {
      do {
         if (ff.name == "." || ff.name == "..")
            continue;
         var p = joinPath(dir, ff.name);
         if (ff.isDirectory) {
            if (recurse && !samePath(p, skipDir))
               collectXisf(p, recurse, skipDir, list);
         } else if (ff.isFile && File.extractExtension(p).toLowerCase() == ".xisf") {
            list.push(p);
         }
      } while (ff.next());
   }
   ff.end();
}

function pickIntegration(windows) {
   for (var i = 0; i < windows.length; ++i)
      if (windows[i].mainView.id.toLowerCase().indexOf("rejection") != 0)
         return windows[i];
   return windows[0];
}

// Returns the images to save as [{window, path}]. The master keeps the source
// file name; other images get their identifier appended, for example
// masterBias_rejection_low.fits.
function planOutputs(windows, base, mastersOnly) {
   var master = pickIntegration(windows);
   var list = [{ window: master, path: base + ".fits" }];
   if (mastersOnly)
      return list;
   var used = {};
   for (var i = 0; i < windows.length; ++i) {
      if (windows[i] === master)
         continue;
      // PixInsight adds a number if the identifier is already in use
      var id = windows[i].mainView.id.replace(/^(rejection_low|rejection_high|slope_map)\d+$/, "$1");
      var name = id;
      for (var n = 2; used[name]; ++n)
         name = id + "_" + n;
      used[name] = true;
      list.push({ window: windows[i], path: base + "_" + name + ".fits" });
   }
   return list;
}

// PixInsight leaves the plate solution out of FITS files, so this returns it as
// FITS keywords. They describe a flat (gnomonic) projection fitted to the solution
// over the whole image; the header entries have no room for lens distortion.
function solutionKeywords(window) {
   var image = window.mainView.image;
   var x0 = image.width / 2, y0 = image.height / 2, rad = Math.PI / 180, steps = 10;
   var c = window.imageToCelestial(new Point(x0, y0));
   var sinD0 = Math.sin(c.y * rad), cosD0 = Math.cos(c.y * rad);
   var n = 0, sxx = 0, syy = 0, u0 = 0, ux = 0, uy = 0, v0 = 0, vx = 0, vy = 0;
   for (var i = -steps; i <= steps; ++i)
      for (var j = -steps; j <= steps; ++j) {
         var x = i * x0 / steps, y = j * y0 / steps;   // from the image centre
         var s = window.imageToCelestial(new Point(x0 + x, y0 + y));
         var a = (s.x - c.x) * rad, sinD = Math.sin(s.y * rad), cosD = Math.cos(s.y * rad);
         var q = (sinD0 * sinD + cosD0 * cosD * Math.cos(a)) * rad;
         var u = cosD * Math.sin(a) / q;
         var v = (cosD0 * sinD - sinD0 * cosD * Math.cos(a)) / q;
         ++n;  sxx += x * x;  syy += y * y;
         u0 += u;  ux += x * u;  uy += y * u;
         v0 += v;  vx += x * v;  vy += y * v;
      }
   // The grid is symmetric about the centre, so each term can be fitted on its own
   u0 /= n;  ux /= sxx;  uy /= syy;
   v0 /= n;  vx /= sxx;  vy /= syy;
   var det = ux * vy - uy * vx;
   if (!isFinite(det) || det == 0)
      throw new Error("could not read the plate solution");
   // FITS counts from 1 at the centre of the first pixel, PixInsight from 0 at its edge
   var cards = [
      ["CTYPE1", "'RA---TAN'", "Projection"],
      ["CTYPE2", "'DEC--TAN'", "Projection"],
      ["CRVAL1", c.x, "RA at the reference pixel (deg)"],
      ["CRVAL2", c.y, "Dec at the reference pixel (deg)"],
      ["CRPIX1", x0 + 0.5 + (uy * v0 - vy * u0) / det, "Reference pixel, X-axis"],
      ["CRPIX2", y0 + 0.5 + (vx * u0 - ux * v0) / det, "Reference pixel, Y-axis"],
      ["CD1_1", ux, "Transformation matrix (deg/px)"],
      ["CD1_2", uy, "Transformation matrix (deg/px)"],
      ["CD2_1", vx, "Transformation matrix (deg/px)"],
      ["CD2_2", vy, "Transformation matrix (deg/px)"],
      ["CUNIT1", "'deg'", "Axis unit"],
      ["CUNIT2", "'deg'", "Axis unit"],
      ["RADESYS", "'ICRS'", "Celestial reference system"]
   ];
   return cards.map(function (k) {
      return new FITSKeyword(k[0], String(k[1]), k[2]);
   });
}

// The window's keywords, with its plate solution if it has one
function fitsKeywords(window) {
   if (!window.hasAstrometricSolution)
      return window.keywords;
   // Remove any older solution first
   var old = new RegExp("^(CTYPE[12]|CRVAL[12]|CRPIX[12]|CUNIT[12]|CDELT[12]|CROTA[12]|" +
                        "CD[12]_[12]|PC[12]_[12]|PV[12]_\\d+|WCSAXES|LONPOLE|LATPOLE|" +
                        "RADESYS|RADECSYS|EQUINOX|[AB]P?_(ORDER|DMAX|\\d+_\\d+))$");
   return window.keywords.filter(function (k) {
      return !old.test(k.name.trim());
   }).concat(solutionKeywords(window));
}

// Saves a window as FITS in the chosen type, on a converted copy if the type
// differs from the source.
function saveFits(window, path, type) {
   var target = window;
   var keywords = fitsKeywords(window);
   try {
      if (type.bits != 0 &&
          (window.bitsPerSample != type.bits || window.isFloatSample != type.real)) {
         var image = window.mainView.image;
         target = new ImageWindow(image.width, image.height, image.numberOfChannels,
                                  type.bits, type.real, image.isColor, "fit_copy");
         target.mainView.beginProcess(UndoFlag_NoSwapFile);
         target.mainView.image.apply(image);
         target.mainView.endProcess();
      }
      target.keywords = keywords;
      if (!target.saveAs(path, false, false, false, false))
         throw new Error("save failed: " + path);
   } finally {
      if (target !== window)
         target.forceClose();
   }
}

function convertAll(p) {
   var type = FITS_TYPES[fitsTypeIndex(p.fitsType)];
   var inDir = normPath(p.inputDir);
   var outDir = normPath(p.outputDir);

   var files = [];
   collectXisf(inDir, p.recurse, outDir, files);
   files.sort();

   console.show();
   console.abortEnabled = true;
   console.writeln("<end><cbr><b>" + TITLE + " " + VERSION + "</b>");
   console.writeln("Input:  " + inDir + (p.recurse ? " (including sub-folders)" : ""));
   console.writeln("Output: " + outDir);
   console.writeln("Images: " + (p.mastersOnly ? "masters only (rejection maps left out)"
                                               : "all images in each file"));
   console.writeln("Type:   " + type.label);
   console.writeln("Found " + files.length + " XISF file(s)");

   var ok = 0, skipped = 0, failed = 0;

   for (var i = 0; i < files.length; ++i) {
      if (console.abortRequested) {
         console.warningln("<end><cbr>Stopped by user.");
         break;
      }

      var src = files[i];
      var rel = src.substring(joinPath(inDir, "").length);       // relative to input
      var slash = rel.lastIndexOf("/");
      var relDir = slash >= 0 ? rel.substring(0, slash) : "";
      var dstDir = relDir.length > 0 ? joinPath(outDir, relDir) : outDir;
      var base = joinPath(dstDir, File.extractName(src));

      console.writeln("<end><cbr>[" + (i + 1) + "/" + files.length + "] " + rel);

      if (p.mastersOnly && File.exists(base + ".fits")) {
         console.warningln("  Skipped: FITS already exists");
         ++skipped;
         continue;
      }

      var windows = [];
      try {
         if (!File.directoryExists(dstDir))
            File.createDirectory(dstDir, true);
         windows = ImageWindow.open(src);
         if (windows.length == 0)
            throw new Error("could not open file");
         var outputs = planOutputs(windows, base, p.mastersOnly);
         for (var k = 0; k < outputs.length; ++k) {
            var out = outputs[k];
            if (File.exists(out.path)) {
               console.warningln("  Skipped: " + out.path + " already exists");
               ++skipped;
               continue;
            }
            saveFits(out.window, out.path, type);
            console.writeln("  Saved " + out.window.mainView.id + " -> " + out.path);
            ++ok;
         }
      } catch (e) {
         console.criticalln("  Error: " + e.message);
         ++failed;
      } finally {
         for (var j = 0; j < windows.length; ++j)
            windows[j].forceClose();
      }
      processEvents();
   }

   console.writeln("<end><cbr>===== " + ok + " saved, " + skipped + " skipped, " +
                   failed + " failed =====");
   console.abortEnabled = false;
}

// ---------------------------------------------------------------------------
// Dialog

function XisfToFitDialog(params) {
   this.__base__ = Dialog;
   this.__base__();

   var self = this;
   var emWidth = this.font.width("M");

   // Help / about box
   this.helpLabel = new Label(this);
   this.helpLabel.frameStyle = FrameStyle_Box;
   this.helpLabel.margin = 6;
   this.helpLabel.wordWrapping = true;
   this.helpLabel.useRichText = true;
   this.helpLabel.minWidth = 45 * emWidth;
   this.helpLabel.text =
      "<p><b>LOT23 - " + TITLE + " " + VERSION + "</b>: converts XISF images to FITS.</p>" +
      "<p><b>1.</b> Choose the input and output folders.<br/>" +
      "<b>2.</b> Tick <b>Include sub-folders</b> to search below the input " +
      "folder. The same sub-folders are recreated in the output folder.<br/>" +
      "<b>3.</b> WBPP masters also hold rejection maps. Tick <b>Masters only</b> " +
      "to leave the maps out, or untick it to save them as separate FITS files.<br/>" +
      "<b>4.</b> Choose the <b>FITS type</b>. If unsure, leave it on Same as source, " +
      "or press <b>Which type?</b> for a short guide.<br/>" +
      "<b>5.</b> Press <b>OK</b>, or drag the <b>triangle</b> to the workspace to " +
      "create an icon that keeps these settings.</p>" +
      "<p>Plate-solved images keep their solution, without the lens distortion data.</p>" +
      "<p>Existing FITS files are skipped, whatever their type. The original XISF files are not " +
      "changed.</p>" +
      "<p>Copyright &copy; 2026 Pete Murdoch. MIT License.</p>";

   // Folder row builder
   function folderRow(edit, caption) {
      var button = new ToolButton(self);
      button.icon = self.scaledResource(":/icons/select-file.png");
      button.setScaledFixedSize(20, 20);
      button.toolTip = "<p>Select the " + caption.toLowerCase() + ".</p>";
      button.onClick = function () {
         var gdd = new GetDirectoryDialog;
         gdd.caption = "Select the " + caption.toLowerCase();
         if (edit.text.trim().length > 0)
            gdd.initialPath = normPath(edit.text);
         if (gdd.execute())
            edit.text = normPath(gdd.directory);
      };
      var sizer = new HorizontalSizer;
      sizer.spacing = 4;
      sizer.add(edit, 100);
      sizer.add(button);
      return sizer;
   }

   // Input folder
   this.inputEdit = new Edit(this);
   this.inputEdit.minWidth = 40 * emWidth;
   this.inputEdit.text = params.inputDir;
   this.inputEdit.toolTip = "<p>Folder that holds the XISF files to convert.</p>";

   this.recurseCheck = new CheckBox(this);
   this.recurseCheck.text = "Include sub-folders";
   this.recurseCheck.checked = params.recurse;
   this.recurseCheck.toolTip =
      "<p>Also convert XISF files in every folder below the input folder. " +
      "The same folder layout is created in the output folder.</p>";

   this.inputGroup = new GroupBox(this);
   this.inputGroup.title = "Input folder";
   this.inputGroup.sizer = new VerticalSizer;
   this.inputGroup.sizer.margin = 6;
   this.inputGroup.sizer.spacing = 6;
   this.inputGroup.sizer.add(folderRow(this.inputEdit, "Input folder"));
   this.inputGroup.sizer.add(this.recurseCheck);

   // Output folder
   this.outputEdit = new Edit(this);
   this.outputEdit.minWidth = 40 * emWidth;
   this.outputEdit.text = params.outputText;
   this.outputEdit.toolTip =
      "<p>Folder for the FITS files. Leave blank to use a <i>fit</i> " +
      "sub-folder inside the input folder.</p>";

   this.outputNote = new Label(this);
   this.outputNote.text = "Leave blank to use a 'fit' sub-folder inside the input folder.";

   this.outputGroup = new GroupBox(this);
   this.outputGroup.title = "Output folder";
   this.outputGroup.sizer = new VerticalSizer;
   this.outputGroup.sizer.margin = 6;
   this.outputGroup.sizer.spacing = 6;
   this.outputGroup.sizer.add(folderRow(this.outputEdit, "Output folder"));
   this.outputGroup.sizer.add(this.outputNote);

   // Options
   this.mastersCheck = new CheckBox(this);
   this.mastersCheck.text = "Masters only (leave out rejection maps)";
   this.mastersCheck.checked = params.mastersOnly;
   this.mastersCheck.toolTip =
      "<p>Ticked: only the master image in each file is saved.</p>" +
      "<p>Unticked: every image in the file is saved, for example " +
      "masterBias.fits, masterBias_rejection_low.fits and " +
      "masterBias_rejection_high.fits.</p>" +
      "<p>Files with a single image, such as NINA subs, are converted either way.</p>";

   this.typeLabel = new Label(this);
   this.typeLabel.text = "FITS type:";

   this.typeCombo = new ComboBox(this);
   for (var i = 0; i < FITS_TYPES.length; ++i)
      this.typeCombo.addItem(FITS_TYPES[i].label);
   this.typeCombo.currentItem = fitsTypeIndex(params.fitsType);
   this.typeCombo.toolTip = "<p>Press <b>Which type?</b> for help choosing.</p>";

   this.typeHelpButton = new PushButton(this);
   this.typeHelpButton.text = "Which type?";
   this.typeHelpButton.toolTip = "<p>Explains the FITS types in plain terms.</p>";
   this.typeHelpButton.onClick = function () {
      (new MessageBox(TYPE_GUIDE, TITLE, StdIcon_Information, StdButton_Ok)).execute();
   };

   // Tip for the selected type
   this.typeHint = new Label(this);
   this.typeHint.text = FITS_TYPES[this.typeCombo.currentItem].hint;
   this.typeCombo.onItemSelected = function (index) {
      self.typeHint.text = FITS_TYPES[index].hint;
   };

   var typeSizer = new HorizontalSizer;
   typeSizer.spacing = 6;
   typeSizer.add(this.typeLabel);
   typeSizer.add(this.typeCombo);
   typeSizer.add(this.typeHelpButton);
   typeSizer.addStretch();

   this.optionsGroup = new GroupBox(this);
   this.optionsGroup.title = "Options";
   this.optionsGroup.sizer = new VerticalSizer;
   this.optionsGroup.sizer.margin = 6;
   this.optionsGroup.sizer.spacing = 6;
   this.optionsGroup.sizer.add(this.mastersCheck);
   this.optionsGroup.sizer.add(typeSizer);
   this.optionsGroup.sizer.add(this.typeHint);

   // New instance triangle
   this.newInstanceButton = new ToolButton(this);
   this.newInstanceButton.icon = this.scaledResource(":/process-interface/new-instance.png");
   this.newInstanceButton.setScaledFixedSize(24, 24);
   this.newInstanceButton.toolTip =
      "<p>Drag to the workspace to create an icon with these settings.</p>";
   this.newInstanceButton.onMousePress = function () {
      this.hasFocus = true;
      this.pushed = false;
      exportParameters({
         inputDir: normPath(self.inputEdit.text),
         outputText: normPath(self.outputEdit.text),
         recurse: self.recurseCheck.checked,
         mastersOnly: self.mastersCheck.checked,
         fitsType: FITS_TYPES[self.typeCombo.currentItem].key
      });
      self.newInstance();
   };

   // Buttons
   this.okButton = new PushButton(this);
   this.okButton.text = "OK";
   this.okButton.icon = this.scaledResource(":/icons/ok.png");
   this.okButton.onClick = function () {
      var inDir = normPath(self.inputEdit.text);
      if (inDir.length == 0 || !File.directoryExists(inDir)) {
         (new MessageBox(inDir.length == 0 ? "Choose an input folder first." :
                            "Input folder not found:\n" + inDir, TITLE,
                         StdIcon_Error, StdButton_Ok)).execute();
         return;
      }
      var outDir = normPath(self.outputEdit.text);
      if (outDir.length == 0)
         outDir = joinPath(inDir, "fit");
      params.inputDir = inDir;
      params.outputText = normPath(self.outputEdit.text);
      params.outputDir = outDir;
      params.recurse = self.recurseCheck.checked;
      params.mastersOnly = self.mastersCheck.checked;
      params.fitsType = FITS_TYPES[self.typeCombo.currentItem].key;
      self.ok();
   };

   this.cancelButton = new PushButton(this);
   this.cancelButton.text = "Cancel";
   this.cancelButton.icon = this.scaledResource(":/icons/cancel.png");
   this.cancelButton.onClick = function () {
      self.cancel();
   };

   var buttonSizer = new HorizontalSizer;
   buttonSizer.spacing = 6;
   buttonSizer.add(this.newInstanceButton);
   buttonSizer.addStretch();
   buttonSizer.add(this.okButton);
   buttonSizer.add(this.cancelButton);

   // Layout
   this.sizer = new VerticalSizer;
   this.sizer.margin = 8;
   this.sizer.spacing = 8;
   this.sizer.add(this.helpLabel);
   this.sizer.add(this.inputGroup);
   this.sizer.add(this.outputGroup);
   this.sizer.add(this.optionsGroup);
   this.sizer.add(buttonSizer);

   this.windowTitle = TITLE;
   this.adjustToContents();
   this.setFixedHeight();
}

XisfToFitDialog.prototype = new Dialog;

// ---------------------------------------------------------------------------

function main() {
   var params = {
      inputDir: "",
      outputText: "",
      outputDir: "",
      recurse: false,
      mastersOnly: true,
      fitsType: "source"
   };
   loadSettings(params);
   importParameters(params); // settings stored in an icon take priority

   var dialog = new XisfToFitDialog(params);
   if (!dialog.execute())
      return;

   saveSettings(params);
   convertAll(params);
}

main();
