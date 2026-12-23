// ============================================================================
// LOT23 - XISF to FIT
// A PixInsight script that converts XISF images to FITS.
//
// What it does
//   - Converts every XISF file in a folder, with or without its sub-folders.
//     Sub-folders are recreated in the output folder.
//   - Handles multi-image files such as WBPP masters. Saves the master image
//     alone, or the master and its rejection maps as separate FITS files.
//   - Keeps the sample format of each image.
//   - Skips FITS files that already exist and never changes the XISF files.
//
// Menu     Script > LOT23 > XISF to FIT
// Source   https://github.com/LaughingBeagles/lot23-pixinsight
//
// Version history
//   1.3.0  2026-12-23  First public release. Licence and script details added;
//                      no default input folder.
//   1.2.1  2026-12-23  LOT23 added to the help box heading.
//   1.2.0  2026-12-23  New instance icon, masters only option.
//   1.1.0  2026-12-23  Dialog with input and output folders and sub-folders.
//   1.0.0  2026-12-22  First version.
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
#feature-info  Converts XISF images to FITS, including multi-image WBPP masters and \
   whole folder trees.<br/>\
   <br/>\
   Copyright &copy; 2026 Pete Murdoch. Released under the MIT License.

#include <pjsr/Sizer.jsh>
#include <pjsr/FrameStyle.jsh>
#include <pjsr/StdButton.jsh>
#include <pjsr/StdIcon.jsh>
#include <pjsr/DataType.jsh>

#define TITLE        "XISF to FIT"
#define VERSION      "1.3.0"
#define SETTINGS_KEY "LOT23_XISFtoFIT"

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
}

function saveSettings(p) {
   Settings.write(SETTINGS_KEY + "/inputDir", DataType_String, p.inputDir);
   Settings.write(SETTINGS_KEY + "/outputDir", DataType_String, p.outputText);
   Settings.write(SETTINGS_KEY + "/recurse", DataType_Boolean, p.recurse);
   Settings.write(SETTINGS_KEY + "/mastersOnly", DataType_Boolean, p.mastersOnly);
}

// Process icon parameters (used by the new instance triangle)

function exportParameters(p) {
   Parameters.clear();
   Parameters.set("inputDir", p.inputDir);
   Parameters.set("outputDir", p.outputText);
   Parameters.set("recurse", p.recurse);
   Parameters.set("mastersOnly", p.mastersOnly);
}

function importParameters(p) {
   if (Parameters.has("inputDir")) p.inputDir = Parameters.getString("inputDir");
   if (Parameters.has("outputDir")) p.outputText = Parameters.getString("outputDir");
   if (Parameters.has("recurse")) p.recurse = Parameters.getBoolean("recurse");
   if (Parameters.has("mastersOnly")) p.mastersOnly = Parameters.getBoolean("mastersOnly");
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

function convertAll(p) {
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
            if (!out.window.saveAs(out.path, false, false, false, false))
               throw new Error("save failed: " + out.path);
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
      "<b>4.</b> Press <b>OK</b>, or drag the <b>triangle</b> to the workspace to " +
      "create an icon that keeps these settings.</p>" +
      "<p>Existing FITS files are skipped and the original XISF files are not " +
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

   this.optionsGroup = new GroupBox(this);
   this.optionsGroup.title = "Options";
   this.optionsGroup.sizer = new VerticalSizer;
   this.optionsGroup.sizer.margin = 6;
   this.optionsGroup.sizer.spacing = 6;
   this.optionsGroup.sizer.add(this.mastersCheck);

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
         mastersOnly: self.mastersCheck.checked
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
      mastersOnly: true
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
