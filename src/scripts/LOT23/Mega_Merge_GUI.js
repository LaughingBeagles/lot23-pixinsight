// ============================================================================
// LOT23 - Mega Merge GUI
// A PixInsight window for mmm.exe, the command line version of Mega Merge Mosaic.
//
// What it does
//   - Lists the plate-solved panels in a folder, grouped by filter.
//   - Shows a quick preview of the mosaic for each filter.
//   - Merges every filter at full size onto one shared frame, so the results line
//     up with each other, then opens them in PixInsight.
//   - Turns mosaics the right way up: mmm 1.7.0 writes them mirrored top to bottom.
//   - Never changes the panel files.
//
// Needs    mmm.exe, which is not included with this script.
// Menu     Script > LOT23 > Mega Merge GUI
// Source   https://github.com/LaughingBeagles/lot23-pixinsight
//
// Version history
//   1.1.0  2026-12-28  Choice of XISF or FITS, with the FITS types of XISF to FIT.
//   1.0.0  2026-12-28  First version. Tested with mmm 1.7.0.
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

#feature-id    MegaMergeGUI : LOT23 > Mega Merge GUI
#feature-icon  Mega_Merge_GUI.svg
#feature-info  A window for mmm.exe, the command line version of Mega Merge Mosaic. \
   Previews and merges a folder of plate-solved mosaic panels, one mosaic per filter.<br/>\
   <br/>\
   Copyright &copy; 2026 Pete Murdoch. Released under the MIT License.

#include <pjsr/Sizer.jsh>
#include <pjsr/FrameStyle.jsh>
#include <pjsr/StdButton.jsh>
#include <pjsr/StdIcon.jsh>
#include <pjsr/StdCursor.jsh>
#include <pjsr/TextAlign.jsh>
#include <pjsr/DataType.jsh>
#include <pjsr/UndoFlag.jsh>

#define TITLE        "Mega Merge GUI"
#define VERSION      "1.1.0"
#define SETTINGS_KEY "LOT23_MegaMergeGUI"

// ---------------------------------------------------------------------------
// Choices, in menu order. Keys of the option menus are the values mmm.exe expects.

var FILE_SETS = [
   { key: "gr",        label: "Gradient-removed panels (LOT23)",
     hint: "The files ending in _gr, made by LOT23 Panel Gradient Removal." },
   { key: "crop",      label: "WBPP masters, auto-cropped",
     hint: "The masterLight files ending in _autocrop." },
   { key: "cropDrizzle", label: "WBPP masters, drizzled and auto-cropped",
     hint: "The masterLight files ending in _drizzle_..._autocrop." },
   { key: "full",      label: "WBPP masters, not cropped",
     hint: "The plain masterLight files. Their ragged edges can show in the mosaic." },
   { key: "all",       label: "All XISF and FITS files",
     hint: "Every image in the folder. Untick any that are not panels." }
];

var SURFACES = [
   { key: "2",   label: "Curved (recommended)" },
   { key: "1",   label: "Tilt" },
   { key: "0",   label: "Level only" },
   { key: "off", label: "Off" }
];

var GAINS = [
   { key: "fit",   label: "Measure from overlaps (recommended)" },
   { key: "unity", label: "Same rig and exposure" }
];

var MODES = [
   { key: "pyramid", label: "Pyramid (recommended)" },
   { key: "twoband", label: "Two-band" },
   { key: "feather", label: "Simple feather" }
];

var FLATTENS = [
   { key: "off", label: "Off" },
   { key: "1",   label: "Tilt" },
   { key: "2",   label: "Curved" }
];

var WORKDATA = [
   { key: "disk",   label: "On disk" },
   { key: "memory", label: "In memory" },
   { key: "fly",    label: "None kept (slower)" }
];

// File types for the mosaics. The FITS types match LOT23 XISF to FIT.
var FILE_TYPES = [
   { key: "xisf",   label: "XISF",
     hint: "Recommended for PixInsight. Keeps full detail." },
   { key: "int16",  bits: 16, real: false, label: "FITS, 16-bit integer (NINA Style FIT)",
     hint: "Loses faint detail. Use only if a program cannot open the others." },
   { key: "int32",  bits: 32, real: false, label: "FITS, 32-bit integer",
     hint: "Rarely needed. Some programs cannot open it." },
   { key: "real32", bits: 32, real: true,  label: "FITS, 32-bit floating point",
     hint: "Best for other programs. Keeps full detail." },
   { key: "real64", bits: 64, real: true,  label: "FITS, 64-bit floating point",
     hint: "Rarely needed. Very large files, and some programs cannot open them." }
];

var TYPE_GUIDE =
   "<p><b>Which file type should I use?</b></p>" +
   "<p><b>Staying in PixInsight: XISF.</b></p>" +
   "<p><b>Another program: FITS, 32-bit floating point.</b><br/>" +
   "This is the type Mega Merge Mosaic makes, so nothing is lost.</p>" +
   "<p><b>Why not 16-bit?</b><br/>" +
   "Stacking many frames gives values between the whole numbers. 16-bit rounds them " +
   "off, which loses faint detail that shows when the image is stretched. Use it only " +
   "if a program cannot open floating point files.</p>" +
   "<p><b>Is 64-bit better?</b><br/>" +
   "No. It only makes a larger file.</p>" +
   "<p>Every type keeps the plate solution.</p>";

function indexOfKey(list, key) {
   for (var i = 0; i < list.length; ++i)
      if (list[i].key == key)
         return i;
   return 0;
}

// True if the file name (without extension) belongs to the chosen set
function inFileSet(name, setKey) {
   if (setKey == "all")
      return true;
   if (setKey == "gr" || /_gr$/i.test(name))
      return setKey == "gr" && /_gr$/i.test(name);
   if (!/^masterLight/i.test(name) || /_LDD_/i.test(name))
      return false;
   var cropped = /_autocrop$/i.test(name);
   var drizzled = /_drizzle_/i.test(name);
   if (setKey == "full")
      return !cropped && !drizzled;
   return cropped && drizzled == (setKey == "cropDrizzle");
}

