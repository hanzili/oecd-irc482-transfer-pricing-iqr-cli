#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {
  TP_PRESETS,
  VALID_ALLOCATION_KEYS,
  VALID_PLIS,
  computeTransferPricingStudy,
  getPresetById,
  normalizeStudyInput,
} from "../src/engine.mjs";
import {
  formatFullReportMarkdown,
  formatIqrCsv,
  formatIqrMarkdown,
  formatMgmtFeeCsv,
  formatMgmtFeeMarkdown,
  formatThresholdsCsv,
  formatThresholdsMarkdown,
} from "../src/formatters.mjs";

const VERSION = "1.0.0";

function printHelp() {
  console.log(`transferprice v${VERSION}
Zero-dependency, 100% offline Node.js CLI for IRC §482 & OECD Transfer Pricing:
exact Treas. Reg. §1.482-1(e)(2)(iii)(C) Interquartile Range (IQR) quartiles
(Q1/Median/Q3) across NCP, OM, Berry Ratio & RPM PLIs, automatic IRC §482
Median True-Up, IRC §6662(e) 20% / §6662(h) 40% penalty risk detector, OECD
Pillar One Amount B scoping, Chapter VII / IRS SCM Management Fee Pool
allocator with balanced $0.00 eliminating JEs, and 22-jurisdiction CbCR /
Form 5472 / Form 5471 threshold matrix with EUR/USD FX cliff detection.

USAGE:
  transferprice --demo [options]
  transferprice --input <file.json> [options]
  transferprice [command] [file.json] [options]

COMMANDS (optional; defaults to full report):
  report [file.json]      Full IQR + Management Fees & JEs + 22-Jurisdiction Matrix
  iqr [file.json]         Treas. Reg. §1.482-1(e) IQR, Median True-Up, §6662 & Amount B
  mgmt-fee [file.json]    OECD Ch. VII / IRS SCM Management Fee Pool & 3 balanced $0.00 JEs
  thresholds [file.json]  22-Jurisdiction CbCR (€750M / $850M FX cliff), Form 5472 & 5471
  sample                  Output a built-in synthetic preset JSON for quickstarts

INPUT & OVERRIDE OPTIONS:
  --demo                  Run the built-in $28.5M US SaaS + EU/India R&D Cost-Plus demo
  -i, --input <file>      Load transfer pricing study JSON file
  --preset <id>           Built-in synthetic preset when no file is given:
                          us_saas_eu_india (default), us_importer_asia_mfg,
                          oecd_lvaigs_shared_svc, global_ecom_cbcr_750m
  --pli <pli>             Override PLI: ncp | om | berry | rpm
  --markup <regime>       Override mgmt fee regime: lvaigs (5%) | scm (0%) | custom
  --custom-markup <pct>   Custom management fee markup % (implies --markup custom)
  --alloc-key <key>       Override indirect allocation key: headcount | revenue | assets
  --revenue <usd>         Override group consolidated revenue (USD) for CbCR sensitivity
  --fx <rate>             Override EUR/USD FX rate (default 1.08) for €750M CbCR check
  --docs                  Set contemporaneous §6662(e)(3)(B) documentation = true
  --no-docs               Set contemporaneous §6662(e)(3)(B) documentation = false

OUTPUT OPTIONS:
  --json                  Output structured JSON (alias for --format json)
  --csv                   Output CSV table (alias for --format csv)
  --format <fmt>          Output format: markdown (default), json, csv
  --section <sec>         Select section: all (default), iqr, mgmt-fee, thresholds
  -o, --output <path>     Write output to file instead of stdout

CI / AUDIT GUARDRAILS (exit code 2 on trigger):
  --fail-out-of-range     Exit 2 if tested party falls BELOW_Q1 or ABOVE_Q3
  --fail-on-6662          Exit 2 if IRC §6662 risk is SUBSTANTIAL_20PCT or GROSS_40PCT
  --fail-on-cbcr          Exit 2 if group triggers OECD €750M or IRS $850M CbCR

GENERAL OPTIONS:
  -h, --help              Show help
  -v, --version           Show version

EXAMPLES:
  transferprice --demo
  transferprice --demo --json
  transferprice iqr --demo --pli om
  transferprice mgmt-fee --demo --markup scm --alloc-key revenue
  transferprice thresholds --input samples/cbcr-fx-cliff-830m.json --fail-on-cbcr
  transferprice --input samples/global-ecom-cbcr-920m.json --fail-on-6662
  transferprice --input samples/us-importer-asia-rpm-48m.json --pli berry --csv -o out/iqr.csv
  transferprice sample --preset us_saas_eu_india > my-study.json

Web workbench (100% browser-local): https://transferprice.hanzilla.co
Offline finance toolkit:            https://tools.hanzilla.co`);
}

