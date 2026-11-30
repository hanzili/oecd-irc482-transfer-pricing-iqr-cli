import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  JURISDICTIONS,
  TP_PRESETS,
  allocateCentsLargestRemainder,
  calcExcelPercentileInc,
  calcIrs482Percentile,
  computeComparablesAndIqr,
  computeComplianceMatrix,
  computeManagementFeePool,
  computeSinglePliFromCents,
  computeTestedParty,
  computeTransferPricingStudy,
  formatCompactCurrency,
  formatCurrency,
  formatPliValue,
  getPresetById,
  normalizeStudyInput,
  toCents,
} from "../src/engine.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const CLI_PATH = path.join(REPO_ROOT, "bin", "cli.mjs");

function assertClose(actual, expected, tolerance = 1e-4, msg = "") {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${msg ? `${msg}: ` : ""}expected ${actual} to be within ${tolerance} of ${expected}`
  );
}

function runCli(args) {
  try {
    const stdout = execFileSync(process.execPath, [CLI_PATH, ...args], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { status: 0, stdout, stderr: "" };
  } catch (err) {
    return {
      status: err.status ?? 1,
      stdout: err.stdout ? String(err.stdout) : "",
      stderr: err.stderr ? String(err.stderr) : "",
    };
  }
}

describe("TransferPricingSheet Core Integer-Cent Engine (IRC §482 & OECD)", () => {
  it("1. computes exact Treas. Reg. §1.482-1(e)(2)(iii)(C) quartiles for N=8 (integer positions average k & k+1)", () => {
    const sorted = [5.1, 5.8, 6.6, 8.2, 8.8, 10.9, 11.9, 13.5];
    assertClose(calcIrs482Percentile(sorted, 0.25), 6.2, 1e-5);
    assertClose(calcIrs482Percentile(sorted, 0.5), 8.5, 1e-5);
    assertClose(calcIrs482Percentile(sorted, 0.75), 11.4, 1e-5);
  });

  it("2. computes exact Treas. Reg. §1.482-1(e)(2)(iii)(C) quartiles for N=7 (non-integer positions round up)", () => {
    const sorted = [21.5, 24.0, 25.8, 28.0, 30.2, 32.4, 35.0];
    assertClose(calcIrs482Percentile(sorted, 0.25), 24.0, 1e-5);
    assertClose(calcIrs482Percentile(sorted, 0.5), 28.0, 1e-5);
    assertClose(calcIrs482Percentile(sorted, 0.75), 32.4, 1e-5);
  });

  it("3. computes exact Treas. Reg. §1.482-1(e)(2)(iii)(C) quartiles for N=4 and N=5", () => {
    assert.equal(calcIrs482Percentile([4, 6, 10, 12], 0.25), 5);
    assert.equal(calcIrs482Percentile([4, 6, 10, 12], 0.5), 8);
    assert.equal(calcIrs482Percentile([4, 6, 10, 12], 0.75), 11);
    assert.equal(calcIrs482Percentile([4, 6, 8, 10, 12], 0.25), 6);
    assert.equal(calcIrs482Percentile([4, 6, 8, 10, 12], 0.5), 8);
    assert.equal(calcIrs482Percentile([4, 6, 8, 10, 12], 0.75), 10);
  });

  it("4. handles edge cases for percentile function (empty and single observation)", () => {
    assert.equal(calcIrs482Percentile([], 0.5), 0);
    assert.equal(calcIrs482Percentile([9.25], 0.25), 9.25);
    assert.equal(calcIrs482Percentile([9.25], 0.75), 9.25);
  });

  it("5. exposes Excel PERCENTILE.INC audit drift vs. IRS §482 quartile rule", () => {
    const sorted = [4.2, 5.6, 6.8, 7.4, 8.6, 9.2, 10.8, 13.4];
    assertClose(calcIrs482Percentile(sorted, 0.25), 6.2, 1e-5);
    assertClose(calcIrs482Percentile(sorted, 0.75), 10.0, 1e-5);
    assertClose(calcExcelPercentileInc(sorted, 0.25), 6.5, 1e-5);
    assertClose(calcExcelPercentileInc(sorted, 0.75), 9.6, 1e-5);
  });

  it("6. computes all 4 PLIs accurately (NCP, OM, Berry Ratio, RPM)", () => {
    const rev = toCents(10_000_000);
    const cogs = toCents(6_000_000);
    const opex = toCents(3_000_000);
    assertClose(computeSinglePliFromCents(rev, cogs, opex, "NCP"), 11.1111, 1e-3);
    assertClose(computeSinglePliFromCents(rev, cogs, opex, "OM"), 10.0, 1e-5);
    assertClose(computeSinglePliFromCents(rev, cogs, opex, "BERRY"), 1.3333, 1e-3);
    assertClose(computeSinglePliFromCents(rev, cogs, opex, "RPM"), 40.0, 1e-5);
  });

  it("7. computes multi-year weighted average PLI (sum numerator / sum denominator) not simple average", () => {
    const comp = {
      id: "w1",
      name: "Weighted Test Co",
      country: "US",
      sicCode: "7371",
      activity: "R&D",
      included: true,
      years: [
        { year: 2023, revenue: 1_050_000, cogs: 700_000, opex: 300_000 },
        { year: 2024, revenue: 1_050_000, cogs: 700_000, opex: 300_000 },
        { year: 2025, revenue: 9_200_000, cogs: 5_600_000, opex: 2_400_000 },
      ],
    };
    const { computed } = computeComparablesAndIqr([comp], "NCP");
    assertClose(computed[0].weightedPli, 13.0, 1e-5);
  });

  it("8. excludes unchecked comparables from IQR calculations", () => {
    const preset = getPresetById("us_saas_eu_india");
    const comps = preset.comparables.map((c, idx) =>
      idx === 0 ? { ...c, included: false } : c
    );
    const { iqr } = computeComparablesAndIqr(comps, "NCP");
    assert.equal(iqr.includedCount, 7);
    assertClose(iqr.min, 5.8, 1e-2);
  });

  it("9. default preset (US SaaS + EU/India) yields exact Q1 6.20%, Median 8.50%, Q3 11.40%", () => {
    const preset = getPresetById("us_saas_eu_india");
    const res = computeTransferPricingStudy(preset);
    assert.equal(res.iqr.includedCount, 8);
    assertClose(res.iqr.q1, 6.2, 1e-2);
    assertClose(res.iqr.median, 8.5, 1e-2);
    assertClose(res.iqr.q3, 11.4, 1e-2);
  });

  it("10. default preset tested party at 4.50% triggers BELOW_Q1 and exact $120,000.00 median true-up", () => {
    const preset = getPresetById("us_saas_eu_india");
    const res = computeTransferPricingStudy(preset);
    assertClose(res.testedParty.testedPli, 4.5, 1e-4);
    assert.equal(res.testedParty.verdict, "BELOW_Q1");
    assert.equal(res.testedParty.medianTrueUpCents, 12_000_000);
    assert.equal(formatCurrency(res.testedParty.medianTrueUpCents), "$120,000.00");
  });

  it("11. default preset HQ management fee pool is $640,000 with $90,000 Shareholder Costs excluded", () => {
    const preset = getPresetById("us_saas_eu_india");
    const res = computeTransferPricingStudy(preset);
    assert.equal(res.managementFee.totalPoolCents, 64_000_000);
    assert.equal(res.managementFee.shareholderExcludedCents, 9_000_000);
    assert.equal(res.managementFee.totalChargeablePoolCents, 55_000_000);
    assert.equal(res.managementFee.poolTieOutVarianceCents, 0);
  });

  it("12. returns IN_RANGE and $0.00 median true-up when tested party falls inside IQR", () => {
    const preset = getPresetById("oecd_lvaigs_shared_svc");
    const res = computeTransferPricingStudy(preset);
    assertClose(res.testedParty.testedPli, 5.0, 1e-4);
    assert.equal(res.testedParty.verdict, "IN_RANGE");
    assert.equal(res.testedParty.medianTrueUpCents, 0);
    assert.equal(res.testedParty.penalty.riskLevel, "LOW");
  });

  it("13. detects ABOVE_Q3 and calculates negative (downward) median true-up adjustment", () => {
    const preset = getPresetById("us_saas_eu_india");
    const highTested = {
      ...preset.testedParty,
      revenue: 3_450_000,
    };
    const { iqr } = computeComparablesAndIqr(preset.comparables, "NCP");
    const tp = computeTestedParty(highTested, iqr);
    assert.equal(tp.verdict, "ABOVE_Q3");
    assertClose(tp.testedPli, 15.0, 1e-4);
    assert.equal(tp.medianTrueUpCents, -19_500_000);
  });

  it("14. triggers IRC §6662(e) 20% substantial valuation misstatement penalty when adjustment exceeds $5M", () => {
    const preset = getPresetById("global_ecom_cbcr_750m");
    const res = computeTransferPricingStudy(preset);
    assert.equal(res.testedParty.verdict, "BELOW_Q1");
    assert.ok(res.testedParty.absMedianTrueUpCents > 500_000_000);
    assert.equal(res.testedParty.penalty.exceeds5MOr10Pct, true);
    assert.equal(res.testedParty.penalty.riskLevel, "SUBSTANTIAL_20PCT");
    assert.ok(res.testedParty.penalty.activePenaltyExposureCents > 0);
  });

  it("15. triggers IRC §6662(e) 20% and §6662(h) 40% via 10%/20% gross receipts lower bound on mid-market subsidiaries", () => {
    const preset = getPresetById("us_saas_eu_india");
    const { iqr } = computeComparablesAndIqr(preset.comparables, "NCP");
    // Total costs = $25M, billed = $28.5M (14.0% NCP > Q3 11.4%) -> Median 8.5% -> target OP $2.125M vs $3.5M -> $1.375M adj
    const midMarket20 = computeTestedParty(
      {
        ...preset.testedParty,
        revenue: 28_500_000,
        cogs: 18_000_000,
        opex: 7_000_000,
        usGrossReceipts: 12_000_000, // 10% = $1.2M (< $1.375M), 20% = $2.4M
      },
      iqr
    );
    assert.equal(midMarket20.penalty.exceeds5MOr10Pct, true);
    assert.equal(midMarket20.penalty.exceeds20MOr20Pct, false);
    assert.equal(midMarket20.penalty.riskLevel, "SUBSTANTIAL_20PCT");

    const midMarket40 = computeTestedParty(
      {
        ...preset.testedParty,
        revenue: 28_500_000,
        cogs: 18_000_000,
        opex: 7_000_000,
        usGrossReceipts: 6_500_000, // 20% = $1.3M (< $1.375M)
      },
      iqr
    );
    assert.equal(midMarket40.penalty.exceeds20MOr20Pct, true);
    assert.equal(midMarket40.penalty.riskLevel, "GROSS_40PCT");
  });

  it("16. triggers IRC §6662(h) 40% gross valuation misstatement penalty when adjustment exceeds $20M", () => {
    const preset = getPresetById("global_ecom_cbcr_750m");
    const hugeMiss = {
      ...preset.testedParty,
      revenue: 600_000_000,
      cogs: 440_000_000,
      opex: 158_000_000,
      usGrossReceipts: 900_000_000,
      contemporaneousDocsInPlace: false,
    };
    const { iqr } = computeComparablesAndIqr(preset.comparables, "OM");
    const tp = computeTestedParty(hugeMiss, iqr);
    assert.equal(tp.penalty.exceeds20MOr20Pct, true);
    assert.equal(tp.penalty.riskLevel, "GROSS_40PCT");
    assert.equal(
      tp.penalty.activePenaltyExposureCents,
      tp.penalty.potentialPenalty40PctCents
    );
  });

  it("17. zeros active §6662 penalty exposure when contemporaneous §6662(e)(3)(B) documentation is enabled", () => {
    const preset = getPresetById("global_ecom_cbcr_750m");
    const withDocs = {
      ...preset.testedParty,
      contemporaneousDocsInPlace: true,
    };
    const { iqr } = computeComparablesAndIqr(preset.comparables, "OM");
    const tp = computeTestedParty(withDocs, iqr);
    assert.equal(tp.penalty.protectedByDocs, true);
    assert.equal(tp.penalty.activePenaltyExposureCents, 0);
  });

  it("18. computes Resale Price Method (RPM) true-up cleanly on US Importer preset", () => {
    const preset = getPresetById("us_importer_asia_mfg");
    const res = computeTransferPricingStudy(preset);
    assert.equal(res.iqr.pliType, "RPM");
    assertClose(res.testedParty.testedPli, 19.0, 1e-2);
    assert.equal(res.testedParty.verdict, "BELOW_Q1");
    assert.ok(res.testedParty.medianTrueUpCents > 0);
  });

  it("19. computes Berry Ratio (GP / OpEx) accurately and evaluates median true-up on Gross Profit", () => {
    const preset = getPresetById("us_importer_asia_mfg");
    const { iqr } = computeComparablesAndIqr(preset.comparables, "BERRY");
    assert.ok(iqr.median > 1.0);
    const tp = computeTestedParty(preset.testedParty, iqr);
    assert.match(formatPliValue(tp.testedPli, "BERRY"), /x$/);
    assert.equal(tp.verdict, "BELOW_Q1");
  });

  it("20. largest-remainder integer-cent allocator guarantees $0.00 drift on awkward prime divisors", () => {
    const total = 100_001;
    const allocs = allocateCentsLargestRemainder(total, [1, 1, 1]);
    assert.deepEqual(allocs, [33334, 33334, 33333]);
    assert.equal(
      allocs.reduce((a, b) => a + b, 0),
      total
    );

    const weird = allocateCentsLargestRemainder(999_999, [7, 13, 29, 43, 19]);
    assert.equal(
      weird.reduce((a, b) => a + b, 0),
      999_999
    );
  });

  it("21. management fee allocator guarantees $0.00 pool tie-out across Headcount, Revenue, and Assets keys", () => {
    const preset = getPresetById("us_saas_eu_india");
    for (const key of ["HEADCOUNT", "REVENUE", "ASSETS"]) {
      const mf = computeManagementFeePool(preset.costPool, preset.entities, {
        ...preset.mgmtConfig,
        allocationKey: key,
      });
      assert.equal(mf.poolTieOutVarianceCents, 0);
      assert.equal(
        mf.retainedByParentCents + mf.totalCrossChargedBaseCents,
        mf.totalChargeablePoolCents
      );
    }
  });

  it("22. IRS Services Cost Method (SCM) enforces 0.0% markup and zeroes markupCents", () => {
    const preset = getPresetById("us_saas_eu_india");
    const mf = computeManagementFeePool(preset.costPool, preset.entities, {
      ...preset.mgmtConfig,
      markupRegime: "IRS_SCM_0",
    });
    assert.equal(mf.effectiveMarkupPct, 0);
    assert.equal(mf.totalMarkupCents, 0);
    assert.equal(mf.totalInvoicedToSubsCents, mf.totalCrossChargedBaseCents);
  });

  it("23. OECD LVAIGS 5% Safe Harbor enforces 5.0% markup and flags non-LVAIGS items", () => {
    const preset = getPresetById("us_importer_asia_mfg");
    const mf = computeManagementFeePool(preset.costPool, preset.entities, {
      ...preset.mgmtConfig,
      markupRegime: "LVAIGS_5",
    });
    assert.equal(mf.effectiveMarkupPct, 5.0);
    assert.equal(mf.lvaigsEligibleWarningCount, 1);
  });

  it("24. parent entity retains its share internally and is NEVER invoiced intercompany markup", () => {
    const preset = getPresetById("us_saas_eu_india");
    const mf = computeManagementFeePool(
      preset.costPool,
      preset.entities,
      preset.mgmtConfig
    );
    const parentAlloc = mf.allocations.find((a) => a.isParent);
    assert.ok(parentAlloc);
    assert.equal(parentAlloc.totalInvoiceCents, 0);
    assert.equal(parentAlloc.markupCents, 0);
    assert.ok(parentAlloc.retainedByParentCents > 0);
  });

  it("25. generates 3 balanced intercompany & eliminating journal entries with exact $0.00 variance", () => {
    for (const preset of TP_PRESETS) {
      const res = computeTransferPricingStudy(preset);
      assert.equal(res.managementFee.journalEntries.length, 3);
      for (const je of res.managementFee.journalEntries) {
        assert.equal(je.varianceCents, 0);
        assert.equal(je.totalDebitsCents, je.totalCreditsCents);
        assert.ok(je.totalDebitsCents > 0);
      }
      const elim = res.managementFee.journalEntries[2];
      assert.equal(
        elim.totalDebitsCents,
        res.managementFee.totalInvoicedToSubsCents * 2
      );
    }
  });

  it("26. evaluates all 22 jurisdictions including US, DE, GB, FR, ES, NL, IE, CA, AU, SG, IN, JP, BR", () => {
    assert.equal(JURISDICTIONS.length, 22);
    const preset = getPresetById("global_ecom_cbcr_750m");
    const matrix = computeComplianceMatrix(preset.compliance, preset.entities);
    assert.equal(matrix.rows.length, 22);
    const codes = new Set(matrix.rows.map((r) => r.code));
    for (const req of [
      "US",
      "DE",
      "GB",
      "FR",
      "ES",
      "NL",
      "IE",
      "CA",
      "AU",
      "SG",
      "IN",
      "JP",
      "BR",
    ]) {
      assert.equal(codes.has(req), true, `Missing jurisdiction ${req}`);
    }
  });

  it("27. triggers €750M OECD CbCR and $850M IRS Form 8975 on $920M preset and keeps below threshold on $28.5M preset", () => {
    const small = computeTransferPricingStudy(getPresetById("us_saas_eu_india"));
    assert.equal(small.complianceMatrix.exceedsOecd750mEurCbcr, false);
    assert.equal(small.complianceMatrix.exceedsIrs850mUsdCbcr, false);
    assert.equal(small.complianceMatrix.cbcrFxCliffDetected, false);

    const large = computeTransferPricingStudy(
      getPresetById("global_ecom_cbcr_750m")
    );
    assert.equal(large.complianceMatrix.exceedsOecd750mEurCbcr, true);
    assert.equal(large.complianceMatrix.exceedsIrs850mUsdCbcr, true);
    const usRow = large.complianceMatrix.rows.find((r) => r.code === "US");
    assert.equal(usRow.cbcrStatus, "REQUIRED");
  });

  it("28. detects OECD €750M vs IRS $850M CbCR FX secondary-filing cliff at $830M @ 1.08 EUR/USD", () => {
    const raw = JSON.parse(
      fs.readFileSync(
        path.join(REPO_ROOT, "samples", "cbcr-fx-cliff-830m.json"),
        "utf8"
      )
    );
    const res = computeTransferPricingStudy(normalizeStudyInput(raw));
    assert.equal(res.complianceMatrix.exceedsIrs850mUsdCbcr, false);
    assert.equal(res.complianceMatrix.exceedsOecd750mEurCbcr, true);
    assert.equal(res.complianceMatrix.cbcrFxCliffDetected, true);
    assert.match(res.complianceMatrix.cbcrFxCliffNote, /FX SECONDARY-FILING CLIFF/);
  });

  it("29. computes IRS Form 5472 $25,000/form and Form 5471 $10,000/form failure penalty exposure", () => {
    const importer = computeTransferPricingStudy(
      getPresetById("us_importer_asia_mfg")
    );
    assert.equal(importer.complianceMatrix.form5472PenaltyExposureUsd, 50_000);
    assert.equal(importer.complianceMatrix.form5471PenaltyExposureUsd, 0);

    const saas = computeTransferPricingStudy(getPresetById("us_saas_eu_india"));
    assert.equal(saas.complianceMatrix.form5471PenaltyExposureUsd, 20_000);
    assert.equal(saas.complianceMatrix.form5472PenaltyExposureUsd, 0);
  });

  it("30. evaluates OECD Pillar One Amount B baseline wholesale distributor scoping (3%–30% OpEx/Sales band)", () => {
    const importer = computeTransferPricingStudy(
      getPresetById("us_importer_asia_mfg")
    );
    assert.equal(importer.testedParty.amountB.potentiallyInScope, true);
    assert.equal(importer.testedParty.amountB.passesOpexBand, true);
    assertClose(importer.testedParty.amountB.opexToSalesPct, 17.0, 1e-2);

    const saas = computeTransferPricingStudy(getPresetById("us_saas_eu_india"));
    assert.equal(saas.testedParty.amountB.potentiallyInScope, false);
    assert.ok(saas.testedParty.amountB.excludedReason);
  });

  it("31. formats compact currency strings cleanly across thousands, millions, and billions", () => {
    assert.equal(formatCompactCurrency(12_000_000), "$120K");
    assert.equal(formatCompactCurrency(2_850_000_000), "$28.5M");
    assert.equal(formatCompactCurrency(125_000_000_000), "$1.25B");
  });
});

describe("CLI Integration & CI Guardrails (bin/cli.mjs)", () => {
  it("32. prints help when invoked with --help or no arguments", () => {
    const helpRes = runCli(["--help"]);
    assert.equal(helpRes.status, 0);
    assert.match(helpRes.stdout, /transferprice v1\.0\.0/);
    assert.match(helpRes.stdout, /https:\/\/transferprice\.hanzilla\.co/);

    const noArgRes = runCli([]);
    assert.equal(noArgRes.status, 0);
    assert.match(noArgRes.stdout, /USAGE:/);
  });

  it("33. prints version with --version", () => {
    const res = runCli(["--version"]);
    assert.equal(res.status, 0);
    assert.equal(res.stdout.trim(), "1.0.0");
  });

  it("34. runs --demo full markdown report with IQR, Management Fee JEs, and 22-Jurisdiction Matrix", () => {
    const res = runCli(["--demo"]);
    assert.equal(res.status, 0);
    assert.match(res.stdout, /Q1 \(25th\): 6\.20%/);
    assert.match(res.stdout, /Median \(50th\): 8\.50%/);
    assert.match(res.stdout, /Q3 \(75th\): 11\.40%/);
    assert.match(res.stdout, /\+\$120,000\.00/);
    assert.match(res.stdout, /JE #3 — Consolidation Elimination Entry/);
    assert.match(res.stdout, /Balanced: YES \(Drift \$0\.00\)/);
    assert.match(res.stdout, /22 total/);
  });

  it("35. supports --demo --json returning structured deterministic payload", () => {
    const res = runCli(["--demo", "--json"]);
    assert.equal(res.status, 0);
    const data = JSON.parse(res.stdout);
    assert.equal(data.iqr.pliType, "NCP");
    assert.equal(data.testedParty.verdict, "BELOW_Q1");
    assert.equal(data.testedParty.medianTrueUpCents, 12_000_000);
    assert.equal(data.managementFee.poolTieOutVarianceCents, 0);
    assert.equal(data.complianceMatrix.rows.length, 22);
  });

  it("36. supports --pli override (ncp|om|berry|rpm) on iqr subcommand", () => {
    const res = runCli([
      "iqr",
      "--input",
      "samples/us-importer-asia-rpm-48m.json",
      "--pli",
      "berry",
      "--json",
    ]);
    assert.equal(res.status, 0);
    const data = JSON.parse(res.stdout);
    assert.equal(data.pliType, "BERRY");
    assert.equal(data.iqr.pliType, "BERRY");
    assert.ok(data.iqr.median > 1.0);
  });

  it("37. supports mgmt-fee subcommand with --markup scm and --alloc-key revenue", () => {
    const res = runCli([
      "mgmt-fee",
      "--demo",
      "--markup",
      "scm",
      "--alloc-key",
      "revenue",
      "--json",
    ]);
    assert.equal(res.status, 0);
    const data = JSON.parse(res.stdout);
    assert.equal(data.managementFee.effectiveMarkupPct, 0);
    assert.equal(data.managementFee.totalMarkupCents, 0);
    assert.equal(data.managementFee.allocationKey, "REVENUE");
    assert.equal(data.managementFee.poolTieOutVarianceCents, 0);
  });

  it("38. supports thresholds subcommand with --csv output across all 22 jurisdictions", () => {
    const res = runCli(["thresholds", "--demo", "--csv"]);
    assert.equal(res.status, 0);
    const lines = res.stdout.trim().split("\n");
    assert.equal(lines.length, 23); // 1 header + 22 jurisdictions
    assert.match(lines[0], /^code,country,region,active_in_group,cbcr_status/);
  });

  it("39. enforces --fail-out-of-range CI guardrail (exit 2 when BELOW_Q1, exit 0 when IN_RANGE)", () => {
    const failRes = runCli(["--demo", "--fail-out-of-range"]);
    assert.equal(failRes.status, 2);

    const passRes = runCli([
      "--preset",
      "oecd_lvaigs_shared_svc",
      "--fail-out-of-range",
    ]);
    assert.equal(passRes.status, 0);
  });

  it("40. enforces --fail-on-6662 CI guardrail (exit 2 on SUBSTANTIAL_20PCT, exit 0 on LOW)", () => {
    const failRes = runCli([
      "--input",
      "samples/global-ecom-cbcr-920m.json",
      "--fail-on-6662",
    ]);
    assert.equal(failRes.status, 2);

    const passRes = runCli(["--demo", "--fail-on-6662"]);
    assert.equal(passRes.status, 0);
  });

  it("41. enforces --fail-on-cbcr CI guardrail on both $920M full CbCR and $830M FX cliff", () => {
    const cliffRes = runCli([
      "thresholds",
      "--input",
      "samples/cbcr-fx-cliff-830m.json",
      "--fail-on-cbcr",
    ]);
    assert.equal(cliffRes.status, 2);
    assert.match(cliffRes.stdout, /ALERT — DETECTED/);

    const passRes = runCli(["thresholds", "--demo", "--fail-on-cbcr"]);
    assert.equal(passRes.status, 0);
  });

  it("42. writes CSV output to file with -o and fails cleanly (exit 1) on invalid --pli", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-cli-test-"));
    const outFile = path.join(tmpDir, "iqr-export.csv");
    const okRes = runCli(["iqr", "--demo", "--csv", "-o", outFile]);
    assert.equal(okRes.status, 0);
    const content = fs.readFileSync(outFile, "utf8");
    assert.match(content, /^row_type,id,name/);
    assert.match(content, /TESTED_PARTY,TESTED,CloudScale India R&D Pvt Ltd/);
    fs.rmSync(tmpDir, { recursive: true, force: true });

    const badRes = runCli(["--demo", "--pli", "invalid_pli"]);
    assert.equal(badRes.status, 1);
    assert.match(badRes.stderr, /Unknown --pli/);
  });
});
