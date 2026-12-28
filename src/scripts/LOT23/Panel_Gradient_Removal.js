// ============================================================================
// LOT23 - Panel Gradient Removal
// A PixInsight script that removes gradients from a folder of mosaic panels, so
// they are ready to add to Mega Merge Mosaic or another mosaic program.
//
// What it does
//   - Opens every stacked panel in a folder, removes its gradient and saves a
//     corrected XISF copy. The plate solution and FITS keywords are kept.
//   - Picks one version of each WBPP master (for example the auto-cropped one),
//     and leaves out rejection maps and crop masks.
//   - Offers three strengths of PixInsight correction, or GraXpert's AI background
//     extraction.
//   - Skips panels already done and never changes the original files.
//
// Needs    GraXpert 3 or later, for the GraXpert choice only. It is not included
//          with this script. Tested with GraXpert 4.0.0.
// Menu     Script > LOT23 > Panel Gradient Removal
// Source   https://github.com/LaughingBeagles/lot23-pixinsight
//
// Version history
//   1.1.0  2026-12-28  GraXpert added as a choice.
//   1.0.0  2026-12-27  First version.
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

#feature-id    PanelGradientRemoval : LOT23 > Panel Gradient Removal
#feature-icon  Panel_Gradient_Removal.svg
#feature-info  Removes gradients from a folder of stacked mosaic panels, ready for \
   Mega Merge Mosaic or another mosaic program.<br/>\
   <br/>\
   Copyright &copy; 2026 Pete Murdoch. Released under the MIT License.

#include <pjsr/Sizer.jsh>
#include <pjsr/FrameStyle.jsh>
#include <pjsr/StdButton.jsh>
#include <pjsr/StdIcon.jsh>
#include <pjsr/DataType.jsh>
#include <pjsr/UndoFlag.jsh>
#include <pjsr/NumericControl.jsh>
#include <pjsr/TextAlign.jsh>

#define TITLE        "Panel Gradient Removal"
#define VERSION      "1.1.0"
#define SETTINGS_KEY "LOT23_PanelGradientRemoval"
#define SUFFIX       "_gr"

// ---------------------------------------------------------------------------
// Choices, in menu order

var METHODS = [
   { key: "gentle", degree: 1, label: "Gentle (straight tilt only)",
     hint: "Removes an even slope across the panel. Large nebula can be mistaken for a slope." },
   { key: "medium", degree: 2, label: "Medium (simple curve)",
     hint: "Also removes a simple curve. Large nebula can be mistaken for a gradient." },
   { key: "strong", degree: 0, label: "Strong (GradientCorrection)",
     hint: "Start here. Removes uneven gradients. Check that faint nebula is still there." },
   { key: "graxpert", degree: 0, label: "GraXpert (AI)",
     hint: "Uses the GraXpert program. Check that faint nebula is still there." }
];

var FILE_SETS = [
   { key: "crop",      label: "WBPP masters, auto-cropped",
     hint: "Recommended. Uses the masterLight files ending in _autocrop." },
   { key: "cropDrizzle", label: "WBPP masters, drizzled and auto-cropped",
     hint: "Uses the masterLight files ending in _drizzle_..._autocrop." },
   { key: "full",      label: "WBPP masters, not cropped",
     hint: "Uses the plain masterLight files. Their ragged edges can upset the correction." },
   { key: "all",       label: "All XISF and FITS files",
     hint: "Uses every image in the folder. Choose this for panels not made by WBPP." }
];

function indexOfKey(list, key) {
   for (var i = 0; i < list.length; ++i)
      if (list[i].key == key)
         return i;
   return 0;
}