function parseFlags(argv) {
  const flags = {};
  const positionals = [];
  const booleanKeys = new Set([
    "help",
    "version",
    "demo",
    "json",
    "csv",
    "docs",
    "no-docs",
    "fail-out-of-range",
    "fail-on-6662",
    "fail-on-cbcr",
  ]);

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "-h" || token === "--help") {
      flags.help = true;
    } else if (token === "-v" || token === "--version") {
      flags.version = true;
    } else if (token === "-o" || token === "--output") {
      flags.output = argv[++i];
    } else if (token === "-i" || token === "--input") {
      flags.input = argv[++i];
    } else if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx);
        const rawVal = token.slice(eqIdx + 1);
        flags[key] = booleanKeys.has(key)
          ? ["true", "1", "yes"].includes(rawVal.toLowerCase())
          : rawVal;
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (booleanKeys.has(key)) {
          if (
            next !== undefined &&
            ["true", "false", "1", "0", "yes", "no"].includes(next.toLowerCase())
          ) {
            flags[key] = ["true", "1", "yes"].includes(next.toLowerCase());
            i += 1;
          } else {
            flags[key] = true;
          }
        } else if (next === undefined || next.startsWith("-")) {
          flags[key] = true;
        } else {
          flags[key] = next;
          i += 1;
        }
      }
    } else {
      positionals.push(token);
    }
  }
  return { flags, positionals };
}

function resolveFormat(flags) {
  if (flags.json) return "json";
  if (flags.csv) return "csv";
  const fmt = String(flags.format || "markdown").toLowerCase();
  if (fmt === "md") return "markdown";
  if (!["markdown", "json", "csv"].includes(fmt)) {
    throw new Error(
      `Unsupported --format "${flags.format}". Expected markdown, json, or csv.`
    );
  }
  return fmt;
}

function parseFiniteFlag(flags, key) {
  if (flags[key] === undefined) return undefined;
  const n = Number(flags[key]);
  if (!Number.isFinite(n)) {
    throw new Error(`Invalid numeric value for --${key}: "${flags[key]}"`);
  }
  return n;
}

function resolvePreset(presetId) {
  const validIds = TP_PRESETS.map((p) => p.id);
  if (presetId && !validIds.includes(presetId)) {
    throw new Error(
      `Unknown --preset "${presetId}". Valid presets: ${validIds.join(", ")}`
    );
  }
  return getPresetById(presetId || "us_saas_eu_india");
}

function resolveMarkupRegime(raw) {
  const lower = String(raw).toLowerCase();
  if (lower === "lvaigs" || lower === "lvaigs_5" || lower === "5") return "LVAIGS_5";
  if (lower === "scm" || lower === "irs_scm_0" || lower === "0") return "IRS_SCM_0";
  if (lower === "custom") return "CUSTOM";
  throw new Error(
    `Unknown --markup "${raw}". Expected lvaigs, scm, or custom.`
  );
}

function loadStudy(fileArg, flags) {
  const resolvedInput = fileArg || flags.input;
  let raw;

  if (resolvedInput) {
    const abs = path.resolve(process.cwd(), resolvedInput);
    if (!fs.existsSync(abs)) {
      throw new Error(`Input file not found: ${abs}`);
    }
    raw = JSON.parse(fs.readFileSync(abs, "utf8"));
  } else {
    raw = resolvePreset(flags.preset);
  }

  const study = normalizeStudyInput(raw);

  if (flags.pli) {
    const pli = String(flags.pli).toUpperCase();
    if (!VALID_PLIS.includes(pli)) {
      throw new Error(
        `Unknown --pli "${flags.pli}". Expected one of: ${VALID_PLIS.map((p) => p.toLowerCase()).join(", ")}`
      );
    }
    study.pliType = pli;
  }

  if (flags.markup) {
    study.mgmtConfig.markupRegime = resolveMarkupRegime(flags.markup);
  }

  const customMarkup = parseFiniteFlag(flags, "custom-markup");
  if (customMarkup !== undefined) {
    study.mgmtConfig.markupRegime = "CUSTOM";
    study.mgmtConfig.customMarkupPct = customMarkup;
  }

  if (flags["alloc-key"]) {
    const key = String(flags["alloc-key"]).toUpperCase();
    if (!VALID_ALLOCATION_KEYS.includes(key)) {
      throw new Error(
        `Unknown --alloc-key "${flags["alloc-key"]}". Expected headcount, revenue, or assets.`
      );
    }
    study.mgmtConfig.allocationKey = key;
  }

  const revenueOverride = parseFiniteFlag(flags, "revenue");
  if (revenueOverride !== undefined) {
    study.compliance.consolidatedRevenueUsd = revenueOverride;
  }

  const fxOverride = parseFiniteFlag(flags, "fx");
  if (fxOverride !== undefined) {
    if (fxOverride <= 0) {
      throw new Error(`Invalid --fx "${flags.fx}". Must be > 0.`);
    }
    study.compliance.eurUsdFxRate = fxOverride;
  }

  if (flags.docs) {
    study.testedParty.contemporaneousDocsInPlace = true;
  }
  if (flags["no-docs"]) {
    study.testedParty.contemporaneousDocsInPlace = false;
  }

  return study;
}