// ---------------------------------------------------------------------------
// Path and file helpers

function normPath(p) {
   p = p.trim().replace(/\\/g, "/").replace(/\/+$/, "");
   if (/^[A-Za-z]:$/.test(p))
      p += "/";
   return p;
}

function joinPath(a, b) {
   return /\/$/.test(a) ? a + b : a + "/" + b;
}

// Removes characters that are not allowed in file names
function safeName(text) {
   return text.replace(/[\\\/:*?"<>|\x00-\x1f]/g, "_").trim().replace(/^[-.\s]+|[.\s]+$/g, "");
}

function safeId(text) {
   text = text.replace(/[^A-Za-z0-9_]/g, "_");
   return /^[0-9]/.test(text) ? "_" + text : text;
}

function listFolder(dir) {
   var list = [];
   var ff = new FileFind;
   if (ff.begin(joinPath(dir, "*"))) {
      do {
         if (ff.name != "." && ff.name != "..")
            list.push({ name: ff.name, isDirectory: ff.isDirectory });
      } while (ff.next());
   }
   ff.end();
   return list;
}

// A new, uniquely named working folder. removeWorkFolder() deletes nothing else.
var workFolders = {};

function makeWorkFolder(parent) {
   var base = joinPath(parent, "lot23_mmm_work_" + Date.now());
   var dir = base;
   for (var i = 1; File.directoryExists(dir); ++i)
      dir = base + "_" + i;
   File.createDirectory(dir, true);
   workFolders[dir] = true;
   return dir;
}

function removeWorkFolder(dir) {
   if (!workFolders[dir])
      return;
   function clear(d) {
      var items = listFolder(d);
      for (var i = 0; i < items.length; ++i) {
         var path = joinPath(d, items[i].name);
         if (items[i].isDirectory)
            clear(path);
         else
            File.remove(path);
      }
      File.removeDirectory(d);
   }
   try {
      if (File.directoryExists(dir))
         clear(dir);
      delete workFolders[dir];
   } catch (e) {
      console.warningln("<end><cbr>Could not delete the working folder " + dir + ": " + e.message);
   }
}

// ---------------------------------------------------------------------------
// Settings (remembers the last folders and options used)

var PARAM_KEYS = ["program", "inputDir", "outputText", "mosaicName", "fileSet", "surface", "gain",
                  "mode", "feather", "veto", "flatten", "workData", "fileType", "openResults"];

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

function message(text, icon, buttons) {
   if (buttons === undefined)
      return (new MessageBox(text, TITLE, icon, StdButton_Ok)).execute();
   return (new MessageBox(text, TITLE, icon, buttons[0], buttons[1])).execute();
}

// ---------------------------------------------------------------------------
// Running mmm.exe

function bytesToText(bytes) {
   try {
      return bytes.utf8ToString();
   } catch (e) {
      return String(bytes);
   }
}

// Runs mmm.exe and waits for it. onLine(text) gets each line of output, and
// shouldStop() is polled so that the user can stop the run.
function runProgram(program, args, onLine, shouldStop) {
   var P = new ExternalProcess;
   var pending = "";
   var lines = [];

   function take(text) {
      pending += text.replace(/\r/g, "");
      var parts = pending.split("\n");
      pending = parts.pop();
      for (var i = 0; i < parts.length; ++i)
         addLine(parts[i]);
   }
   function addLine(line) {
      line = line.replace(/\x1b\[[0-9;]*m/g, "");   // colour codes
      lines.push(line);
      if (onLine)
         onLine(line);
   }

   P.onStandardOutputDataAvailable = function () { take(bytesToText(P.stdout)); };
   P.onStandardErrorDataAvailable = function () { take(bytesToText(P.stderr)); };
   P.start(program, args);

   var started = Date.now();
   var stopped = false;
   while (P.isStarting || P.isRunning) {
      processEvents();
      if (!stopped && shouldStop && shouldStop()) {
         stopped = true;
         P.kill();
      }
      if (P.isStarting && Date.now() - started > 20000)
         throw new Error("mmm.exe did not start");
      msleep(20);
   }
   processEvents();
   if (pending.length > 0) {
      addLine(pending);
      pending = "";
   }
   if (lines.length == 0 && !stopped)
      throw new Error("mmm.exe did not run");
   return { code: P.exitCode, lines: lines, stopped: stopped };
}

// The useful part of a failed run's output
function errorText(lines) {
   for (var i = 0; i < lines.length; ++i)
      if (/^Error:/i.test(lines[i]))
         return lines.slice(i, i + 6).join("\n").trim();
   return lines.slice(-4).join("\n").trim();
}

// Problems mmm.exe reported without stopping
function warningLines(lines) {
   return lines.filter(function (s) {
      return /\bWARN\b|^\s*warning\b|\brefus/i.test(s);
   }).map(function (s) {
      return s.replace(/^\S+Z\s+WARN\s+\S+:\s*/, "").trim();
   });
}

// ---------------------------------------------------------------------------
// Panels

function collectPanels(dir, setKey) {
   return listFolder(dir).filter(function (f) {
      return !f.isDirectory && /\.(xisf|fits?|fts)$/i.test(f.name) &&
             inFileSet(File.extractName(f.name), setKey);
   }).map(function (f) {
      return joinPath(dir, f.name);
   }).sort();
}

// The FILTER keyword, or else the WBPP file name, decides the group
function readFilter(path) {
   var name = "";
   try {
      var f = new FileFormatInstance(new FileFormat(File.extractExtension(path), true, false));
      if (f.open(path, "verbosity 0")) {
         var keywords = f.keywords;
         for (var i = 0; i < keywords.length; ++i)
            if (keywords[i].name.trim().toUpperCase() == "FILTER")
               name = keywords[i].value.replace(/'/g, "").trim();
         f.close();
      }
   } catch (e) {
      console.warningln("<end><cbr>" + File.extractName(path) + ": " + e.message);
   }
   if (name.length == 0) {
      var m = /FILTER-([^_]+)/i.exec(File.extractName(path));
      if (m)
         name = m[1];
   }
   name = safeName(name);
   return name.length > 0 ? name : "No_filter";
}

// Asks mmm.exe for each panel's size and whether it is plate-solved
function readPanelInfo(program, panels) {
   if (panels.length == 0 || !File.exists(program))
      return;
   var blocks = [];
   var run = runProgram(program, ["--no-banner", "info"].concat(panels.map(function (p) { return p.path; })));
   for (var i = 0; i < run.lines.length; ++i)
      if (/^\S/.test(run.lines[i]))
         blocks.push("");
      else if (blocks.length > 0)
         blocks[blocks.length - 1] += run.lines[i] + "\n";
   if (run.code != 0 || blocks.length != panels.length)
      return;
   for (var j = 0; j < panels.length; ++j) {
      var size = /geometry:\s*(\d+)x(\d+)/.exec(blocks[j]);
      if (size)
         panels[j].size = size[1] + " x " + size[2];
      var wcs = /^\s*wcs:\s*(.*)$/m.exec(blocks[j]);
      if (wcs)
         panels[j].solved = /^none/.test(wcs[1]) ? "no" : "yes";
   }
}

// ---------------------------------------------------------------------------
// Merging

function batchArguments(p, groups, outDir, preview) {
   var args = ["--no-banner", "batch"];
   for (var i = 0; i < groups.length; ++i)
      args = args.concat(["--group", groups[i].name], groups[i].files);
   args.push("--output", outDir,
             "--surface", p.surface,
             "--gain", p.gain,
             "--mode", p.mode,
             "--feather", p.feather,
             "--defect-veto", p.veto == "true" ? "on" : "off",
             "--flatten", p.flatten);
   if (preview)
      args.push("--downsample", "8", "--png");
   if (preview || p.workData == "fly")
      args.push("--on-the-fly");
   else if (p.workData == "memory")
      args.push("--in-memory");
   return args;
}

// True if the image shows a mirror image of the sky
function isMirrored(window) {
   if (!window.hasAstrometricSolution)
      return false;
   var image = window.mainView.image;
   var x = image.width / 2, y = image.height / 2, d = 50;
   var c = window.imageToCelestial(new Point(x, y));
   var r = window.imageToCelestial(new Point(x + d, y));
   var b = window.imageToCelestial(new Point(x, y + d));
   function dRA(q) {
      var a = q.x - c.x;
      return a > 180 ? a - 360 : a < -180 ? a + 360 : a;
   }
   // With north up and east left, both terms of this product are negative
   return dRA(r) * (b.y - c.y) - dRA(b) * (r.y - c.y) < 0;
}

function openMosaic(path) {
   var windows = ImageWindow.open(path);
   if (windows.length == 0)
      throw new Error("could not open " + path);
   return windows[0];
}

function flipVertically(window) {
   var P = new FastRotation;
   P.mode = FastRotation.prototype.VerticalMirror;
   P.noGUIMessages = true;
   if (!P.executeOn(window.mainView, false))
      throw new Error("could not turn the mosaic the right way up");
   if (!window.hasAstrometricSolution)
      throw new Error("the plate solution was lost while turning the mosaic the right way up");
}

// Runs one batch of groups, logging to the console. onStatus(text) gets progress.
function runBatch(p, groups, outDir, preview, onStatus, shouldStop) {
   var group = "";
   var run = runProgram(p.program, batchArguments(p, groups, outDir, preview), function (line) {
      console.writeln("<end><cbr>" + line.replace(/</g, "&lt;"));
      var m;
      if ((m = /^== group (.+): (analyze|blend)/.exec(line)) != null) {
         group = m[1];
         onStatus(group + ": " + (m[2] == "blend" ? "blending" : "lining up panels"));
      } else if ((m = /aligned panel (\d+)\/(\d+)/.exec(line)) != null)
         onStatus(group + ": lined up panel " + m[1] + " of " + m[2]);
   }, shouldStop);
   if (!run.stopped && run.code != 0)
      throw new Error(errorText(run.lines));
   return run;
}

// Preview files have no plate solution, so this makes a small full-size sample from
// one panel to see which way up mmm.exe writes its images.
function writesMirrored(p, file, dir) {
   var args = ["--no-banner", "merge", file, "--output", joinPath(dir, "sample.fits"),
               "--on-the-fly", "--roi", "0,0,256,256"];
   var run = runProgram(p.program, args);
   if (run.code != 0)
      throw new Error(errorText(run.lines));
   var window = openMosaic(joinPath(dir, "sample.fits"));
   try {
      return isMirrored(window);
   } finally {
      window.forceClose();
   }
}

// Returns { stopped, bitmaps: [{ name, bitmap }], warnings }
function makePreview(p, groups, onStatus, shouldStop) {
   var dir = makeWorkFolder(normPath(File.systemTempDirectory));
   try {
      var run = runBatch(p, groups, dir, true, onStatus, shouldStop);
      var result = { stopped: run.stopped, bitmaps: [], warnings: warningLines(run.lines) };
      if (run.stopped)
         return result;
      var mirrored = writesMirrored(p, groups[0].files[0], dir);
      for (var i = 0; i < groups.length; ++i) {
         var bitmap = new Bitmap(joinPath(dir, groups[i].name + ".png"));
         if (mirrored)
            bitmap = bitmap.mirroredVertically();
         result.bitmaps.push({ name: groups[i].name, bitmap: bitmap });
      }
      return result;
   } finally {
      removeWorkFolder(dir);
   }
}

function mosaicPath(p, group) {
   return joinPath(p.outputDir, p.mosaicName + "_" + group.name +
                   (p.fileType == "xisf" ? ".xisf" : ".fits"));
}

// Reads the plate solution entries from the header of a FITS file made by mmm.exe
function readSolutionCards(path) {
   var cards = [];
   var f = File.openFileForReading(path);
   try {
      for (var ended = false; !ended && f.position + 2880 <= f.size;) {
         var block = String(f.read(DataType_ByteArray, 2880));
         for (var i = 0; i < 2880 && !ended; i += 80) {
            var card = block.substring(i, i + 80);
            var m = /^((?:CTYPE|CRVAL|CRPIX|CUNIT)[12]|CD[12]_[12]|RADESYS) *= *('[^']*'|[^\/ ]+)/.exec(card);
            if (m)
               cards.push({ name: m[1], value: m[2] });
            ended = /^END *$/.test(card);
         }
      }
   } finally {
      f.close();
   }
   return cards;
}

// Changes the entries to suit an image that has been mirrored top to bottom
function flipSolutionCards(cards, height) {
   for (var i = 0; i < cards.length; ++i) {
      var c = cards[i];
      if (c.name == "CRPIX2")
         c.value = String(height + 1 - parseFloat(c.value));
      else if (c.name == "CD1_2" || c.name == "CD2_2")
         c.value = String(-parseFloat(c.value));
   }
}

// Saves a window as FITS in the chosen type, on a converted copy if the type
// differs. PixInsight leaves the plate solution out of FITS files, so it is put
// back as header entries, which other programs can read too.
function saveFits(window, path, type, cards) {
   var names = {};
   for (var i = 0; i < cards.length; ++i)
      names[cards[i].name] = true;
   if (!names.CRVAL1 || !names.CRPIX2 || !names.CD2_2)
      throw new Error("mmm.exe did not write a plate solution");
   var target = window;
   try {
      if (window.bitsPerSample != type.bits || window.isFloatSample != type.real) {
         var image = window.mainView.image;
         target = new ImageWindow(image.width, image.height, image.numberOfChannels,
                                  type.bits, type.real, image.isColor, "fit_copy");
         target.mainView.beginProcess(UndoFlag_NoSwapFile);
         target.mainView.image.apply(image);
         target.mainView.endProcess();
      }
      target.keywords = window.keywords.filter(function (k) {
         return !names[k.name.trim()];
      }).concat(cards.map(function (c) {
         return new FITSKeyword(c.name, c.value, "");
      }));
      if (!target.saveAs(path, false, false, false, false))
         throw new Error("save failed: " + path);
   } finally {
      if (target !== window)
         target.forceClose();
   }
}

// Merges into a working folder first, so that a failed or stopped run leaves any
// earlier mosaics alone. Returns { stopped, saved: [paths], warnings }
function mergeAll(p, groups, onStatus, shouldStop) {
   var dir = makeWorkFolder(p.outputDir);
   try {
      var run = runBatch(p, groups, dir, false, onStatus, shouldStop);
      var result = { stopped: run.stopped, saved: [], warnings: warningLines(run.lines) };
      if (run.stopped)
         return result;
      for (var i = 0; i < groups.length; ++i) {
         if (shouldStop()) {
            result.stopped = true;
            return result;
         }
         var dst = mosaicPath(p, groups[i]);
         onStatus(groups[i].name + ": saving");
         processEvents();
         var src = joinPath(dir, groups[i].name + ".fits");
         var type = FILE_TYPES[indexOfKey(FILE_TYPES, p.fileType)];
         var window = openMosaic(src);
         var keep = false;
         try {
            var mirrored = isMirrored(window);
            if (mirrored)
               flipVertically(window);
            if (type.key == "xisf") {
               if (!window.saveAs(dst, false, false, false, false))
                  throw new Error("save failed: " + dst);
            } else {
               var cards = readSolutionCards(src);
               if (mirrored)
                  flipSolutionCards(cards, window.mainView.image.height);
               saveFits(window, dst, type, cards);
               // Show, and check, the file as it was saved
               window.forceClose();
               window = openMosaic(dst);
               if (!window.hasAstrometricSolution)
                  throw new Error("the plate solution is missing from " + dst);
            }
            window.mainView.id = safeId(File.extractName(dst));
            keep = p.openResults == "true";
         } finally {
            if (!keep)
               window.forceClose();
         }
         if (keep)
            window.show();
         console.writeln("<end><cbr>Saved " + dst);
         result.saved.push(dst);
      }
      return result;
   } finally {
      removeWorkFolder(dir);
   }
}

// ---------------------------------------------------------------------------
// Dialog

function MegaMergeDialog(params) {
   this.__base__ = Dialog;
   this.__base__();

   var self = this;
   var emWidth = this.font.width("M");
   var panels = [];              // { path, filter, size, solved, node }
   var previews = [];            // { name, bitmap }
   var scaledPreview = null;
   var busy = false;
   var stopRequested = false;

   this.userResizable = true;

   // Help / about box
   this.helpLabel = new Label(this);
   this.helpLabel.frameStyle = FrameStyle_Box;
   this.helpLabel.margin = 6;
   this.helpLabel.wordWrapping = true;
   this.helpLabel.useRichText = true;
   this.helpLabel.text =
      "<p><b>LOT23 - " + TITLE + " " + VERSION + "</b>: merges plate-solved panels with " +
      "Mega Merge Mosaic (mmm.exe), one mosaic per filter.</p>" +
      "<p><b>1.</b> Choose the folder that holds your panels, and untick any you do not want. " +
      "<b>2.</b> Press <b>Preview</b> to check the result. " +
      "<b>3.</b> Press <b>Merge</b> to make the full-size mosaics.</p>" +
      "<p>The panel files are not changed. Hold the mouse over an option to see what it does. " +
      "Copyright &copy; 2026 Pete Murdoch. MIT License.</p>";

   // Builders
   function group(title) {
      var g = new GroupBox(self);
      g.title = title;
      g.sizer = new VerticalSizer;
      g.sizer.margin = 6;
      g.sizer.spacing = 6;
      return g;
   }
   var labelWidth = this.font.width("Match brightness:M");
   function addRow(sizer, caption, controls, toolTip) {
      var label = new Label(self);
      label.text = caption;
      label.textAlignment = TextAlign_Right | TextAlign_VertCenter;
      label.setFixedWidth(labelWidth);
      label.toolTip = toolTip;
      var row = new HorizontalSizer;
      row.spacing = 6;
      row.add(label);
      for (var i = 0; i < controls.length; ++i) {
         controls[i].toolTip = controls[i].toolTip || toolTip;
         row.add(controls[i], controls[i] instanceof Edit ? 100 : 0);
      }
      if (!(controls[0] instanceof Edit))
         row.addStretch();
      sizer.add(row);
   }
   function menu(list, key, onChange) {
      var combo = new ComboBox(self);
      for (var i = 0; i < list.length; ++i)
         combo.addItem(list[i].label);
      combo.currentItem = indexOfKey(list, key);
      combo.onItemSelected = function () { onChange(); };
      return combo;
   }
   function browseButton(toolTip, onClick) {
      var button = new ToolButton(self);
      button.icon = self.scaledResource(":/icons/select-file.png");
      button.setScaledFixedSize(20, 20);
      button.toolTip = "<p>" + toolTip + "</p>";
      button.onClick = onClick;
      return button;
   }
   function folderButton(what, edit, onChange) {
      return browseButton("Select the " + what + ".", function () {
         var gdd = new GetDirectoryDialog;
         gdd.caption = "Select the " + what;
         if (edit.text.trim().length > 0)
            gdd.initialPath = normPath(edit.text);
         if (gdd.execute()) {
            edit.text = normPath(gdd.directory);
            if (onChange)
               onChange();
         }
      });
   }
   function settingsChanged() {
      self.vetoCheck.enabled = MODES[self.modeCombo.currentItem].key == "twoband";
      if (previews.length > 0)
         self.previewNote.text = "Settings or panels have changed. Press Preview to update.";
   }

   // Panels
   this.panelsGroup = group("Panels");

   this.inputEdit = new Edit(this);
   this.inputEdit.text = params.inputDir;
   this.inputEdit.onEditCompleted = function () {
      if (normPath(this.text) != shownFolder)
         folderChanged();
   };
   addRow(this.panelsGroup.sizer, "Folder:",
          [this.inputEdit, folderButton("panels folder", this.inputEdit, folderChanged)],
          "<p>The folder that holds the stacked, plate-solved panels for all filters.</p>");

   this.fileSetCombo = menu(FILE_SETS, params.fileSet, function () { loadPanels(); });
   var setTip = "<p>Which files in the folder to use.</p>";
   for (var s = 0; s < FILE_SETS.length; ++s)
      setTip += "<p><b>" + FILE_SETS[s].label + "</b>: " + FILE_SETS[s].hint + "</p>";
   addRow(this.panelsGroup.sizer, "Files to use:", [this.fileSetCombo], setTip);

   this.tree = new TreeBox(this);
   this.tree.numberOfColumns = 3;
   this.tree.setHeaderText(0, "Panel");
   this.tree.setHeaderText(1, "Size");
   this.tree.setHeaderText(2, "Solved");
   this.tree.alternateRowColor = true;
   this.tree.setMinSize(58 * emWidth, 14 * this.font.lineSpacing);
   this.tree.toolTip = "<p>Each filter becomes one mosaic. Untick a panel, or a whole filter, " +
                       "to leave it out.</p>";
   var updatingTree = false;
   this.tree.onNodeUpdated = function (node, column) {
      if (updatingTree || column != 0)
         return;
      updatingTree = true;
      for (var i = 0; i < node.numberOfChildren; ++i)      // a filter: tick all its panels
         node.child(i).checked = node.checked;
      if (node.parent) {                                   // a panel: update its filter
         var any = false;
         for (var j = 0; j < node.parent.numberOfChildren; ++j)
            any = any || node.parent.child(j).checked;
         node.parent.checked = any;
      }
      updatingTree = false;
      settingsChanged();
   };
   this.panelsGroup.sizer.add(this.tree, 100);

   // Output
   this.outputGroup = group("Output");

   this.outputEdit = new Edit(this);
   this.outputEdit.text = params.outputText;
   addRow(this.outputGroup.sizer, "Folder:",
          [this.outputEdit, folderButton("output folder", this.outputEdit)],
          "<p>Where to save the mosaics. Leave blank to use a 'mosaic' sub-folder inside the " +
          "panels folder.</p>");

   this.nameEdit = new Edit(this);
   this.nameEdit.text = params.mosaicName;
   addRow(this.outputGroup.sizer, "Name:", [this.nameEdit],
          "<p>The start of the file names. The filter is added to it, for example " +
          "Rosette_Ha.</p>");

   this.typeCombo = menu(FILE_TYPES, params.fileType, function () {
      self.typeHint.text = FILE_TYPES[self.typeCombo.currentItem].hint;
   });
   this.typeHelpButton = new PushButton(this);
   this.typeHelpButton.text = "Which type?";
   this.typeHelpButton.toolTip = "<p>Explains the file types in plain terms.</p>";
   this.typeHelpButton.onClick = function () {
      message(TYPE_GUIDE, StdIcon_Information);
   };
   this.typeHint = new Label(this);
   this.typeHint.text = FILE_TYPES[this.typeCombo.currentItem].hint;
   addRow(this.outputGroup.sizer, "Save as:", [this.typeCombo, this.typeHelpButton],
          "<p>The file type for the mosaics. Press <b>Which type?</b> for help choosing.</p>");
   addRow(this.outputGroup.sizer, "", [this.typeHint], "");

   this.openCheck = new CheckBox(this);
   this.openCheck.text = "Open the mosaics in PixInsight when done";
   this.openCheck.checked = params.openResults == "true";
   addRow(this.outputGroup.sizer, "", [this.openCheck], "");

   // Options
   this.optionsGroup = group("Options");

   this.surfaceCombo = menu(SURFACES, params.surface, settingsChanged);
   addRow(this.optionsGroup.sizer, "Match background:", [this.surfaceCombo],
          "<p>How far each panel's background may be bent so that it meets its neighbours. " +
          "Curved is the program's normal setting.</p>");

   this.gainCombo = menu(GAINS, params.gain, settingsChanged);
   addRow(this.optionsGroup.sizer, "Match brightness:", [this.gainCombo],
          "<p>Normally each panel's brightness scale is measured where panels overlap. If every " +
          "panel came from the same equipment and exposure, you can choose to match background " +
          "levels only.</p>");

   this.modeCombo = menu(MODES, params.mode, settingsChanged);
   this.vetoCheck = new CheckBox(this);
   this.vetoCheck.text = "Remove trails";
   this.vetoCheck.checked = params.veto == "true";
   this.vetoCheck.onCheck = settingsChanged;
   this.vetoCheck.toolTip = "<p>Removes cosmic rays and satellite trails that are in only one of " +
                            "two overlapping panels. Two-band blending only.</p>";
   addRow(this.optionsGroup.sizer, "Blending:", [this.modeCombo, this.vetoCheck],
          "<p>How panels are joined. Pyramid and Two-band both route the seams around stars. " +
          "Simple feather only fades one panel into the next.</p>");

   this.featherSpin = new SpinBox(this);
   this.featherSpin.setRange(16, 2048);
   this.featherSpin.stepSize = 16;
   this.featherSpin.value = parseInt(params.feather, 10) || 256;
   this.featherSpin.onValueUpdated = settingsChanged;
   addRow(this.optionsGroup.sizer, "Feather (pixels):", [this.featherSpin],
          "<p>The width of the fade between panels. The program's normal setting is 256.</p>");

   this.flattenCombo = menu(FLATTENS, params.flatten, settingsChanged);
   addRow(this.optionsGroup.sizer, "Flatten mosaic:", [this.flattenCombo],
          "<p>Removes a gradient from the finished mosaic. It can also remove faint nebula, so " +
          "compare previews with it on and off.</p>");

   this.workCombo = menu(WORKDATA, params.workData, function () {});
   addRow(this.optionsGroup.sizer, "Working files:", [this.workCombo],
          "<p>Where temporary data goes during a merge. In memory needs the most RAM. " +
          "The result is the same.</p>");

   this.programEdit = new Edit(this);
   this.programEdit.text = params.program;
   this.programEdit.onEditCompleted = function () {
      if (normPath(this.text) != shownProgram)
         loadPanels();
   };
   addRow(this.optionsGroup.sizer, "Program:",
          [this.programEdit, browseButton("Select mmm.exe.", function () {
             var ofd = new OpenFileDialog;
             ofd.caption = "Select mmm.exe";
             ofd.multipleSelections = false;
             ofd.filters = [["Mega Merge Mosaic command line program", "*.exe"]];
             if (self.programEdit.text.trim().length > 0)
                ofd.initialPath = normPath(self.programEdit.text);
             if (ofd.execute()) {
                self.programEdit.text = normPath(ofd.fileName);
                loadPanels();
             }
          })],
          "<p>The location of mmm.exe, the command line version. This is not the same file as " +
          "mega-merge-mosaic-lite.exe.</p>");

   // Preview
   this.previewGroup = group("Preview");
   this.previewCombo = new ComboBox(this);
   this.previewCombo.minWidth = 14 * emWidth;
   this.previewCombo.toolTip = "<p>The filter to show.</p>";
   this.previewCombo.onItemSelected = function () {
      scaledPreview = null;
      self.previewArea.update();
   };
   this.previewNote = new Label(this);
   this.previewNote.text = "Press Preview to see the mosaic here.";
   var previewRow = new HorizontalSizer;
   previewRow.spacing = 8;
   previewRow.add(this.previewCombo);
   previewRow.add(this.previewNote, 100);

   this.previewArea = new Control(this);
   this.previewArea.backgroundColor = 0xff202020;
   this.previewArea.setMinSize(60 * emWidth, 24 * emWidth);
   this.previewArea.onResize = function () { scaledPreview = null; };
   this.previewArea.onPaint = function () {
      var g = new Graphics(this);
      try {
         g.fillRect(this.boundsRect, new Brush(0xff202020));
         var item = previews[self.previewCombo.currentItem];
         if (item) {
            var b = item.bitmap;
            var k = Math.min(this.width / b.width, this.height / b.height, 2);
            if (!scaledPreview)
               scaledPreview = b.scaledTo(Math.max(1, Math.round(b.width * k)),
                                          Math.max(1, Math.round(b.height * k)));
            g.drawBitmap(Math.round((this.width - scaledPreview.width) / 2),
                         Math.round((this.height - scaledPreview.height) / 2), scaledPreview);
         }
      } finally {
         g.end();
      }
   };
   this.previewGroup.sizer.add(previewRow);
   this.previewGroup.sizer.add(this.previewArea, 100);

   // Loading panels
   var shownFolder = null, shownProgram = null;

   // Switches to a set that has files in it if the current one has none
   function folderChanged() {
      var dir = normPath(self.inputEdit.text);
      if (dir.length > 0 && File.directoryExists(dir) &&
          collectPanels(dir, FILE_SETS[self.fileSetCombo.currentItem].key).length == 0)
         for (var i = 0; i < FILE_SETS.length; ++i)
            if (collectPanels(dir, FILE_SETS[i].key).length > 0) {
               self.fileSetCombo.currentItem = i;
               break;
            }
      loadPanels();
   }

   function loadPanels() {
      shownFolder = normPath(self.inputEdit.text);
      shownProgram = normPath(self.programEdit.text);
      panels = [];
      if (shownFolder.length > 0 && File.directoryExists(shownFolder))
         panels = collectPanels(shownFolder, FILE_SETS[self.fileSetCombo.currentItem].key)
            .map(function (path) {
               return { path: path, filter: readFilter(path), size: "", solved: "" };
            });
      try {
         readPanelInfo(shownProgram, panels);
      } catch (e) {
         console.warningln("<end><cbr>" + e.message);
      }

      updatingTree = true;
      self.tree.clear();
      var nodes = {};
      for (var i = 0; i < panels.length; ++i) {
         var p = panels[i];
         var parent = nodes["f_" + p.filter];
         if (!parent) {
            parent = nodes["f_" + p.filter] = new TreeBoxNode(self.tree);
            parent.setText(0, p.filter);
            parent.checkable = true;
            parent.checked = true;
            parent.expanded = true;
         }
         p.node = new TreeBoxNode(parent);
         p.node.setText(0, shortName(p.path));
         p.node.setToolTip(0, File.extractNameAndExtension(p.path));
         p.node.setText(1, p.size);
         p.node.setText(2, p.solved);
         p.node.checkable = true;
         p.node.checked = p.solved != "no";
         if (p.solved == "no")
            p.node.setTextColor(2, 0xffd03030);
      }
      for (var k in nodes) {
         var any = false;
         for (var c = 0; c < nodes[k].numberOfChildren; ++c)
            any = any || nodes[k].child(c).checked;
         nodes[k].checked = any;
      }
      self.tree.setColumnWidth(0, 36 * emWidth);
      updatingTree = false;
      settingsChanged();

      var unsolved = panels.filter(function (p) { return p.solved == "no"; }).length;
      setStatus(shownFolder.length == 0 ? "Choose the panels folder to begin." :
                panels.length == 0 ? "No matching files in that folder." :
                unsolved > 0 ? unsolved + " panel(s) are not plate-solved, so they are unticked." :
                panels.length + " panel(s) found.");
   }

   // WBPP names are long and differ only near the end
   function shortName(path) {
      var name = File.extractName(path);
      var m = /PANEL-?([^_]+)/i.exec(name);
      return /^masterLight/i.test(name) && m ? "Panel " + m[1] + "  (..." + name.slice(-26) + ")" : name;
   }

   // The ticked panels, by filter: [{ name, files }]
   function tickedGroups() {
      var list = [], byName = {};
      for (var i = 0; i < panels.length; ++i) {
         if (!panels[i].node.checked)
            continue;
         var name = panels[i].filter;
         if (!byName["f_" + name]) {
            byName["f_" + name] = { name: name, files: [] };
            list.push(byName["f_" + name]);
         }
         byName["f_" + name].files.push(panels[i].path);
      }
      return list;
   }

   function readControls(p) {
      p.program = normPath(self.programEdit.text);
      p.inputDir = normPath(self.inputEdit.text);
      p.outputText = normPath(self.outputEdit.text);
      p.outputDir = p.outputText.length > 0 ? p.outputText : joinPath(p.inputDir, "mosaic");
      p.mosaicName = safeName(self.nameEdit.text);
      p.fileSet = FILE_SETS[self.fileSetCombo.currentItem].key;
      p.surface = SURFACES[self.surfaceCombo.currentItem].key;
      p.gain = GAINS[self.gainCombo.currentItem].key;
      p.mode = MODES[self.modeCombo.currentItem].key;
      p.feather = String(self.featherSpin.value);
      p.veto = String(self.vetoCheck.checked);
      p.flatten = FLATTENS[self.flattenCombo.currentItem].key;
      p.workData = WORKDATA[self.workCombo.currentItem].key;
      p.fileType = FILE_TYPES[self.typeCombo.currentItem].key;
      p.openResults = String(self.openCheck.checked);
      return p;
   }

   function findProblem(p, groups) {
      if (p.program.length == 0)
         return "Choose the location of mmm.exe first (Program, under Options).";
      if (!File.exists(p.program))
         return "Program not found:\n" + p.program;
      if (/lite[^\/]*$/i.test(p.program))
         return "That is the Lite program, which cannot be run by this script.\nChoose mmm.exe instead.";
      if (p.inputDir.length == 0)
         return "Choose the panels folder first.";
      if (!File.directoryExists(p.inputDir))
         return "Panels folder not found:\n" + p.inputDir;
      if (groups.length == 0)
         return "No panels are ticked.\nCheck the folder, or change 'Files to use'.";
      for (var i = 0; i < panels.length; ++i)
         if (panels[i].node.checked && panels[i].solved == "no")
            return "This panel is not plate-solved. Solve it or untick it:\n" +
                   File.extractNameAndExtension(panels[i].path);
      if (batchArguments(p, groups, p.outputDir, false).join('" "').length > 30000)
         return "Too many panels for one run. Untick some filters and merge them separately.";
      return "";
   }

   // Status line and running
   this.statusLabel = new Label(this);

   function setStatus(text) {
      self.statusLabel.text = text;
   }
   function shouldStop() {
      return stopRequested;
   }
   function setBusy(on) {
      busy = on;
      stopRequested = false;
      var controls = [self.panelsGroup, self.outputGroup, self.optionsGroup, self.previewCombo,
                      self.previewButton, self.mergeButton, self.newInstanceButton];
      for (var i = 0; i < controls.length; ++i)
         controls[i].enabled = !on;
      self.closeButton.text = on ? "Stop" : "Close";
      self.cursor = new Cursor(on ? StdCursor_Wait : StdCursor_Arrow);
   }
   function warningText(warnings) {
      return warnings.length == 0 ? "" :
         "\n\nMega Merge Mosaic reported:\n" + warnings.slice(0, 5).join("\n") +
         (warnings.length > 5 ? "\n(more in the Process Console)" : "");
   }
   // Checks the controls, then does work(p, groups) with the dialog locked
   function start(heading, work, check) {
      if (busy)
         return;
      if (normPath(self.inputEdit.text) != shownFolder)
         folderChanged();
      var p = readControls({});
      var groups = tickedGroups();
      var problem = findProblem(p, groups) || (check ? check(p) : "");
      if (problem.length > 0) {
         message(problem, StdIcon_Error);
         return;
      }
      if (check && !confirmOverwrite(p, groups))
         return;
      setBusy(true);
      console.writeln("<end><cbr><b>" + TITLE + " " + VERSION + "</b>: " + heading);
      try {
         setStatus("Starting...");
         work(p, groups);
      } catch (e) {
         setStatus("Failed.");
         console.criticalln("<end><cbr>Error: " + e.message);
         message("Mega Merge Mosaic could not finish:\n\n" + e.message, StdIcon_Error);
      } finally {
         setBusy(false);
      }
   }
   function confirmOverwrite(p, groups) {
      var old = groups.map(function (g) { return mosaicPath(p, g); })
                      .filter(function (path) { return File.exists(path); });
      return old.length == 0 ||
             message("These mosaics already exist. Replace them?\n\n" + old.join("\n"),
                     StdIcon_Question, [StdButton_Yes, StdButton_No]) == StdButton_Yes;
   }

   this.previewButton = new PushButton(this);
   this.previewButton.text = "Preview";
   this.previewButton.icon = this.scaledResource(":/icons/picture.png");
   this.previewButton.toolTip = "<p>Makes a small, stretched version of each mosaic. Nothing is saved.</p>";
   this.previewButton.onClick = function () {
      start("preview", function (p, groups) {
         var r = makePreview(p, groups, setStatus, shouldStop);
         if (r.stopped) {
            setStatus("Stopped.");
            return;
         }
         var shown = previews.length > 0 ? previews[self.previewCombo.currentItem].name : "";
         previews = r.bitmaps;
         scaledPreview = null;
         self.previewCombo.clear();
         for (var i = 0; i < previews.length; ++i) {
            self.previewCombo.addItem(previews[i].name);
            if (previews[i].name == shown)
               self.previewCombo.currentItem = i;
         }
         self.previewNote.text = "1/8 size, stretched for display only.";
         self.previewArea.update();
         setStatus("Preview ready.");
         if (r.warnings.length > 0)
            message("Preview ready." + warningText(r.warnings), StdIcon_Warning);
      });
   };

   this.mergeButton = new PushButton(this);
   this.mergeButton.text = "Merge";
   this.mergeButton.icon = this.scaledResource(":/icons/ok.png");
   this.mergeButton.toolTip = "<p>Makes and saves the full-size mosaics.</p>";
   this.mergeButton.onClick = function () {
      start("merge", function (p, groups) {
         if (!File.directoryExists(p.outputDir))
            File.createDirectory(p.outputDir, true);
         var r = mergeAll(p, groups, setStatus, shouldStop);
         var text = r.saved.length + " mosaic(s) saved.";
         if (r.stopped)
            text = "Stopped. " + text;
         setStatus(text);
         message(text + "\n\nOutput folder:\n" + p.outputDir + warningText(r.warnings),
                 r.warnings.length > 0 ? StdIcon_Warning : StdIcon_Information);
      }, function (p) {
         return p.mosaicName.length == 0 ? "Type a name for the mosaics first." : "";
      });
   };

   this.closeButton = new PushButton(this);
   this.closeButton.text = "Close";
   this.closeButton.icon = this.scaledResource(":/icons/cancel.png");
   this.closeButton.onClick = function () {
      if (busy) {
         stopRequested = true;
         setStatus("Stopping...");
      } else
         self.ok();
   };
   // Closing the window or pressing Escape during a run also stops it
   this.onHide = function () {
      stopRequested = true;
   };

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

   var buttonSizer = new HorizontalSizer;
   buttonSizer.spacing = 6;
   buttonSizer.add(this.newInstanceButton);
   buttonSizer.add(this.statusLabel, 100);
   buttonSizer.add(this.previewButton);
   buttonSizer.add(this.mergeButton);
   buttonSizer.add(this.closeButton);

   // Layout
   var left = new VerticalSizer;
   left.spacing = 8;
   left.add(this.panelsGroup, 100);
   left.add(this.outputGroup);
   left.add(this.optionsGroup);
   var columns = new HorizontalSizer;
   columns.spacing = 8;
   columns.add(left);
   columns.add(this.previewGroup, 100);

   this.sizer = new VerticalSizer;
   this.sizer.margin = 8;
   this.sizer.spacing = 8;
   this.sizer.add(this.helpLabel);
   this.sizer.add(columns, 100);
   this.sizer.add(buttonSizer);

   this.readControls = readControls;
   this.windowTitle = TITLE;
   loadPanels();
   this.adjustToContents();
}

MegaMergeDialog.prototype = new Dialog;

// ---------------------------------------------------------------------------

function defaultParameters() {
   return {
      program: "",
      inputDir: "",
      outputText: "",
      mosaicName: "Mosaic",
      fileSet: "gr",
      surface: "2",
      gain: "fit",
      mode: "pyramid",
      feather: "256",
      veto: "true",
      flatten: "off",
      workData: "disk",
      fileType: "xisf",
      openResults: "true"
   };
}

function main() {
   var params = defaultParameters();
   loadSettings(params);
   importParameters(params); // settings stored in an icon take priority

   var dialog = new MegaMergeDialog(params);
   dialog.execute();
   saveSettings(dialog.readControls(params));
}

main();