// True if the file name (without extension) belongs to the chosen set
function inFileSet(name, setKey) {
   if (new RegExp(SUFFIX + "$").test(name))
      return false;                       // already made by this script
   if (setKey == "all")
      return true;
   if (!/^masterLight/i.test(name) || /_LDD_/i.test(name))
      return false;
   var cropped = /_autocrop$/i.test(name);
   var drizzled = /_drizzle_/i.test(name);
   if (setKey == "full")
      return !cropped && !drizzled;
   return cropped && drizzled == (setKey == "cropDrizzle");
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

var PARAM_KEYS = ["inputDir", "outputText", "fileSet", "method", "graxpert", "smoothing", "gpu"];

function loadSettings(p) {
   for (var i = 0; i < PARAM_KEYS.length; ++i) {
      var v = Settings.read(SETTINGS_KEY + "/" + PARAM_KEYS[i], DataType_String);
      if (Settings.lastReadOK) p[PARAM_KEYS[i]] = v;
   }
}

function saveSettings(p) {
   for (var i = 0; i < PARAM_KEYS.length; ++i)
      Settings.write(SETTINGS_KEY + "/" + PARAM_KEYS[i], DataType_String, p[PARAM_KEYS[i]]);
}

// Process icon parameters (used by the new instance triangle)

function exportParameters(p) {
   Parameters.clear();
   for (var i = 0; i < PARAM_KEYS.length; ++i)
      Parameters.set(PARAM_KEYS[i], p[PARAM_KEYS[i]]);
}

function importParameters(p) {
   for (var i = 0; i < PARAM_KEYS.length; ++i)
      if (Parameters.has(PARAM_KEYS[i])) p[PARAM_KEYS[i]] = Parameters.getString(PARAM_KEYS[i]);
}

// ---------------------------------------------------------------------------
// Gradient removal

function collectPanels(dir, setKey) {
   var list = [];
   var ff = new FileFind;
   if (ff.begin(joinPath(dir, "*"))) {
      do {
         if (ff.isFile && /\.(xisf|fits?|fts)$/i.test(ff.name) &&
             inFileSet(File.extractName(ff.name), setKey))
            list.push(joinPath(dir, ff.name));
      } while (ff.next());
   }
   ff.end();
   list.sort();
   return list;
}

// The panel image in a file that may also hold rejection maps and a crop mask
function pickPanel(windows) {
   for (var i = 0; i < windows.length; ++i)
      if (!/^(rejection|slope_map)|crop_mask/i.test(windows[i].mainView.id))
         return windows[i];
   return windows[0];
}

function runProcess(process, view) {
   if (!process.executeOn(view, false))
      throw new Error("the gradient correction failed");
}

function pixelMath(view, expression) {
   var P = new PixelMath;
   P.expression = expression;
   P.useSingleExpression = true;
   P.createNewImage = false;
   P.rescale = false;
   P.truncate = true;
   P.truncateLower = 0;
   P.truncateUpper = 1;
   runProcess(P, view);
}

// Subtracts a background model. The panel's overall brightness stays the same, and
// empty (zero) pixels stay empty.
function subtractView(window, modelWindow) {
   var m = modelWindow.mainView.id;
   pixelMath(window.mainView, "iif($T==0, 0, $T - " + m + " + med(" + m + "))");
}

function subtractModel(window, degree) {
   var before = {};
   var open = ImageWindow.windows;
   for (var i = 0; i < open.length; ++i)
      before[open[i].mainView.id] = true;

   var P = new AutomaticBackgroundExtractor;
   P.polyDegree = degree;
   P.discardModel = false;
   P.replaceTarget = false;

   var models = [];
   try {
      var done = P.executeOn(window.mainView, false);
      open = ImageWindow.windows;
      for (var j = 0; j < open.length; ++j)
         if (!before[open[j].mainView.id])
            models.push(open[j]);
      if (!done || models.length != 1)
         throw new Error("could not model the background");
      subtractView(window, models[0]);
   } finally {
      for (var k = 0; k < models.length; ++k)
         models[k].forceClose();
   }
}

// A 32-bit copy of a window's image
function copyWindow(window, id) {
   var image = window.mainView.image;
   var copy = new ImageWindow(image.width, image.height, image.numberOfChannels,
                              32, true, image.isColor, id);
   copy.mainView.beginProcess(UndoFlag_NoSwapFile);
   copy.mainView.image.apply(image);
   copy.mainView.endProcess();
   return copy;
}

// ---------------------------------------------------------------------------
// GraXpert

// PixInsight reports an error, not false, for an empty path
function fileExists(path) {
   return path.length > 0 && File.exists(path);
}

// The usual places GraXpert is installed
function findGraXpert() {
   var places = [
      "C:/Program Files/GraXpert/GraXpert.exe",
      File.homeDirectory + "/AppData/Local/Programs/GraXpert/GraXpert.exe",
      "/Applications/GraXpert.app/Contents/MacOS/GraXpert",
      "/usr/local/bin/GraXpert",
      "/usr/bin/GraXpert"
   ];
   for (var i = 0; i < places.length; ++i)
      if (File.exists(places[i]))
         return places[i];
   return "";
}

// Runs GraXpert and waits for it, copying its messages to the console
function runGraXpert(program, args) {
   var P = new ExternalProcess;
   var pending = "", problem = "";

   function take(text) {
      pending += text.replace(/\r/g, "");
      var lines = pending.split("\n");
      pending = lines.pop();
      for (var i = 0; i < lines.length; ++i)
         show(lines[i]);
   }
   function show(line) {
      // Remove the date and process name that start each message
      line = line.replace(/^\d{4}-\d\d-\d\d [\d:,]+ \S+ \S+ +/, "");
      if (/^(ERROR|CRITICAL)\b/.test(line))
         problem = line.replace(/^\S+\s+/, "");
      line = line.replace(/^INFO\s+/, "");
      if (line.trim().length > 0)
         console.writeln("<end><cbr>    " + line.replace(/</g, "&lt;"));
   }

   P.onStandardOutputDataAvailable = function () { take(String(P.stdout)); };
   P.onStandardErrorDataAvailable = function () { take(String(P.stderr)); };
   P.start(program, args);

   var started = Date.now();
   while (P.isStarting || P.isRunning) {
      processEvents();
      if (console.abortRequested) {
         P.kill();
         P.waitForFinished(5000);
         throw new Error("stopped by user");
      }
      if (P.isStarting && Date.now() - started > 30000)
         throw new Error("GraXpert did not start");
      msleep(50);
   }
   processEvents();
   if (pending.length > 0)
      show(pending);
   if (P.exitCode != 0)
      throw new Error("GraXpert failed" + (problem.length > 0 ? ": " + problem : ""));
}

// Asks GraXpert for the background only, and subtracts it here. That keeps the
// plate solution, the empty edges and the brightness of the panel.
function subtractGraXpert(window, p) {
   var base = File.systemTempDirectory + "/lot23_graxpert_" + Date.now() + "_" +
              Math.floor(Math.random() * 1e6);
   var input = base + ".fits", result = base + "_out";
   var background = result + "_background.fits";
   var model = null;
   try {
      var copy = copyWindow(window, "gr_input");
      try {
         if (!copy.saveAs(input, false, false, false, false))
            throw new Error("could not save a temporary file: " + input);
      } finally {
         copy.forceClose();
      }
      runGraXpert(p.graxpert, [input, "-cli", "-cmd", "background-extraction",
                               "-output", result, "-correction", "Subtraction",
                               "-smoothing", p.smoothing, "-gpu", p.gpu, "-bg"]);
      if (!File.exists(background))
         throw new Error("GraXpert did not make a background model");
      model = ImageWindow.open(background)[0];
      var a = window.mainView.image, b = model.mainView.image;
      if (a.width != b.width || a.height != b.height || a.numberOfChannels != b.numberOfChannels)
         throw new Error("GraXpert's background model is the wrong size");
      model.mainView.id = "gr_background";
      subtractView(window, model);
   } finally {
      if (model)
         model.forceClose();
      var files = [input, result + ".fits", background];
      for (var i = 0; i < files.length; ++i)
         if (File.exists(files[i]))
            File.remove(files[i]);
   }
}

// ---------------------------------------------------------------------------

function correctPanel(window, method, p) {
   if (method.key == "graxpert") {
      subtractGraXpert(window, p);
      return;
   }
   if (method.degree > 0) {
      subtractModel(window, method.degree);
      return;
   }
   // Keep a copy so that empty pixels can be put back afterwards
   var copy = copyWindow(window, "gr_original");
   try {
      runProcess(new GradientCorrection, window.mainView);
      pixelMath(window.mainView, "iif(" + copy.mainView.id + "==0, 0, $T)");
   } finally {
      copy.forceClose();
   }
}

function correctAll(p) {
   var method = METHODS[indexOfKey(METHODS, p.method)];
   var fileSet = FILE_SETS[indexOfKey(FILE_SETS, p.fileSet)];
   var inDir = normPath(p.inputDir);
   var outDir = normPath(p.outputDir);
   var files = collectPanels(inDir, fileSet.key);

   console.show();
   console.abortEnabled = true;
   console.writeln("<end><cbr><b>" + TITLE + " " + VERSION + "</b>");
   console.writeln("Input:    " + inDir);
   console.writeln("Output:   " + outDir);
   console.writeln("Files:    " + fileSet.label);
   console.writeln("Method:   " + method.label +
                   (method.key == "graxpert" ? ", smoothing " + p.smoothing : ""));
   console.writeln("Found " + files.length + " panel(s)");

   var result = { found: files.length, ok: 0, skipped: 0, failed: 0, unsolved: 0, stopped: false };

   for (var i = 0; i < files.length; ++i) {
      if (console.abortRequested) {
         console.warningln("<end><cbr>Stopped by user.");
         result.stopped = true;
         break;
      }

      var src = files[i];
      var dst = joinPath(outDir, File.extractName(src) + SUFFIX + ".xisf");
      console.writeln("<end><cbr>[" + (i + 1) + "/" + files.length + "] " + File.extractName(src));

      if (File.exists(dst)) {
         console.warningln("  Skipped: " + dst + " already exists");
         ++result.skipped;
         continue;
      }

      var windows = [];
      try {
         if (!File.directoryExists(outDir))
            File.createDirectory(outDir, true);
         windows = ImageWindow.open(src);
         if (windows.length == 0)
            throw new Error("could not open file");
         var panel = pickPanel(windows);
         if (!panel.hasAstrometricSolution) {
            console.warningln("  Warning: this panel is not plate-solved");
            ++result.unsolved;
         }
         correctPanel(panel, method, p);
         if (!panel.saveAs(dst, false, false, false, false))
            throw new Error("save failed: " + dst);
         console.writeln("<end><cbr>  Saved " + dst);
         ++result.ok;
      } catch (e) {
         if (console.abortRequested) {
            console.warningln("<end><cbr>Stopped by user.");
            result.stopped = true;
            break;
         }
         console.criticalln("<end><cbr>  Error: " + e.message);
         ++result.failed;
      } finally {
         for (var j = 0; j < windows.length; ++j)
            windows[j].forceClose();
      }
      processEvents();
   }

   console.writeln("<end><cbr>===== " + result.ok + " saved, " + result.skipped + " skipped, " +
                   result.failed + " failed =====");
   console.abortEnabled = false;
   return result;
}

// ---------------------------------------------------------------------------
// Dialog

function PanelGradientDialog(params) {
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
      "<p><b>LOT23 - " + TITLE + " " + VERSION + "</b>: removes gradients from " +
      "stacked mosaic panels, ready for Mega Merge Mosaic.</p>" +
      "<p><b>1.</b> Choose the folder that holds your stacked panels. For WBPP this " +
      "is its <b>master</b> folder.<br/>" +
      "<b>2.</b> Choose which files to use, and the method.<br/>" +
      "<b>3.</b> Press <b>OK</b>, then add the files in the output folder to your " +
      "mosaic program.</p>" +
      "<p><b>Is it needed?</b> Where nebula fills the panels, removing gradients can " +
      "make the panels match less well. If your mosaic program does not report strong " +
      "gradients, try the original panels first and compare.</p>" +
      "<p>All filters are done in one go. The original files are not changed, and " +
      "panels already in the output folder are skipped. To try another method, " +
      "choose a different output folder.</p>" +
      "<p>GraXpert is a separate, free program that you need to install first.</p>" +
      "<p>Copyright &copy; 2026 Pete Murdoch. MIT License.</p>";

   // Folder group builder
   function folderGroup(title, edit, note) {
      var button = new ToolButton(self);
      button.icon = self.scaledResource(":/icons/select-file.png");
      button.setScaledFixedSize(20, 20);
      button.toolTip = "<p>Select the " + title.toLowerCase() + ".</p>";
      button.onClick = function () {
         var gdd = new GetDirectoryDialog;
         gdd.caption = "Select the " + title.toLowerCase();
         if (edit.text.trim().length > 0)
            gdd.initialPath = normPath(edit.text);
         if (gdd.execute())
            edit.text = normPath(gdd.directory);
      };
      var row = new HorizontalSizer;
      row.spacing = 4;
      row.add(edit, 100);
      row.add(button);
      var group = new GroupBox(self);
      group.title = title;
      group.sizer = new VerticalSizer;
      group.sizer.margin = 6;
      group.sizer.spacing = 6;
      group.sizer.add(row);
      if (note.length > 0) {
         var label = new Label(self);
         label.text = note;
         group.sizer.add(label);
      }
      return group;
   }

   this.inputEdit = new Edit(this);
   this.inputEdit.minWidth = 40 * emWidth;
   this.inputEdit.text = params.inputDir;
   this.inputGroup = folderGroup("Input folder", this.inputEdit, "");

   this.outputEdit = new Edit(this);
   this.outputEdit.minWidth = 40 * emWidth;
   this.outputEdit.text = params.outputText;
   this.outputGroup = folderGroup("Output folder", this.outputEdit,
      "Leave blank to use a 'gradient_removed' sub-folder inside the input folder.");

   // Options: a labelled menu with a tip below it
   var labelWidth = this.font.width("Files to use:MM");
   this.optionsGroup = new GroupBox(this);
   this.optionsGroup.title = "Options";
   this.optionsGroup.sizer = new VerticalSizer;
   this.optionsGroup.sizer.margin = 6;
   this.optionsGroup.sizer.spacing = 6;

   function optionMenu(caption, list, key, onChange) {
      var label = new Label(self);
      label.text = caption;
      label.setFixedWidth(labelWidth);
      var combo = new ComboBox(self);
      for (var i = 0; i < list.length; ++i)
         combo.addItem(list[i].label);
      combo.currentItem = indexOfKey(list, key);
      var hint = new Label(self);
      hint.text = list[combo.currentItem].hint;
      combo.onItemSelected = function (index) {
         hint.text = list[index].hint;
         if (onChange)
            onChange();
      };
      var row = new HorizontalSizer;
      row.spacing = 6;
      row.add(label);
      row.add(combo);
      row.addStretch();
      self.optionsGroup.sizer.add(row);
      self.optionsGroup.sizer.add(hint);
      return combo;
   }

   this.fileSetCombo = optionMenu("Files to use:", FILE_SETS, params.fileSet);
   this.methodCombo = optionMenu("Method:", METHODS, params.method, methodChanged);

   // GraXpert options, used only by that method
   this.graxpertGroup = new GroupBox(this);
   this.graxpertGroup.title = "GraXpert";
   this.graxpertGroup.sizer = new VerticalSizer;
   this.graxpertGroup.sizer.margin = 6;
   this.graxpertGroup.sizer.spacing = 6;

   this.graxpertEdit = new Edit(this);
   this.graxpertEdit.text = params.graxpert;
   this.graxpertEdit.toolTip = "<p>The location of the GraXpert program.</p>";
   this.graxpertButton = new ToolButton(this);
   this.graxpertButton.icon = this.scaledResource(":/icons/select-file.png");
   this.graxpertButton.setScaledFixedSize(20, 20);
   this.graxpertButton.toolTip = "<p>Select the GraXpert program.</p>";
   this.graxpertButton.onClick = function () {
      var ofd = new OpenFileDialog;
      ofd.caption = "Select the GraXpert program";
      ofd.multipleSelections = false;
      if (self.graxpertEdit.text.trim().length > 0)
         ofd.initialPath = normPath(self.graxpertEdit.text);
      if (ofd.execute())
         self.graxpertEdit.text = normPath(ofd.fileName);
   };
   var programLabel = new Label(this);
   programLabel.text = "Program:";
   programLabel.setFixedWidth(labelWidth);
   var programRow = new HorizontalSizer;
   programRow.spacing = 6;
   programRow.add(programLabel);
   programRow.add(this.graxpertEdit, 100);
   programRow.add(this.graxpertButton);

   this.smoothingControl = new NumericControl(this);
   this.smoothingControl.label.text = "Smoothing:";
   this.smoothingControl.label.textAlignment = TextAlign_Left | TextAlign_VertCenter;
   this.smoothingControl.label.setFixedWidth(labelWidth + 6);
   this.smoothingControl.setRange(0, 1);
   this.smoothingControl.slider.setRange(0, 100);
   this.smoothingControl.setPrecision(2);
   this.smoothingControl.setValue(parseFloat(params.smoothing));
   this.smoothingControl.toolTip = "<p>Higher values follow only broad gradients, which is " +
      "safer for nebula. Lower values follow the background more closely.</p>";

   this.gpuCheck = new CheckBox(this);
   this.gpuCheck.text = "Use the graphics card (faster)";
   this.gpuCheck.checked = params.gpu == "true";
   this.gpuCheck.toolTip = "<p>Untick this if GraXpert fails.</p>";

   this.graxpertGroup.sizer.add(programRow);
   this.graxpertGroup.sizer.add(this.smoothingControl);
   this.graxpertGroup.sizer.add(this.gpuCheck);

   function methodChanged() {
      self.graxpertGroup.enabled = METHODS[self.methodCombo.currentItem].key == "graxpert";
   }
   methodChanged();

   function readControls(p) {
      p.inputDir = normPath(self.inputEdit.text);
      p.outputText = normPath(self.outputEdit.text);
      p.outputDir = p.outputText.length > 0 ? p.outputText
                                            : joinPath(p.inputDir, "gradient_removed");
      p.fileSet = FILE_SETS[self.fileSetCombo.currentItem].key;
      p.method = METHODS[self.methodCombo.currentItem].key;
      p.graxpert = normPath(self.graxpertEdit.text);
      p.smoothing = self.smoothingControl.value.toFixed(2);
      p.gpu = String(self.gpuCheck.checked);
      return p;
   }

   // New instance triangle
   this.newInstanceButton = new ToolButton(this);
   this.newInstanceButton.icon = this.scaledResource(":/process-interface/new-instance.png");
   this.newInstanceButton.setScaledFixedSize(24, 24);
   this.newInstanceButton.toolTip =
      "<p>Drag to the workspace to create an icon with these settings.</p>";
   this.newInstanceButton.onMousePress = function () {
      this.hasFocus = true;
      this.pushed = false;
      exportParameters(readControls({}));
      self.newInstance();
   };

   // Buttons
   this.okButton = new PushButton(this);
   this.okButton.text = "OK";
   this.okButton.icon = this.scaledResource(":/icons/ok.png");
   this.okButton.onClick = function () {
      var p = readControls({});
      var problem = "";
      if (p.inputDir.length == 0)
         problem = "Choose an input folder first.";
      else if (!File.directoryExists(p.inputDir))
         problem = "Input folder not found:\n" + p.inputDir;
      else if (collectPanels(p.inputDir, p.fileSet).length == 0)
         problem = "No matching files in the input folder.\n" +
                   "Check the folder, or change 'Files to use'.";
      else if (p.method == "graxpert" && !fileExists(p.graxpert))
         problem = p.graxpert.length == 0 ? "Choose the location of GraXpert first." :
                                            "GraXpert not found:\n" + p.graxpert;
      if (problem.length > 0) {
         (new MessageBox(problem, TITLE, StdIcon_Error, StdButton_Ok)).execute();
         return;
      }
      readControls(params);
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
   this.sizer.add(this.graxpertGroup);
   this.sizer.add(buttonSizer);

   this.windowTitle = TITLE;
   this.adjustToContents();
   this.setFixedHeight();
}

PanelGradientDialog.prototype = new Dialog;

// ---------------------------------------------------------------------------

function main() {
   var params = {
      inputDir: "",
      outputText: "",
      outputDir: "",
      fileSet: "crop",
      method: "strong",
      graxpert: "",
      smoothing: "0.50",
      gpu: "true"
   };
   loadSettings(params);
   importParameters(params); // settings stored in an icon take priority
   if (!fileExists(params.graxpert))
      params.graxpert = findGraXpert() || params.graxpert;

   var dialog = new PanelGradientDialog(params);
   if (!dialog.execute())
      return;

   saveSettings(params);
   var r = correctAll(params);
   var text = r.ok + " saved, " + r.skipped + " skipped, " + r.failed + " failed.";
   if (r.stopped)
      text = "Stopped early. " + text;
   if (r.unsolved > 0)
      text += "\n" + r.unsolved + " panel(s) are not plate-solved. Solve them before merging.";
   if (r.failed > 0)
      text += "\nSee the Process Console for the errors.";
   (new MessageBox(text + "\n\nOutput folder:\n" + params.outputDir, TITLE,
                   r.failed > 0 ? StdIcon_Warning : StdIcon_Information, StdButton_Ok)).execute();
}

main();