function emitOutput(content, outputPath) {
  if (outputPath) {
    const abs = path.resolve(process.cwd(), outputPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(
      abs,
      content.endsWith("\n") ? content : `${content}\n`,
      "utf8"
    );
    console.error(`Wrote output to ${abs}`);
  } else {
    process.stdout.write(content.endsWith("\n") ? content : `${content}\n`);
  }
}

function main() {
  const { flags, positionals } = parseFlags(process.argv.slice(2));

  if (flags.version) {
    console.log(VERSION);
    return;
  }

  const knownCommands = new Set([
    "report",
    "iqr",
    "mgmt-fee",
    "thresholds",
    "sample",
  ]);

  const hasExplicitInput = Boolean(flags.demo || flags.input || flags.preset);

  if (flags.help || (positionals.length === 0 && !hasExplicitInput)) {
    printHelp();
    return;
  }

  let command = "report";
  let fileArg = undefined;

  if (positionals.length > 0) {
    const firstLower = positionals[0].toLowerCase();
    if (knownCommands.has(firstLower)) {
      command = firstLower;
      fileArg = positionals[1];
    } else if (
      positionals[0].endsWith(".json") ||
      fs.existsSync(path.resolve(process.cwd(), positionals[0]))
    ) {
      command = "report";
      fileArg = positionals[0];
    } else {
      throw new Error(
        `Unknown command or file "${positionals[0]}". Run "transferprice --help" for usage.`
      );
    }
  }

  if (command === "sample") {
    const preset = resolvePreset(flags.preset);
    emitOutput(JSON.stringify(preset, null, 2), flags.output);
    return;
  }

  const section = String(
    flags.section || (command === "report" ? "all" : command)
  ).toLowerCase();
  if (!["all", "iqr", "mgmt-fee", "thresholds"].includes(section)) {
    throw new Error(
      `Unsupported --section "${flags.section}". Expected all, iqr, mgmt-fee, or thresholds.`
    );
  }

  const format = resolveFormat(flags);
  const study = loadStudy(fileArg, flags);
  const result = computeTransferPricingStudy(study);

  let output = "";
  if (format === "json") {
    if (section === "iqr") {
      output = JSON.stringify(
        {
          pliType: study.pliType,
          iqr: result.iqr,
          testedParty: result.testedParty,
          comparables: result.comparables,
        },
        null,
        2
      );
    } else if (section === "mgmt-fee") {
      output = JSON.stringify(
        {
          groupName: study.compliance.groupName,
          mgmtConfig: study.mgmtConfig,
          managementFee: result.managementFee,
        },
        null,
        2
      );
    } else if (section === "thresholds") {
      output = JSON.stringify(
        {
          compliance: study.compliance,
          complianceMatrix: result.complianceMatrix,
        },
        null,
        2
      );
    } else {
      output = JSON.stringify({ study, ...result }, null, 2);
    }
  } else if (format === "csv") {
    if (section === "mgmt-fee") {
      output = formatMgmtFeeCsv(result);
    } else if (section === "thresholds") {
      output = formatThresholdsCsv(result);
    } else {
      output = formatIqrCsv(result);
    }
  } else {
    if (section === "iqr") {
      output = formatIqrMarkdown(study, result);
    } else if (section === "mgmt-fee") {
      output = formatMgmtFeeMarkdown(study, result);
    } else if (section === "thresholds") {
      output = formatThresholdsMarkdown(study, result);
    } else {
      output = formatFullReportMarkdown(study, result);
    }
  }

  emitOutput(output, flags.output);

  // CI / Audit Guardrails (exit code 2 on trigger)
  if (flags["fail-out-of-range"] && result.testedParty.verdict !== "IN_RANGE") {
    process.exitCode = 2;
  } else if (
    flags["fail-on-6662"] &&
    result.testedParty.penalty.riskLevel !== "LOW"
  ) {
    process.exitCode = 2;
  } else if (
    flags["fail-on-cbcr"] &&
    (result.complianceMatrix.exceedsOecd750mEurCbcr ||
      result.complianceMatrix.exceedsIrs850mUsdCbcr)
  ) {
    process.exitCode = 2;
  }
}

try {
  main();
} catch (err) {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
