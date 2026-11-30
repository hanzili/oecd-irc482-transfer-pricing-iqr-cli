/**
 * Zero-dependency, 100% offline IRC §482 & OECD Transfer Pricing Engine.
 * Mirrors the exact integer-cent mathematics of TransferPricingSheet
 * (https://transferprice.hanzilla.co).
 */

export const VALID_PLIS = ["NCP", "OM", "BERRY", "RPM"];
export const VALID_MARKUP_REGIMES = ["LVAIGS_5", "IRS_SCM_0", "CUSTOM"];
export const VALID_ALLOCATION_KEYS = ["HEADCOUNT", "REVENUE", "ASSETS"];

export function toCents(amountUsd) {
  if (!Number.isFinite(amountUsd)) return 0;
  return Math.round(amountUsd * 100);
}

export function fromCents(cents) {
  return cents / 100;
}

export function formatCurrency(cents, showSign = false) {
  const abs = Math.abs(cents) / 100;
  const formatted = abs.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (cents < 0) return `-${formatted}`;
  if (showSign && cents > 0) return `+${formatted}`;
  return formatted;
}

export function formatCurrencyWhole(cents, showSign = false) {
  const abs = Math.round(Math.abs(cents) / 100);
  const formatted = `$${abs.toLocaleString("en-US")}`;
  if (cents < 0) return `-${formatted}`;
  if (showSign && cents > 0) return `+${formatted}`;
  return formatted;
}

export function formatCompactCurrency(cents) {
  const abs = Math.abs(cents) / 100;
  const sign = cents < 0 ? "-" : "";
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(0)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

export function formatPliValue(value, pliType) {
  if (!Number.isFinite(value)) return "—";
  if (pliType === "BERRY") {
    return `${value.toFixed(2)}x`;
  }
  return `${value.toFixed(2)}%`;
}

export function getPliLabel(pliType) {
  switch (pliType) {
    case "NCP":
      return "Net Cost Plus (NCP / FCMU)";
    case "OM":
      return "Operating Margin (OM)";
    case "BERRY":
      return "Berry Ratio (GP / OpEx)";
    case "RPM":
      return "Resale Price Gross Margin (RPM)";
    default:
      return String(pliType);
  }
}

export function getPliFormula(pliType) {
  switch (pliType) {
    case "NCP":
      return "Operating Profit ÷ Total Costs (COGS + OpEx)";
    case "OM":
      return "Operating Profit ÷ Net Revenue";
    case "BERRY":
      return "Gross Profit ÷ Operating Expenses";
    case "RPM":
      return "Gross Profit ÷ Net Revenue";
    default:
      return "";
  }
}

/**
 * Exact Treas. Reg. §1.482-1(e)(2)(iii)(C) percentile formula:
 * Sort ascending x_1 <= ... <= x_n. Let raw = p * n.
 * - If raw is an exact integer k (1 <= k < n), result = (x_k + x_{k+1}) / 2.
 * - Otherwise, round up to next whole number rank = ceil(raw), result = x_rank.
 */
export function calcIrs482Percentile(sorted, p) {
  const n = sorted.length;
  if (n === 0) return 0;
  if (n === 1) return sorted[0];
  const rawIdx = p * n;
  const nearestInt = Math.round(rawIdx);
  if (Math.abs(rawIdx - nearestInt) < 1e-9 && nearestInt >= 1 && nearestInt < n) {
    return (sorted[nearestInt - 1] + sorted[nearestInt]) / 2;
  }
  const rank = Math.min(n, Math.max(1, Math.ceil(rawIdx)));
  return sorted[rank - 1];
}

/**
 * Diagnostic helper: Excel PERCENTILE.INC linear interpolation (for audit drift comparison).
 * Do NOT use for statutory IRC §482 compliance; use calcIrs482Percentile().
 */
export function calcExcelPercentileInc(sorted, p) {
  const n = sorted.length;
  if (n === 0) return 0;
  if (n === 1) return sorted[0];
  const pos = (n - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (pos - lo) * (sorted[hi] - sorted[lo]);
}

export function computeSinglePliFromCents(
  revenueCents,
  cogsCents,
  opexCents,
  pliType
) {
  const grossProfitCents = revenueCents - cogsCents;
  const totalCostsCents = cogsCents + opexCents;
  const operatingProfitCents = revenueCents - totalCostsCents;

  switch (pliType) {
    case "NCP":
      return totalCostsCents > 0 ? (operatingProfitCents / totalCostsCents) * 100 : 0;
    case "OM":
      return revenueCents > 0 ? (operatingProfitCents / revenueCents) * 100 : 0;
    case "BERRY":
      return opexCents > 0 ? grossProfitCents / opexCents : 0;
    case "RPM":
      return revenueCents > 0 ? (grossProfitCents / revenueCents) * 100 : 0;
    default:
      throw new Error(`Unsupported PLI type "${pliType}". Expected one of: ${VALID_PLIS.join(", ")}`);
  }
}

export function computeComparablesAndIqr(comparables, pliType) {
  const computed = comparables.map((comp) => {
    let revSum = 0;
    let cogsSum = 0;
    let opexSum = 0;

    const yearPlis = (comp.years || []).map((yr) => {
      const r = toCents(yr.revenue);
      const c = toCents(yr.cogs);
      const o = toCents(yr.opex);
      revSum += r;
      cogsSum += c;
      opexSum += o;
      return computeSinglePliFromCents(r, c, o, pliType);
    });

    const weightedPli = computeSinglePliFromCents(revSum, cogsSum, opexSum, pliType);
    const gpSum = revSum - cogsSum;
    const totalCostsSum = cogsSum + opexSum;
    const opSum = revSum - totalCostsSum;

    return {
      id: comp.id,
      name: comp.name,
      country: comp.country,
      sicCode: comp.sicCode,
      activity: comp.activity,
      included: comp.included !== false,
      yearPlis,
      weightedPli,
      threeYearRevenueCents: revSum,
      threeYearCogsCents: cogsSum,
      threeYearOpexCents: opexSum,
      threeYearGrossProfitCents: gpSum,
      threeYearOperatingProfitCents: opSum,
      threeYearTotalCostsCents: totalCostsSum,
    };
  });

  const activeVals = computed
    .filter((c) => c.included)
    .map((c) => c.weightedPli)
    .sort((a, b) => a - b);

  const count = activeVals.length;
  const min = count > 0 ? activeVals[0] : 0;
  const max = count > 0 ? activeVals[count - 1] : 0;
  const q1 = calcIrs482Percentile(activeVals, 0.25);
  const median = calcIrs482Percentile(activeVals, 0.5);
  const q3 = calcIrs482Percentile(activeVals, 0.75);
  const arithmeticMean =
    count > 0 ? activeVals.reduce((acc, v) => acc + v, 0) / count : 0;

  const excelQ1 = calcExcelPercentileInc(activeVals, 0.25);
  const excelMedian = calcExcelPercentileInc(activeVals, 0.5);
  const excelQ3 = calcExcelPercentileInc(activeVals, 0.75);

  return {
    computed,
    iqr: {
      pliType,
      includedCount: count,
      min,
      q1,
      median,
      q3,
      max,
      arithmeticMean,
      iqrSpread: q3 - q1,
      excelDiagnostic: {
        q1: excelQ1,
        median: excelMedian,
        q3: excelQ3,
        q1Drift: excelQ1 - q1,
        q3Drift: excelQ3 - q3,
      },
    },
  };
}

export function computeTestedParty(tested, iqr) {
  const revenueCents = toCents(tested.revenue);
  const cogsCents = toCents(tested.cogs);
  const opexCents = toCents(tested.opex);
  const grossProfitCents = revenueCents - cogsCents;
  const totalCostsCents = cogsCents + opexCents;
  const operatingProfitCents = revenueCents - totalCostsCents;

  const testedPli = computeSinglePliFromCents(
    revenueCents,
    cogsCents,
    opexCents,
    iqr.pliType
  );

  // Small epsilon to prevent floating representation flicker at exact boundary
  const eps = 1e-6;
  let verdict = "IN_RANGE";
  if (iqr.includedCount > 0) {
    if (testedPli < iqr.q1 - eps) {
      verdict = "BELOW_Q1";
    } else if (testedPli > iqr.q3 + eps) {
      verdict = "ABOVE_Q3";
    }
  }

  // Compute actual metric & target median metric under Treas. Reg. §1.482-1(e)(3)
  let actualMetricCents = operatingProfitCents;
  let targetMedianMetricCents = operatingProfitCents;
  let nearestEdgeMetricCents = operatingProfitCents;

  const edgePli =
    verdict === "BELOW_Q1" ? iqr.q1 : verdict === "ABOVE_Q3" ? iqr.q3 : testedPli;

  switch (iqr.pliType) {
    case "NCP":
      actualMetricCents = operatingProfitCents;
      targetMedianMetricCents = Math.round((totalCostsCents * iqr.median) / 100);
      nearestEdgeMetricCents = Math.round((totalCostsCents * edgePli) / 100);
      break;
    case "OM":
      actualMetricCents = operatingProfitCents;
      targetMedianMetricCents = Math.round((revenueCents * iqr.median) / 100);
      nearestEdgeMetricCents = Math.round((revenueCents * edgePli) / 100);
      break;
    case "BERRY":
      actualMetricCents = grossProfitCents;
      targetMedianMetricCents = Math.round(opexCents * iqr.median);
      nearestEdgeMetricCents = Math.round(opexCents * edgePli);
      break;
    case "RPM":
      actualMetricCents = grossProfitCents;
      targetMedianMetricCents = Math.round((revenueCents * iqr.median) / 100);
      nearestEdgeMetricCents = Math.round((revenueCents * edgePli) / 100);
      break;
  }

  // Under Treas. Reg. §1.482-1(e)(3), adjustment is only triggered when outside IQR
  const medianTrueUpCents =
    verdict === "IN_RANGE" ? 0 : targetMedianMetricCents - actualMetricCents;
  const absMedianTrueUpCents = Math.abs(medianTrueUpCents);
  const nearestQuartileDeltaCents =
    verdict === "IN_RANGE" ? 0 : nearestEdgeMetricCents - actualMetricCents;
  const medianSnapExtraCents =
    verdict === "IN_RANGE"
      ? 0
      : Math.abs(medianTrueUpCents - nearestQuartileDeltaCents);

  // IRC §6662(e) (20% Substantial) & §6662(h) (40% Gross) Valuation Misstatement Penalty Test
  const usGrossReceiptsCents = toCents(Math.max(0, tested.usGrossReceipts));
  const grossReceipts10PctCents = Math.round(usGrossReceiptsCents * 0.1);
  const grossReceipts20PctCents = Math.round(usGrossReceiptsCents * 0.2);

  const threshold20PctCents = Math.min(500_000_000, grossReceipts10PctCents); // Lesser of $5M or 10% gross receipts
  const threshold40PctCents = Math.min(2_000_000_000, grossReceipts20PctCents); // Lesser of $20M or 20% gross receipts

  const exceeds5MOr10Pct =
    absMedianTrueUpCents > 0 &&
    usGrossReceiptsCents > 0 &&
    absMedianTrueUpCents > threshold20PctCents;
  const exceeds20MOr20Pct =
    absMedianTrueUpCents > 0 &&
    usGrossReceiptsCents > 0 &&
    absMedianTrueUpCents > threshold40PctCents;

  // Also test transactional ratio (<=50% or >=200% for 20%; <=25% or >=400% for 40%)
  const ratioToMedian =
    iqr.median > 0 && testedPli > 0
      ? testedPli / iqr.median
      : verdict === "IN_RANGE"
      ? 1
      : 0;
  const transactionalGross =
    verdict !== "IN_RANGE" && (ratioToMedian <= 0.25 || ratioToMedian >= 4.0);
  const transactionalSubstantial =
    verdict !== "IN_RANGE" && (ratioToMedian <= 0.5 || ratioToMedian >= 2.0);

  let riskLevel = "LOW";
  if (exceeds20MOr20Pct || (absMedianTrueUpCents > 0 && transactionalGross)) {
    riskLevel = "GROSS_40PCT";
  } else if (
    exceeds5MOr10Pct ||
    (absMedianTrueUpCents > 0 && transactionalSubstantial)
  ) {
    riskLevel = "SUBSTANTIAL_20PCT";
  }

  const taxRate =
    Math.max(0, Math.min(100, tested.usCorporateTaxRatePct ?? 21)) / 100;
  const estimatedTaxUnderpaymentCents = Math.round(absMedianTrueUpCents * taxRate);
  const potentialPenalty20PctCents = Math.round(estimatedTaxUnderpaymentCents * 0.2);
  const potentialPenalty40PctCents = Math.round(estimatedTaxUnderpaymentCents * 0.4);
  const activePenaltyExposureCents =
    tested.contemporaneousDocsInPlace || riskLevel === "LOW"
      ? 0
      : riskLevel === "GROSS_40PCT"
      ? potentialPenalty40PctCents
      : potentialPenalty20PctCents;

  let summaryNote =
    "Tested party sits within the Treas. Reg. §1.482-1(e) arm's-length IQR. No §482 adjustment triggered.";
  if (verdict !== "IN_RANGE") {
    if (riskLevel === "GROSS_40PCT") {
      summaryNote = tested.contemporaneousDocsInPlace
        ? "Outside IQR and crosses IRC §6662(h) 40% gross valuation threshold; penalty mitigated ONLY if timely §6662(e)(3)(B) documentation exists and is provided within 30 days of IRS request."
        : "HIGH RISK: Crosses IRC §6662(h) 40% gross valuation misstatement threshold (>$20M or >20% gross receipts / extreme transactional deviation) without contemporaneous documentation.";
    } else if (riskLevel === "SUBSTANTIAL_20PCT") {
      summaryNote = tested.contemporaneousDocsInPlace
        ? "Outside IQR and crosses IRC §6662(e) 20% substantial valuation threshold; timely §6662(e)(3)(B) contemporaneous study required within 30 days of IRS IDR to preserve penalty protection."
        : "WARNING: Crosses IRC §6662(e) 20% substantial valuation misstatement threshold (>$5M or >10% gross receipts, or <=50%/>=200% transactional ratio).";
    } else {
      summaryNote = `Outside IQR (${verdict === "BELOW_Q1" ? "below Q1" : "above Q3"}). IRS Treas. Reg. §1.482-1(e)(3) typically adjusts to the Median (${formatPliValue(iqr.median, iqr.pliType)}). Below §6662(e) net adjustment threshold, but year-end true-up is strongly recommended.`;
    }
  }

  const penalty = {
    riskLevel,
    netSection482AdjustmentCents: absMedianTrueUpCents,
    grossReceipts10PctCents,
    grossReceipts20PctCents,
    threshold20PctCents,
    threshold40PctCents,
    exceeds5MOr10Pct,
    exceeds20MOr20Pct,
    ratioToMedian,
    transactionalSubstantial,
    transactionalGross,
    estimatedTaxUnderpaymentCents,
    potentialPenalty20PctCents,
    potentialPenalty40PctCents,
    activePenaltyExposureCents,
    protectedByDocs: Boolean(tested.contemporaneousDocsInPlace),
    summaryNote,
  };

  // OECD Pillar One Amount B baseline wholesale marketing & distribution indicator
  const opexToSalesPct = revenueCents > 0 ? (opexCents / revenueCents) * 100 : 0;
  const passesOpexBand = opexToSalesPct >= 3.0 && opexToSalesPct <= 30.0;
  let excludedReason = null;
  if (!tested.isBaselineWholesaleDistributor) {
    excludedReason =
      "Entity is not flagged as a baseline wholesale distributor of tangible goods.";
  } else if (tested.dealsInCommoditiesOrDigital) {
    excludedReason =
      "Commodities, digital goods, and services are excluded from Pillar One Amount B.";
  } else if (!passesOpexBand) {
    excludedReason = `Operating expenses-to-sales ratio (${opexToSalesPct.toFixed(1)}%) falls outside the 3%–30% OECD Amount B scoping band.`;
  }

  const amountB = {
    potentiallyInScope:
      Boolean(tested.isBaselineWholesaleDistributor) &&
      !tested.dealsInCommoditiesOrDigital &&
      passesOpexBand,
    opexToSalesPct,
    passesOpexBand,
    excludedReason,
    indicativeRosRange: "1.50% – 5.50% ROS (OECD Pricing Matrix)",
  };

  return {
    entityName: tested.entityName,
    country: tested.country,
    counterpartyName: tested.counterpartyName,
    counterpartyCountry: tested.counterpartyCountry,
    transactionType: tested.transactionType,
    fiscalYear: tested.fiscalYear,
    revenueCents,
    cogsCents,
    opexCents,
    grossProfitCents,
    totalCostsCents,
    operatingProfitCents,
    testedPli,
    verdict,
    targetMedianMetricCents,
    actualMetricCents,
    medianTrueUpCents,
    absMedianTrueUpCents,
    nearestQuartileDeltaCents,
    medianSnapExtraCents,
    penalty,
    amountB,
  };
}

/**
 * Largest-remainder integer-cent allocation guaranteeing sum(allocations) === totalCents ($0.00 drift).
 */
export function allocateCentsLargestRemainder(totalCents, weights) {
  const n = weights.length;
  if (n === 0) return [];
  const totalWeight = weights.reduce((acc, w) => acc + Math.max(0, w), 0);
  if (totalWeight <= 0 || totalCents === 0) {
    return new Array(n).fill(0);
  }

  const exacts = weights.map((w) => (Math.max(0, w) / totalWeight) * totalCents);
  const floors = exacts.map((e) => Math.floor(e));
  const remainder = totalCents - floors.reduce((acc, f) => acc + f, 0);

  const indexed = exacts.map((e, idx) => ({
    idx,
    frac: e - floors[idx],
  }));
  indexed.sort((a, b) => b.frac - a.frac || a.idx - b.idx);

  const result = [...floors];
  for (let i = 0; i < remainder; i++) {
    result[indexed[i % n].idx] += 1;
  }
  return result;
}

export function computeManagementFeePool(costPool, entities, config) {
  let shareholderExcludedCents = 0;
  let directPoolCents = 0;
  let indirectPoolCents = 0;
  let lvaigsEligibleWarningCount = 0;
  let scmEligibleWarningCount = 0;

  const directByEntity = new Map();

  for (const item of costPool) {
    const amt = Math.max(0, toCents(item.amountUsd));
    if (item.category === "SHAREHOLDER") {
      shareholderExcludedCents += amt;
    } else if (item.category === "DIRECT") {
      directPoolCents += amt;
      if (!item.isLvaigsEligible) lvaigsEligibleWarningCount += 1;
      if (!item.isScmEligible) scmEligibleWarningCount += 1;
      const targetId =
        item.directEntityId ||
        entities.find((e) => !e.isParent)?.id ||
        entities[0]?.id ||
        "";
      directByEntity.set(targetId, (directByEntity.get(targetId) || 0) + amt);
    } else {
      indirectPoolCents += amt;
      if (!item.isLvaigsEligible) lvaigsEligibleWarningCount += 1;
      if (!item.isScmEligible) scmEligibleWarningCount += 1;
    }
  }

  const totalPoolCents =
    shareholderExcludedCents + directPoolCents + indirectPoolCents;
  const totalChargeablePoolCents = directPoolCents + indirectPoolCents;

  const effectiveMarkupPct =
    config.markupRegime === "LVAIGS_5"
      ? 5.0
      : config.markupRegime === "IRS_SCM_0"
      ? 0.0
      : Math.max(0, Number(config.customMarkupPct) || 0);

  // Determine entities participating in the indirect allocation key
  const weights = entities.map((e) => {
    if (e.isParent && !config.includeParentInAllocation) return 0;
    if (config.allocationKey === "HEADCOUNT") return Math.max(0, e.headcount);
    if (config.allocationKey === "REVENUE") return Math.max(0, e.revenueUsd);
    return Math.max(0, e.assetsUsd);
  });

  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  const indirectSharesCents = allocateCentsLargestRemainder(
    indirectPoolCents,
    weights
  );

  let retainedByParentCents = 0;
  let totalCrossChargedBaseCents = 0;
  let totalMarkupCents = 0;
  let totalInvoicedToSubsCents = 0;

  const allocations = entities.map((e, idx) => {
    const directCents = directByEntity.get(e.id) || 0;
    const allocatedIndirectCents = indirectSharesCents[idx] || 0;
    const subtotalBaseCents = directCents + allocatedIndirectCents;
    const sharePct = totalWeight > 0 ? (weights[idx] / totalWeight) * 100 : 0;

    if (e.isParent) {
      retainedByParentCents += subtotalBaseCents;
      return {
        entityId: e.id,
        entityName: e.name,
        countryCode: e.countryCode,
        isParent: true,
        allocationKeyValue: weights[idx],
        allocationSharePct: sharePct,
        directCents,
        allocatedIndirectCents,
        subtotalBaseCents,
        markupPct: 0,
        markupCents: 0,
        totalInvoiceCents: 0,
        retainedByParentCents: subtotalBaseCents,
      };
    }

    const markupCents = Math.round(
      (subtotalBaseCents * effectiveMarkupPct) / 100
    );
    const totalInvoiceCents = subtotalBaseCents + markupCents;
    totalCrossChargedBaseCents += subtotalBaseCents;
    totalMarkupCents += markupCents;
    totalInvoicedToSubsCents += totalInvoiceCents;

    return {
      entityId: e.id,
      entityName: e.name,
      countryCode: e.countryCode,
      isParent: false,
      allocationKeyValue: weights[idx],
      allocationSharePct: sharePct,
      directCents,
      allocatedIndirectCents,
      subtotalBaseCents,
      markupPct: effectiveMarkupPct,
      markupCents,
      totalInvoiceCents,
      retainedByParentCents: 0,
    };
  });

  const allocatedIndirectSum = allocations.reduce(
    (acc, a) => acc + a.allocatedIndirectCents,
    0
  );
  const allocatedDirectSum = allocations.reduce(
    (acc, a) => acc + a.directCents,
    0
  );
  const poolTieOutVarianceCents =
    totalChargeablePoolCents - (allocatedIndirectSum + allocatedDirectSum);

  // Build Balanced Intercompany & Eliminating Journal Entries ($0.00 variance)
  const parentName =
    entities.find((e) => e.isParent)?.name || "Parent Service Provider";
  const subAllocations = allocations.filter(
    (a) => !a.isParent && a.totalInvoiceCents > 0
  );

  const je1Lines = [];
  for (const sub of subAllocations) {
    je1Lines.push({
      entity: parentName,
      accountCode: "1350",
      accountName: `Intercompany AR — ${sub.entityName} (${sub.countryCode})`,
      debitCents: sub.totalInvoiceCents,
      creditCents: 0,
      memo: `IC Mgmt Fee Invoice (${config.periodLabel}, +${effectiveMarkupPct.toFixed(1)}% markup)`,
    });
  }
  if (totalInvoicedToSubsCents > 0) {
    je1Lines.push({
      entity: parentName,
      accountCode: "4910",
      accountName: "Intercompany Service & Management Fee Revenue",
      debitCents: 0,
      creditCents: totalInvoicedToSubsCents,
      memo: `Total cross-charged service fees (Excl. ${formatCurrencyWhole(shareholderExcludedCents)} Shareholder Costs)`,
    });
  }

  const je2Lines = [];
  for (const sub of subAllocations) {
    je2Lines.push({
      entity: sub.entityName,
      accountCode: "6910",
      accountName: "Intercompany Service & Management Fee Expense",
      debitCents: sub.totalInvoiceCents,
      creditCents: 0,
      memo: `OECD Ch. VII Service Fee (${sub.allocationSharePct.toFixed(1)}% ${config.allocationKey} share + Direct)`,
    });
    je2Lines.push({
      entity: sub.entityName,
      accountCode: "2350",
      accountName: `Intercompany AP — ${parentName}`,
      debitCents: 0,
      creditCents: sub.totalInvoiceCents,
      memo: `Payable to ${parentName} under Intercompany Service Agreement`,
    });
  }

  const je3Lines = [];
  if (totalInvoicedToSubsCents > 0) {
    je3Lines.push({
      entity: "CONSOLIDATION",
      accountCode: "4910",
      accountName: "ELIM: Intercompany Service Revenue",
      debitCents: totalInvoicedToSubsCents,
      creditCents: 0,
      memo: "Eliminate intercompany management fee revenue on consolidation",
    });
    je3Lines.push({
      entity: "CONSOLIDATION",
      accountCode: "6910",
      accountName: "ELIM: Intercompany Service Expense",
      debitCents: 0,
      creditCents: totalInvoicedToSubsCents,
      memo: "Eliminate intercompany management fee expense on consolidation",
    });
    je3Lines.push({
      entity: "CONSOLIDATION",
      accountCode: "2350",
      accountName: "ELIM: Intercompany Accounts Payable",
      debitCents: totalInvoicedToSubsCents,
      creditCents: 0,
      memo: "Eliminate intercompany AP against Parent IC AR",
    });
    je3Lines.push({
      entity: "CONSOLIDATION",
      accountCode: "1350",
      accountName: "ELIM: Intercompany Accounts Receivable",
      debitCents: 0,
      creditCents: totalInvoicedToSubsCents,
      memo: "Eliminate intercompany AR against Subsidiary IC AP",
    });
  }

  const makeBlock = (id, title, subtitle, lines) => {
    const totalDebitsCents = lines.reduce((acc, l) => acc + l.debitCents, 0);
    const totalCreditsCents = lines.reduce((acc, l) => acc + l.creditCents, 0);
    return {
      id,
      title,
      subtitle,
      lines,
      totalDebitsCents,
      totalCreditsCents,
      varianceCents: totalDebitsCents - totalCreditsCents,
    };
  };

  const journalEntries = [
    makeBlock(
      "je-parent",
      "JE #1 — Parent Entity (Service Provider Billing)",
      `Books intercompany receivable & service revenue on ${parentName} ledger`,
      je1Lines
    ),
    makeBlock(
      "je-subs",
      "JE #2 — Foreign Subsidiaries (Service Recipient Accrual)",
      "Books deductible intercompany management fee expense & payable on each foreign subsidiary ledger",
      je2Lines
    ),
    makeBlock(
      "je-elim",
      "JE #3 — Consolidation Elimination Entry ($0.00 Net Impact)",
      "Eliminates intercompany P&L (4910/6910) and Balance Sheet (1350/2350) balances at group consolidation",
      je3Lines
    ),
  ];

  return {
    markupRegime: config.markupRegime,
    allocationKey: config.allocationKey,
    periodLabel: config.periodLabel,
    totalPoolCents,
    shareholderExcludedCents,
    directPoolCents,
    indirectPoolCents,
    totalChargeablePoolCents,
    retainedByParentCents,
    totalCrossChargedBaseCents,
    effectiveMarkupPct,
    totalMarkupCents,
    totalInvoicedToSubsCents,
    poolTieOutVarianceCents,
    lvaigsEligibleWarningCount,
    scmEligibleWarningCount,
    allocations,
    journalEntries,
  };
}

export const JURISDICTIONS = [
  {
    code: "US",
    country: "United States",
    region: "North America",
    cbcrThresholdEurM: 750,
    cbcrRule: "Form 8975 if Consolidated Rev >= $850M USD",
    masterFileThresholdUsdM: null,
    masterFileRule: "No statutory OECD Master File; §6662(e) contemporaneous study strongly advised",
    localFileThresholdUsdM: 0,
    localFileRule: "Contemporaneous §6662(e) documentation due within 30 days of IRS request",
    keyReturnForm: "Form 5471 / Form 5472 / Form 8975",
    penaltyHighlight: "$25,000/form failure penalty (5472); $10,000/form (5471); 20%/40% §6662",
    amountBSupport: "IRS Notice 2025-04 (Optional election for FY2025+)",
  },
  {
    code: "DE",
    country: "Germany",
    region: "Europe",
    cbcrThresholdEurM: 750,
    cbcrRule: "CbCR >= €750M (§138a AO)",
    masterFileThresholdUsdM: 108,
    masterFileRule: "Local Entity Rev >= €100M (§90(3) AO)",
    localFileThresholdUsdM: 6.5,
    localFileRule: "Goods >= €6M or Services >= €600K; 30-day automatic audit submission (2025 reform)",
    keyReturnForm: "§90 AO / GAufzV Transaction Matrix",
    penaltyHighlight: "5%–10% of income adjustment (min €5,000); €100/day late surcharge",
    amountBSupport: "Monitoring / EU treaty coordination",
  },
  {
    code: "GB",
    country: "United Kingdom",
    region: "Europe",
    cbcrThresholdEurM: 750,
    cbcrRule: "CbCR >= €750M (HMRC)",
    masterFileThresholdUsdM: 810,
    masterFileRule: "Mandatory Master & Local File for MNEs >= €750M (FA 2023)",
    localFileThresholdUsdM: 55,
    localFileRule: "SME exemption (<250 staff & <€50M rev); Local File required >= €750M MNE",
    keyReturnForm: "CT600 + Master/Local File (Summary Audit Trail)",
    penaltyHighlight: "Up to 30%–100% of tax understated (presumption of carelessness if no Local File)",
    amountBSupport: "HMRC consultation / supportive",
  },
  {
    code: "FR",
    country: "France",
    region: "Europe",
    cbcrThresholdEurM: 750,
    cbcrRule: "Form 2258-SD >= €750M",
    masterFileThresholdUsdM: 162,
    masterFileRule: "French Entity Rev or Gross Assets >= €150M (lowered from €400M in 2024)",
    localFileThresholdUsdM: 162,
    localFileRule: "Contemporaneous Local File binding under Art. L13 AA LPF (>= €150M)",
    keyReturnForm: "Form 2257-SD (Simplified TP Return >= €50M)",
    penaltyHighlight: "Min €50,000/yr or 0.5% of undocumented IC transactions",
    amountBSupport: "EU / OECD active participant",
  },
  {
    code: "NL",
    country: "Netherlands",
    region: "Europe",
    cbcrThresholdEurM: 750,
    cbcrRule: "CbCR >= €750M (Art. 29c CITA)",
    masterFileThresholdUsdM: 54,
    masterFileRule: "Consolidated Group Rev >= €50M (Art. 29g CITA)",
    localFileThresholdUsdM: 54,
    localFileRule: "Local File >= €50M consolidated; general Art. 8b CITA docs below €50M",
    keyReturnForm: "CIT Return + Art. 29g Master/Local File",
    penaltyHighlight: "Reversal of burden of proof + up to 50%–100% willful penalties",
    amountBSupport: "Dutch Decree supports Amount B for qualifying jurisdictions",
  },
  {
    code: "IE",
    country: "Ireland",
    region: "Europe",
    cbcrThresholdEurM: 750,
    cbcrRule: "CbCR >= €750M (Revenue)",
    masterFileThresholdUsdM: 270,
    masterFileRule: "Group Rev >= €250M (Part 35A TCA 1997)",
    localFileThresholdUsdM: 54,
    localFileRule: "Group Rev >= €50M; SME exemption applies below EU SME thresholds",
    keyReturnForm: "CT1 TP Declaration + Master/Local File",
    penaltyHighlight: "€25,000 fixed penalty + €100/day for failure to deliver TP docs",
    amountBSupport: "Evaluating EU implementation",
  },
  {
    code: "ES",
    country: "Spain",
    region: "Europe",
    cbcrThresholdEurM: 750,
    cbcrRule: "Model 231 >= €750M",
    masterFileThresholdUsdM: 48.6,
    masterFileRule: "Group Net Turnover >= €45M (Full Master File)",
    localFileThresholdUsdM: 10.8,
    localFileRule: "Simplified Local File >= €10M; Full Local File >= €45M (IC > €250K/entity)",
    keyReturnForm: "Model 232 (Related-Party Return)",
    penaltyHighlight: "€1,000/data item or 15% of adjustment",
    amountBSupport: "Monitoring OECD adoption",
  },
  {
    code: "CA",
    country: "Canada",
    region: "North America",
    cbcrThresholdEurM: 750,
    cbcrRule: "Form RC4649 >= €750M",
    masterFileThresholdUsdM: null,
    masterFileRule: "No statutory Master File; CRA requires contemporaneous §247(4) documentation",
    localFileThresholdUsdM: 0.75,
    localFileRule: "Form T106 required if non-arm's-length IC transactions > CAD $1M",
    keyReturnForm: "Form T106 + §247(4) Contemporaneous Docs",
    penaltyHighlight: "10% TP penalty if adjustment > lesser of CAD $5M or 10% gross revenue",
    amountBSupport: "CRA reviewing Amount B alignment",
  },
  {
    code: "AU",
    country: "Australia",
    region: "APAC",
    cbcrThresholdEurM: 750,
    cbcrRule: "CbCR >= AUD $1B (Significant Global Entity)",
    masterFileThresholdUsdM: 650,
    masterFileRule: "Mandatory Master File for SGEs (Global Rev >= AUD $1B)",
    localFileThresholdUsdM: 1.3,
    localFileRule: "International Dealings Schedule (IDS) if IC dealings > AUD $2M; SGE Local File",
    keyReturnForm: "ATO IDS + SGE Master/Local File",
    penaltyHighlight: "Up to AUD $825,000 SGE late filing penalty + 25%–50% shortfall penalty",
    amountBSupport: "ATO reviewing optionality",
  },
  {
    code: "SG",
    country: "Singapore",
    region: "APAC",
    cbcrThresholdEurM: 750,
    cbcrRule: "CbCR >= S$1.125B (IRAS)",
    masterFileThresholdUsdM: 7.5,
    masterFileRule: "Group-level info inside Contemporaneous TP Docs if Gross Rev > S$10M",
    localFileThresholdUsdM: 7.5,
    localFileRule: "Mandatory if Gross Rev > S$10M & RPT > S$15M (goods/loans) or S$2M (services)",
    keyReturnForm: "Form C RPT Disclosure (> S$15M RPT)",
    penaltyHighlight: "5% surcharge on TP adjustment + up to S$10,000 non-compliance fine",
    amountBSupport: "IRAS evaluating simplified approach",
  },
  {
    code: "IN",
    country: "India",
    region: "APAC",
    cbcrThresholdEurM: 750,
    cbcrRule: "Form 3CEAD >= INR 6,400 Cr (~€750M)",
    masterFileThresholdUsdM: 60,
    masterFileRule: "Form 3CEAA if Group Rev > INR 500 Cr (~$60M) & IC > INR 50 Cr",
    localFileThresholdUsdM: 0.12,
    localFileRule: "Mandatory Rule 10D TP Study if International Transactions > INR 1 Cr (~$120K)",
    keyReturnForm: "Form 3CEB (CA-Certified TP Audit Report)",
    penaltyHighlight: "2% of international transaction value for missing docs + 50%–200% tax penalty",
    amountBSupport: "India expressed reservations; Safe Harbor Rules apply",
  },
  {
    code: "JP",
    country: "Japan",
    region: "APAC",
    cbcrThresholdEurM: 750,
    cbcrRule: "CbCR >= JPY 100B (NTA)",
    masterFileThresholdUsdM: 660,
    masterFileRule: "Group Consolidated Rev >= JPY 100B (e-Tax filing within 1 year)",
    localFileThresholdUsdM: 33,
    localFileRule: "Contemporaneous Local File if IC with one foreign affiliate >= JPY 5B (or JPY 300M IP)",
    keyReturnForm: "Schedule 17(4) Foreign Related Party Disclosure",
    penaltyHighlight: "Presumptive taxation (secret comparables) if Local File not delivered in 45 days",
    amountBSupport: "NTA actively supporting OECD Amount B",
  },
  {
    code: "BR",
    country: "Brazil",
    region: "LATAM",
    cbcrThresholdEurM: 750,
    cbcrRule: "ECF Block W >= BRL 2.26B (~€750M)",
    masterFileThresholdUsdM: 100,
    masterFileRule: "Law 14.596/2023 OECD-aligned Master File if IC > BRL 500M (Full) or BRL 15M (Simplified)",
    localFileThresholdUsdM: 3,
    localFileRule: "Mandatory OECD Local File (IN RFB 2.161/2023) if IC > BRL 15M (~$3M)",
    keyReturnForm: "ECF Block X + OECD Master/Local File",
    penaltyHighlight: "0.2% of gross revenue per month late (up to BRL 5M) + 75% tax deficiency penalty",
    amountBSupport: "Law 14.596/2023 aligned with OECD; monitoring Amount B",
  },
  {
    code: "CN",
    country: "China",
    region: "APAC",
    cbcrThresholdEurM: 750,
    cbcrRule: "CbCR >= RMB 5.5B (SAT Notice 42)",
    masterFileThresholdUsdM: 140,
    masterFileRule: "Master File if IC transactions > RMB 1B or foreign parent prepares Master File",
    localFileThresholdUsdM: 28,
    localFileRule: "Local File if Tangible IC > RMB 200M or Services/Royalties > RMB 40M",
    keyReturnForm: "Annual Related-Party Transactions Filing (RPT Forms)",
    penaltyHighlight: "PBOC benchmark interest + 5% penalty surcharge on TP adjustments",
    amountBSupport: "STA monitoring; domestic location savings focus",
  },
  {
    code: "MX",
    country: "Mexico",
    region: "LATAM",
    cbcrThresholdEurM: 750,
    cbcrRule: "CbCR >= MXN 12B",
    masterFileThresholdUsdM: 55,
    masterFileRule: "Master & Local File if Mexican revenue >= MXN 1.016B (~$55M)",
    localFileThresholdUsdM: 0.7,
    localFileRule: "Contemporaneous TP study required for all foreign & domestic IC (>MXN 13M rev)",
    keyReturnForm: "Annex 9 DIM + Local/Master Informative Returns",
    penaltyHighlight: "Non-deductibility of IC payments + 55%–75% tax omission fines",
    amountBSupport: "High interest (covered jurisdiction candidate)",
  },
  {
    code: "IT",
    country: "Italy",
    region: "Europe",
    cbcrThresholdEurM: 750,
    cbcrRule: "CbCR >= €750M",
    masterFileThresholdUsdM: 0,
    masterFileRule: "Optional Master & Local File (with electronic timestamp) grants 100% Penalty Protection",
    localFileThresholdUsdM: 0,
    localFileRule: "Strongly recommended with digital signature before tax return filing",
    keyReturnForm: "Modello Redditi (RS106 Penalty Protection Election)",
    penaltyHighlight: "90%–180% administrative penalty without valid timestamped TP documentation",
    amountBSupport: "EU / OECD participant",
  },
  {
    code: "CH",
    country: "Switzerland",
    region: "Europe",
    cbcrThresholdEurM: 750,
    cbcrRule: "CbCR >= CHF 900M",
    masterFileThresholdUsdM: null,
    masterFileRule: "No statutory Master/Local File form; arm's-length support required on cantonal audit",
    localFileThresholdUsdM: null,
    localFileRule: "OECD Guidelines directly referenced by FTA; safe harbor interest rates published annually",
    keyReturnForm: "Cantonal Corporate Tax Return + Safe Harbor Interest Check",
    penaltyHighlight: "35% federal withholding tax on hidden profit distributions",
    amountBSupport: "Supports OECD Guidelines directly",
  },
  {
    code: "KR",
    country: "South Korea",
    region: "APAC",
    cbcrThresholdEurM: 750,
    cbcrRule: "CbCR >= KRW 1T",
    masterFileThresholdUsdM: 75,
    masterFileRule: "Local Entity Sales > KRW 100B & Foreign IC > KRW 50B",
    localFileThresholdUsdM: 75,
    localFileRule: "Master & Local File due within 12 months of fiscal year-end",
    keyReturnForm: "Summary of International Transactions + Master/Local File",
    penaltyHighlight: "KRW 30M per missing report (up to KRW 90M) + 10%–40% underreporting penalty",
    amountBSupport: "NTS reviewing Amount B implementation",
  },
  {
    code: "LU",
    country: "Luxembourg",
    region: "Europe",
    cbcrThresholdEurM: 750,
    cbcrRule: "CbCR >= €750M",
    masterFileThresholdUsdM: null,
    masterFileRule: "General Art. 56/56bis LIR arm's-length documentation & financing Circular 56/1",
    localFileThresholdUsdM: 0,
    localFileRule: "Contemporaneous TP study expected for intragroup financing & IP structures",
    keyReturnForm: "Form 500 Corporate Tax Return (IC Disclosures)",
    penaltyHighlight: "Hidden dividend distribution WHT (15%) + interest",
    amountBSupport: "EU / OECD participant",
  },
  {
    code: "BE",
    country: "Belgium",
    region: "Europe",
    cbcrThresholdEurM: 750,
    cbcrRule: "Form 275.CBC >= €750M",
    masterFileThresholdUsdM: 54,
    masterFileRule: "Belgian entity > €50M rev OR €1B assets OR 100 FTEs (Form 275.MF)",
    localFileThresholdUsdM: 54,
    localFileRule: "Form 275.LF Part I/II mandatory if Belgian thresholds exceeded (IC > €1M)",
    keyReturnForm: "Form 275.MF & Form 275.LF",
    penaltyHighlight: "€1,250 to €25,000 per violation + 10%–200% tax increase",
    amountBSupport: "EU / OECD participant",
  },
  {
    code: "SE",
    country: "Sweden",
    region: "Europe",
    cbcrThresholdEurM: 750,
    cbcrRule: "CbCR >= SEK 7B",
    masterFileThresholdUsdM: 25,
    masterFileRule: "Exempt only if SME (<250 employees AND <SEK 450M rev or <SEK 400M assets)",
    localFileThresholdUsdM: 25,
    localFileRule: "Required for non-SMEs; immaterial IC transactions (<SEK 5M/counterparty) excluded",
    keyReturnForm: "Master File & Local File (on Skatteverket request)",
    penaltyHighlight: "40% tax surcharge on TP adjustments",
    amountBSupport: "EU / OECD participant",
  },
  {
    code: "PL",
    country: "Poland",
    region: "Europe",
    cbcrThresholdEurM: 750,
    cbcrRule: "CBC-R >= PLN 3.25B / €750M",
    masterFileThresholdUsdM: 50,
    masterFileRule: "Group Consolidated Rev > PLN 200M (~$50M)",
    localFileThresholdUsdM: 0.5,
    localFileRule: "Goods/Finance > PLN 10M; Services > PLN 2M (~$500K); TPR-C electronic form",
    keyReturnForm: "TPR-C Electronic TP Return + Local File",
    penaltyHighlight: "10%–30% additional tax liability + personal Fiscal Penal Code fines",
    amountBSupport: "Evaluating EU coordination",
  },
];

export function computeComplianceMatrix(profile, entities) {
  const fx = profile.eurUsdFxRate > 0 ? profile.eurUsdFxRate : 1.08;
  const revUsd = Math.max(0, profile.consolidatedRevenueUsd);
  const revEur = revUsd / fx;
  const revUsdM = revUsd / 1_000_000;
  const revEurM = revEur / 1_000_000;

  const exceedsOecd750mEurCbcr = revEurM >= 750;
  const exceedsIrs850mUsdCbcr = revUsdM >= 850;
  const cbcrOecdThresholdUsdEquivalentCents = toCents(750_000_000 * fx);
  const cbcrFxCliffDetected = !exceedsIrs850mUsdCbcr && exceedsOecd750mEurCbcr;
  const cbcrFxCliffNote = cbcrFxCliffDetected
    ? `FX SECONDARY-FILING CLIFF: Consolidated revenue (${formatCompactCurrency(toCents(revUsd))}) sits below IRS Form 8975's $850M USD floor, yet equals €${revEurM.toFixed(1)}M (>= €750M OECD CbCR at ${fx.toFixed(2)} EUR/USD). EU/OECD subsidiaries face local secondary CbCR filing unless the US parent files Form 8975 voluntarily.`
    : exceedsIrs850mUsdCbcr && !exceedsOecd750mEurCbcr
    ? `US-ONLY CBCR TRIGGER: Consolidated revenue exceeds IRS Form 8975's $850M USD threshold while sitting below €750M at ${fx.toFixed(2)} EUR/USD.`
    : exceedsOecd750mEurCbcr && exceedsIrs850mUsdCbcr
    ? `FULL CBCR TRIGGERED: Exceeds both OECD €750M (€${revEurM.toFixed(1)}M) and IRS Form 8975 $850M (${formatCompactCurrency(toCents(revUsd))}).`
    : `Below OECD €750M (USD equivalent ${formatCompactCurrency(cbcrOecdThresholdUsdEquivalentCents)} at ${fx.toFixed(2)} EUR/USD) and IRS $850M CbCR thresholds.`;

  const activeSet = new Set(
    [
      ...(profile.activeJurisdictions || []),
      profile.ultimateParentCountry || "US",
      ...(entities || []).map((e) => e.countryCode),
    ]
      .filter(Boolean)
      .map((c) => String(c).toUpperCase())
  );

  // Map local entity revenue & IC volume per country
  const entityMetricsByCountry = new Map();
  for (const e of entities || []) {
    const code = String(e.countryCode || "").toUpperCase();
    const cur = entityMetricsByCountry.get(code) || { revM: 0, icM: 0 };
    cur.revM += Math.max(0, e.revenueUsd) / 1_000_000;
    cur.icM += Math.max(0, e.intercompanyVolumeUsd) / 1_000_000;
    entityMetricsByCountry.set(code, cur);
  }

  let requiredCount = 0;

  const rows = JURISDICTIONS.map((spec) => {
    const activeInGroup = activeSet.has(spec.code);
    const local = entityMetricsByCountry.get(spec.code);

    const cbcrRequired =
      spec.code === "US"
        ? exceedsIrs850mUsdCbcr || exceedsOecd750mEurCbcr
        : revEurM >= spec.cbcrThresholdEurM;

    const cbcrStatus = cbcrRequired
      ? "REQUIRED"
      : revEurM >= 600
      ? "CONDITIONAL"
      : "BELOW_THRESHOLD";

    let masterFileStatus = "BELOW_THRESHOLD";
    if (spec.masterFileThresholdUsdM === null) {
      masterFileStatus = activeInGroup ? "CONDITIONAL" : "BELOW_THRESHOLD";
    } else if (spec.masterFileThresholdUsdM === 0) {
      masterFileStatus = activeInGroup ? "CONDITIONAL" : "BELOW_THRESHOLD";
    } else if (revUsdM >= spec.masterFileThresholdUsdM) {
      masterFileStatus = "REQUIRED";
    } else if (revUsdM >= spec.masterFileThresholdUsdM * 0.75) {
      masterFileStatus = "CONDITIONAL";
    }

    let localFileStatus = "BELOW_THRESHOLD";
    if (spec.localFileThresholdUsdM === null) {
      localFileStatus = activeInGroup ? "CONDITIONAL" : "BELOW_THRESHOLD";
    } else if (spec.localFileThresholdUsdM === 0) {
      localFileStatus = activeInGroup ? "REQUIRED" : "CONDITIONAL";
    } else {
      const compareMetric =
        local && local.icM > 0
          ? Math.max(local.revM, local.icM)
          : local && local.revM > 0
          ? local.revM
          : revUsdM;
      if (compareMetric >= spec.localFileThresholdUsdM) {
        localFileStatus = "REQUIRED";
      } else if (compareMetric >= spec.localFileThresholdUsdM * 0.65) {
        localFileStatus = "CONDITIONAL";
      }
    }

    if (
      activeInGroup &&
      (cbcrStatus === "REQUIRED" ||
        masterFileStatus === "REQUIRED" ||
        localFileStatus === "REQUIRED")
    ) {
      requiredCount += 1;
    }

    return {
      code: spec.code,
      country: spec.country,
      region: spec.region,
      activeInGroup,
      cbcrStatus,
      cbcrRule: spec.cbcrRule,
      masterFileStatus,
      masterFileRule: spec.masterFileRule,
      localFileStatus,
      localFileRule: spec.localFileRule,
      keyReturnForm: spec.keyReturnForm,
      penaltyHighlight: spec.penaltyHighlight,
      amountBSupport: spec.amountBSupport,
    };
  });

  // Sort active jurisdictions first, then alphabetical
  rows.sort((a, b) => {
    if (a.activeInGroup !== b.activeInGroup) return a.activeInGroup ? -1 : 1;
    return a.country.localeCompare(b.country);
  });

  const form5472PenaltyExposureUsd = profile.hasForeignOwned25PctUsCorp
    ? Math.max(1, profile.form5472Count) * 25_000
    : 0;
  const form5471PenaltyExposureUsd = profile.hasUsOwnedForeignCfc
    ? Math.max(1, profile.form5471Count) * 10_000
    : 0;

  return {
    groupName: profile.groupName,
    ultimateParentCountry: profile.ultimateParentCountry,
    eurUsdFxRate: fx,
    consolidatedRevenueUsdCents: toCents(revUsd),
    consolidatedRevenueEurCents: toCents(revEur),
    exceedsOecd750mEurCbcr,
    exceedsIrs850mUsdCbcr,
    cbcrOecdThresholdUsdEquivalentCents,
    cbcrFxCliffDetected,
    cbcrFxCliffNote,
    form5472PenaltyExposureUsd,
    form5471PenaltyExposureUsd,
    requiredCount,
    activeJurisdictionCount: rows.filter((r) => r.activeInGroup).length,
    totalJurisdictionsCount: rows.length,
    rows,
  };
}

export function computeTransferPricingStudy(params) {
  const { computed, iqr } = computeComparablesAndIqr(
    params.comparables,
    params.pliType
  );
  const testedParty = computeTestedParty(params.testedParty, iqr);
  const managementFee = computeManagementFeePool(
    params.costPool,
    params.entities,
    params.mgmtConfig
  );
  const complianceMatrix = computeComplianceMatrix(
    params.compliance,
    params.entities
  );

  return {
    comparables: computed,
    iqr,
    testedParty,
    managementFee,
    complianceMatrix,
  };
}

export function normalizeStudyInput(raw) {
  if (!raw || typeof raw !== "object") {
    throw new Error("Input JSON must be an object containing transfer pricing study fields.");
  }

  const pliType = String(raw.pliType || "NCP").toUpperCase();
  if (!VALID_PLIS.includes(pliType)) {
    throw new Error(
      `Invalid pliType "${raw.pliType}". Expected one of: ${VALID_PLIS.join(", ")}`
    );
  }

  const comparables = Array.isArray(raw.comparables)
    ? raw.comparables.map((c, idx) => ({
        id: String(c.id || `c${idx + 1}`),
        name: String(c.name || `Comparable ${idx + 1}`),
        country: String(c.country || "US").toUpperCase(),
        sicCode: String(c.sicCode || "7371"),
        activity: String(c.activity || "Comparable Activity"),
        included: c.included !== false,
        years: Array.isArray(c.years)
          ? c.years.map((y, yi) => ({
              year: Number(y.year) || 2023 + yi,
              revenue: Number(y.revenue) || 0,
              cogs: Number(y.cogs) || 0,
              opex: Number(y.opex) || 0,
            }))
          : [],
      }))
    : [];

  const tp = raw.testedParty || {};
  const testedParty = {
    entityName: String(tp.entityName || "Tested Party Entity"),
    country: String(tp.country || "US").toUpperCase(),
    counterpartyName: String(tp.counterpartyName || "Related Counterparty"),
    counterpartyCountry: String(tp.counterpartyCountry || "US").toUpperCase(),
    transactionType: String(tp.transactionType || "Intercompany Controlled Transaction"),
    fiscalYear: Number(tp.fiscalYear) || 2025,
    revenue: Number(tp.revenue) || 0,
    cogs: Number(tp.cogs) || 0,
    opex: Number(tp.opex) || 0,
    usGrossReceipts: Number(tp.usGrossReceipts) || 0,
    usCorporateTaxRatePct:
      tp.usCorporateTaxRatePct !== undefined ? Number(tp.usCorporateTaxRatePct) : 21,
    contemporaneousDocsInPlace: Boolean(tp.contemporaneousDocsInPlace),
    isBaselineWholesaleDistributor: Boolean(tp.isBaselineWholesaleDistributor),
    dealsInCommoditiesOrDigital: Boolean(tp.dealsInCommoditiesOrDigital),
  };

  const costPool = Array.isArray(raw.costPool)
    ? raw.costPool.map((item, idx) => ({
        id: String(item.id || `cp${idx + 1}`),
        department: String(item.department || `Department ${idx + 1}`),
        description: String(item.description || ""),
        category: String(item.category || "INDIRECT_POOL").toUpperCase(),
        amountUsd: Number(item.amountUsd) || 0,
        directEntityId: item.directEntityId ? String(item.directEntityId) : undefined,
        isLvaigsEligible: item.isLvaigsEligible !== false,
        isScmEligible: item.isScmEligible !== false,
      }))
    : [];

  const entities = Array.isArray(raw.entities)
    ? raw.entities.map((e, idx) => ({
        id: String(e.id || `ent-${idx + 1}`),
        name: String(e.name || `Entity ${idx + 1}`),
        countryCode: String(e.countryCode || "US").toUpperCase(),
        isParent: Boolean(e.isParent),
        headcount: Number(e.headcount) || 0,
        revenueUsd: Number(e.revenueUsd) || 0,
        assetsUsd: Number(e.assetsUsd) || 0,
        intercompanyVolumeUsd: Number(e.intercompanyVolumeUsd) || 0,
      }))
    : [];

  const mc = raw.mgmtConfig || {};
  const markupRegime = String(mc.markupRegime || "LVAIGS_5").toUpperCase();
  const allocationKey = String(mc.allocationKey || "HEADCOUNT").toUpperCase();
  const mgmtConfig = {
    markupRegime: VALID_MARKUP_REGIMES.includes(markupRegime)
      ? markupRegime
      : "LVAIGS_5",
    customMarkupPct:
      mc.customMarkupPct !== undefined ? Number(mc.customMarkupPct) : 5.0,
    allocationKey: VALID_ALLOCATION_KEYS.includes(allocationKey)
      ? allocationKey
      : "HEADCOUNT",
    includeParentInAllocation: mc.includeParentInAllocation !== false,
    erpSystem: String(mc.erpSystem || "NETSUITE").toUpperCase(),
    periodLabel: String(mc.periodLabel || "FY 2025"),
  };

  const comp = raw.compliance || {};
  const compliance = {
    groupName: String(comp.groupName || "Multinational Group"),
    ultimateParentCountry: String(comp.ultimateParentCountry || "US").toUpperCase(),
    consolidatedRevenueUsd: Number(comp.consolidatedRevenueUsd) || 0,
    eurUsdFxRate: Number(comp.eurUsdFxRate) > 0 ? Number(comp.eurUsdFxRate) : 1.08,
    hasForeignOwned25PctUsCorp: Boolean(comp.hasForeignOwned25PctUsCorp),
    form5472Count: Number(comp.form5472Count) || 0,
    hasUsOwnedForeignCfc: Boolean(comp.hasUsOwnedForeignCfc),
    form5471Count: Number(comp.form5471Count) || 0,
    activeJurisdictions: Array.isArray(comp.activeJurisdictions)
      ? comp.activeJurisdictions.map((c) => String(c).toUpperCase())
      : [],
  };

  return {
    id: raw.id,
    name: raw.name,
    description: raw.description,
    pliType,
    comparables,
    testedParty,
    costPool,
    entities,
    mgmtConfig,
    compliance,
  };
}

// ============================================================================
// Built-in Synthetic Presets (matching TransferPricingSheet sampleData.ts)
// ============================================================================

function makeNcpComp(id, name, country, sicCode, activity, targetWeightedNcpPct, scaleM) {
  const offsets = [-0.4, 0.0, 0.4];
  const baseCost = Math.round(scaleM * 1_000_000);
  const cogs = Math.round(baseCost * 0.72);
  const opex = baseCost - cogs;
  return {
    id,
    name,
    country,
    sicCode,
    activity,
    included: true,
    years: [2023, 2024, 2025].map((year, idx) => {
      const rate = (targetWeightedNcpPct + offsets[idx]) / 100;
      const revenue = Math.round(baseCost * (1 + rate));
      return { year, revenue, cogs, opex };
    }),
  };
}

function makeRpmComp(id, name, country, sicCode, activity, targetGmPct, revM, opexPctOfRev) {
  const offsets = [-0.5, 0.0, 0.5];
  const rev = Math.round(revM * 1_000_000);
  return {
    id,
    name,
    country,
    sicCode,
    activity,
    included: true,
    years: [2023, 2024, 2025].map((year, idx) => {
      const gm = (targetGmPct + offsets[idx]) / 100;
      const cogs = Math.round(rev * (1 - gm));
      const opex = Math.round(rev * (opexPctOfRev / 100));
      return { year, revenue: rev, cogs, opex };
    }),
  };
}

export const TP_PRESETS = [
  {
    id: "us_saas_eu_india",
    name: "US SaaS Parent + EU & India Subsidiaries (R&D Cost-Plus)",
    shortLabel: "US SaaS + EU/India ($28.5M)",
    description:
      "$28.5M US SaaS parent with Ireland EU sales hub & India captive R&D center. 8 R&D comparables (Q1 6.20% / Median 8.50% / Q3 11.40%); tested party at 4.50% triggers an exact $120,000 IRS §482 median true-up + $640K HQ pool with $90K shareholder cost carved out.",
    pliType: "NCP",
    comparables: [
      makeNcpComp("c1", "Kalyx Software Engineering Ltd", "IN", "7371", "Contract Software R&D", 5.1, 12),
      makeNcpComp("c2", "Vektor Cloud Systems Pvt Ltd", "IN", "7371", "QA & DevOps Engineering", 5.8, 15),
      makeNcpComp("c3", "NordicCode Solutions AB", "SE", "7372", "Captive SaaS Engineering", 6.6, 18),
      makeNcpComp("c4", "Solstice Tech Services Inc", "US", "7371", "Custom Application Dev", 8.2, 22),
      makeNcpComp("c5", "Deccan Digital Labs Ltd", "IN", "7371", "Enterprise Software R&D", 8.8, 14),
      makeNcpComp("c6", "RheinSoft Engineering GmbH", "DE", "7371", "B2B Cloud Development", 10.9, 19),
      makeNcpComp("c7", "Celtic DevOps Partners Ltd", "IE", "7371", "Platform R&D Services", 11.9, 16),
      makeNcpComp("c8", "Apex Core Systems Corp", "CA", "7371", "AI & Infrastructure R&D", 13.5, 20),
    ],
    testedParty: {
      entityName: "CloudScale India R&D Pvt Ltd",
      country: "IN",
      counterpartyName: "CloudScale Holdings Inc (US Parent)",
      counterpartyCountry: "US",
      transactionType: "Contract Software R&D & Engineering Services (Cost-Plus)",
      fiscalYear: 2025,
      revenue: 3_135_000,
      cogs: 2_100_000,
      opex: 900_000,
      usGrossReceipts: 28_500_000,
      usCorporateTaxRatePct: 21,
      contemporaneousDocsInPlace: false,
      isBaselineWholesaleDistributor: false,
      dealsInCommoditiesOrDigital: true,
    },
    costPool: [
      {
        id: "cp1",
        department: "Board & Investor Relations",
        description: "Parent board governance, VC fundraising & SEC/parent statutory audit (Stewardship)",
        category: "SHAREHOLDER",
        amountUsd: 90_000,
        isLvaigsEligible: false,
        isScmEligible: false,
      },
      {
        id: "cp2",
        department: "Cloud Security & IT Ops",
        description: "Group SSO, SOC 2 security monitoring, laptop MDM & SaaS license administration",
        category: "INDIRECT_POOL",
        amountUsd: 210_000,
        isLvaigsEligible: true,
        isScmEligible: true,
      },
      {
        id: "cp3",
        department: "Global Finance & Payroll",
        description: "Shared AP/AR processing, global payroll administration & ERP accounting ops",
        category: "INDIRECT_POOL",
        amountUsd: 165_000,
        isLvaigsEligible: true,
        isScmEligible: true,
      },
      {
        id: "cp4",
        department: "People Ops & Recruiting",
        description: "Global HRIS, benefits administration & technical recruiting coordination",
        category: "INDIRECT_POOL",
        amountUsd: 115_000,
        isLvaigsEligible: true,
        isScmEligible: true,
      },
      {
        id: "cp5",
        department: "EU GDPR & Local Counsel",
        description: "Dedicated EU commercial contract review & Dublin office compliance support",
        category: "DIRECT",
        amountUsd: 60_000,
        directEntityId: "ent-ie",
        isLvaigsEligible: true,
        isScmEligible: true,
      },
    ],
    entities: [
      {
        id: "ent-us",
        name: "CloudScale Holdings Inc",
        countryCode: "US",
        isParent: true,
        headcount: 45,
        revenueUsd: 19_200_000,
        assetsUsd: 14_500_000,
        intercompanyVolumeUsd: 4_100_000,
      },
      {
        id: "ent-ie",
        name: "CloudScale Europe Ltd",
        countryCode: "IE",
        isParent: false,
        headcount: 25,
        revenueUsd: 6_165_000,
        assetsUsd: 3_200_000,
        intercompanyVolumeUsd: 1_850_000,
      },
      {
        id: "ent-in",
        name: "CloudScale India R&D Pvt Ltd",
        countryCode: "IN",
        isParent: false,
        headcount: 30,
        revenueUsd: 3_135_000,
        assetsUsd: 1_400_000,
        intercompanyVolumeUsd: 3_135_000,
      },
    ],
    mgmtConfig: {
      markupRegime: "LVAIGS_5",
      customMarkupPct: 5.0,
      allocationKey: "HEADCOUNT",
      includeParentInAllocation: true,
      erpSystem: "NETSUITE",
      periodLabel: "FY 2025",
    },
    compliance: {
      groupName: "CloudScale Holdings Group",
      ultimateParentCountry: "US",
      consolidatedRevenueUsd: 28_500_000,
      eurUsdFxRate: 1.08,
      hasForeignOwned25PctUsCorp: false,
      form5472Count: 0,
      hasUsOwnedForeignCfc: true,
      form5471Count: 2,
      activeJurisdictions: ["US", "IE", "IN", "DE", "GB"],
    },
  },
  {
    id: "us_importer_asia_mfg",
    name: "US Importer + China/Vietnam Factory (Resale-Minus / RPM)",
    shortLabel: "US Importer + Asia Mfg (RPM)",
    description:
      "$48M US wholesale distributor sourcing finished hardware from related China/Vietnam factories. Benchmarked using Resale Price Gross Margin (RPM) with OECD Pillar One Amount B baseline wholesale distributor indicator.",
    pliType: "RPM",
    comparables: [
      makeRpmComp("r1", "Midwest Industrial Supply Co", "US", "5084", "Wholesale Hardware Dist.", 21.5, 42, 16.2),
      makeRpmComp("r2", "Pacific Rim Components Inc", "US", "5065", "Electronic Hardware Dist.", 24.0, 55, 18.0),
      makeRpmComp("r3", "Heartland Equipment Dist LLC", "US", "5084", "Industrial Wholesale", 25.8, 38, 19.5),
      makeRpmComp("r4", "Summit Hardware Logistics Inc", "US", "5072", "Wholesale Distribution", 28.0, 60, 21.8),
      makeRpmComp("r5", "TriState Commercial Supply", "US", "5084", "B2B Tangible Goods Dist.", 30.2, 48, 23.4),
      makeRpmComp("r6", "Atlantic Trade Distributors", "US", "5065", "Wholesale Electronics", 32.4, 51, 25.1),
      makeRpmComp("r7", "Cascade Wholesale Group", "CA", "5084", "Hardware Wholesale", 35.0, 44, 27.0),
    ],
    testedParty: {
      entityName: "PacificBridge US Distribution Corp",
      country: "US",
      counterpartyName: "PacificBridge Vietnam & Shenzhen Mfg Ltd",
      counterpartyCountry: "CN",
      transactionType: "Inbound Wholesale Import of Finished Hardware (Resale Price Method)",
      fiscalYear: 2025,
      revenue: 36_000_000,
      cogs: 29_160_000,
      opex: 6_120_000,
      usGrossReceipts: 36_000_000,
      usCorporateTaxRatePct: 21,
      contemporaneousDocsInPlace: false,
      isBaselineWholesaleDistributor: true,
      dealsInCommoditiesOrDigital: false,
    },
    costPool: [
      {
        id: "m1",
        department: "Parent Holding Stewardship",
        description: "Group shareholder restructuring, dividend policy & parent audit",
        category: "SHAREHOLDER",
        amountUsd: 120_000,
        isLvaigsEligible: false,
        isScmEligible: false,
      },
      {
        id: "m2",
        department: "Supply Chain & Customs ERP",
        description: "Shared NetSuite WMS, EDI portal & global freight tracking administration",
        category: "INDIRECT_POOL",
        amountUsd: 280_000,
        isLvaigsEligible: true,
        isScmEligible: true,
      },
      {
        id: "m3",
        department: "Quality Assurance & Compliance",
        description: "Factory UL/CE testing & supplier audit management",
        category: "DIRECT",
        amountUsd: 150_000,
        directEntityId: "ent-cn",
        isLvaigsEligible: false,
        isScmEligible: false,
      },
    ],
    entities: [
      {
        id: "ent-us-imp",
        name: "PacificBridge US Distribution Corp",
        countryCode: "US",
        isParent: true,
        headcount: 35,
        revenueUsd: 36_000_000,
        assetsUsd: 18_000_000,
        intercompanyVolumeUsd: 29_160_000,
      },
      {
        id: "ent-cn",
        name: "PacificBridge Shenzhen Mfg Ltd",
        countryCode: "CN",
        isParent: false,
        headcount: 140,
        revenueUsd: 22_000_000,
        assetsUsd: 11_000_000,
        intercompanyVolumeUsd: 22_000_000,
      },
      {
        id: "ent-sg",
        name: "PacificBridge Singapore Sourcing Pte",
        countryCode: "SG",
        isParent: false,
        headcount: 15,
        revenueUsd: 12_000_000,
        assetsUsd: 4_500_000,
        intercompanyVolumeUsd: 11_500_000,
      },
    ],
    mgmtConfig: {
      markupRegime: "CUSTOM",
      customMarkupPct: 7.5,
      allocationKey: "REVENUE",
      includeParentInAllocation: true,
      erpSystem: "NETSUITE",
      periodLabel: "FY 2025",
    },
    compliance: {
      groupName: "PacificBridge Hardware Group",
      ultimateParentCountry: "CN",
      consolidatedRevenueUsd: 48_000_000,
      eurUsdFxRate: 1.08,
      hasForeignOwned25PctUsCorp: true,
      form5472Count: 2,
      hasUsOwnedForeignCfc: false,
      form5471Count: 0,
      activeJurisdictions: ["US", "CN", "SG", "MX"],
    },
  },
  {
    id: "oecd_lvaigs_shared_svc",
    name: "OECD 5% LVAIGS Shared Services Safe Harbor (In-Range)",
    shortLabel: "OECD 5% LVAIGS Safe Harbor",
    description:
      "$62M multinational with UK/DE/SG/CA subsidiaries billing HQ back-office IT, Finance & HR under the OECD Chapter VII 5% Low-Value-Adding Intra-Group Services Safe Harbor, cleanly inside the arm's-length IQR.",
    pliType: "NCP",
    comparables: [
      makeNcpComp("l1", "EuroBackOffice Services BV", "NL", "8741", "Shared Admin Services", 3.4, 14),
      makeNcpComp("l2", "Thames Corporate Ops Ltd", "GB", "8741", "Finance & HR BPO", 4.1, 16),
      makeNcpComp("l3", "Mittelstand Admin GmbH", "DE", "8741", "IT Helpdesk & Payroll", 4.7, 19),
      makeNcpComp("l4", "Maple Leaf Shared Ops Inc", "CA", "8741", "Accounting BPO", 5.2, 15),
      makeNcpComp("l5", "Lion City Corporate Svcs Pte", "SG", "8741", "Regional Back-Office", 5.8, 12),
      makeNcpComp("l6", "Benelux Support Hub SA", "BE", "8741", "HR & IT Shared Services", 6.4, 17),
      makeNcpComp("l7", "Nordic Shared Services AB", "SE", "8741", "Admin Support Hub", 7.1, 13),
      makeNcpComp("l8", "Alpine Ops Support AG", "CH", "8741", "Corporate Support Services", 8.0, 21),
    ],
    testedParty: {
      entityName: "Meridian Global Shared Services LLC",
      country: "US",
      counterpartyName: "Meridian UK / DE / SG / CA Subsidiaries",
      counterpartyCountry: "GB",
      transactionType: "Low-Value-Adding Intra-Group Back-Office Services (OECD 5% Safe Harbor)",
      fiscalYear: 2025,
      revenue: 1_890_000,
      cogs: 1_250_000,
      opex: 550_000,
      usGrossReceipts: 62_000_000,
      usCorporateTaxRatePct: 21,
      contemporaneousDocsInPlace: true,
      isBaselineWholesaleDistributor: false,
      dealsInCommoditiesOrDigital: true,
    },
    costPool: [
      {
        id: "s1",
        department: "Shareholder Governance",
        description: "Parent M&A legal, holding company board fees & consolidated statutory audit",
        category: "SHAREHOLDER",
        amountUsd: 240_000,
        isLvaigsEligible: false,
        isScmEligible: false,
      },
      {
        id: "s2",
        department: "Global IT Helpdesk & SaaS",
        description: "Routine desktop support, M365/Google Workspace admin & ticketing",
        category: "INDIRECT_POOL",
        amountUsd: 680_000,
        isLvaigsEligible: true,
        isScmEligible: true,
      },
      {
        id: "s3",
        department: "Shared Accounts Payable & Payroll",
        description: "Routine invoice processing, expense audit & payroll disbursement",
        category: "INDIRECT_POOL",
        amountUsd: 620_000,
        isLvaigsEligible: true,
        isScmEligible: true,
      },
      {
        id: "s4",
        department: "HR Operations & Compliance",
        description: "Employee onboarding, HRIS admin & routine handbook compliance",
        category: "INDIRECT_POOL",
        amountUsd: 500_000,
        isLvaigsEligible: true,
        isScmEligible: true,
      },
    ],
    entities: [
      {
        id: "ent-m-us",
        name: "Meridian US Parent Inc",
        countryCode: "US",
        isParent: true,
        headcount: 80,
        revenueUsd: 28_000_000,
        assetsUsd: 24_000_000,
        intercompanyVolumeUsd: 1_890_000,
      },
      {
        id: "ent-m-gb",
        name: "Meridian UK Ltd",
        countryCode: "GB",
        isParent: false,
        headcount: 45,
        revenueUsd: 14_000_000,
        assetsUsd: 9_500_000,
        intercompanyVolumeUsd: 620_000,
      },
      {
        id: "ent-m-de",
        name: "Meridian Deutschland GmbH",
        countryCode: "DE",
        isParent: false,
        headcount: 35,
        revenueUsd: 10_000_000,
        assetsUsd: 7_000_000,
        intercompanyVolumeUsd: 490_000,
      },
      {
        id: "ent-m-sg",
        name: "Meridian APAC Pte Ltd",
        countryCode: "SG",
        isParent: false,
        headcount: 20,
        revenueUsd: 6_000_000,
        assetsUsd: 4_000_000,
        intercompanyVolumeUsd: 380_000,
      },
      {
        id: "ent-m-ca",
        name: "Meridian Canada Corp",
        countryCode: "CA",
        isParent: false,
        headcount: 20,
        revenueUsd: 4_000_000,
        assetsUsd: 3_500_000,
        intercompanyVolumeUsd: 310_000,
      },
    ],
    mgmtConfig: {
      markupRegime: "LVAIGS_5",
      customMarkupPct: 5.0,
      allocationKey: "HEADCOUNT",
      includeParentInAllocation: true,
      erpSystem: "SAP",
      periodLabel: "FY 2025",
    },
    compliance: {
      groupName: "Meridian Global Group",
      ultimateParentCountry: "US",
      consolidatedRevenueUsd: 62_000_000,
      eurUsdFxRate: 1.08,
      hasForeignOwned25PctUsCorp: false,
      form5472Count: 0,
      hasUsOwnedForeignCfc: true,
      form5471Count: 4,
      activeJurisdictions: ["US", "GB", "DE", "SG", "CA", "NL"],
    },
  },
  {
    id: "global_ecom_cbcr_750m",
    name: "Global E-Commerce Multi-Entity (>€750M CbCR Check)",
    shortLabel: "Global E-Com (>€750M CbCR)",
    description:
      "$920M (€851.9M) multinational triggering IRS Form 8975 & OECD Action 13 €750M CbCR, Master File & Local Files across 10 jurisdictions, plus an Operating Margin (OM) shortfall crossing IRC §6662(e) 20% penalty thresholds.",
    pliType: "OM",
    comparables: [
      makeRpmComp("e1", "OmniCart Retail Logistics Inc", "US", "5961", "E-Com Distribution", 29.0, 180, 26.2),
      makeRpmComp("e2", "EuroFulfill Commerce BV", "NL", "5961", "Regional E-Com Hub", 31.0, 210, 27.6),
      makeRpmComp("e3", "DirectShip UK Retail Plc", "GB", "5961", "Online Retail Dist.", 32.5, 195, 28.4),
      makeRpmComp("e4", "Hanseatic Digital Retail GmbH", "DE", "5961", "D2C Commerce Ops", 33.0, 220, 28.1),
      makeRpmComp("e5", "MapleDirect Fulfillment Corp", "CA", "5961", "E-Com Distribution", 34.0, 165, 28.5),
      makeRpmComp("e6", "PacificDirect Retail KK", "JP", "5961", "Online Consumer Dist.", 35.5, 240, 29.3),
      makeRpmComp("e7", "SouthernCross E-Com Pty Ltd", "AU", "5961", "D2C Wholesale & Retail", 36.0, 170, 29.0),
      makeRpmComp("e8", "Iberia Online Logistics SA", "ES", "5961", "Digital Commerce Dist.", 37.5, 155, 29.7),
    ],
    testedParty: {
      entityName: "AetherCart Europe BV (Limited Risk Distributor)",
      country: "NL",
      counterpartyName: "AetherCart Global IP Holdings Inc (US Parent)",
      counterpartyCountry: "US",
      transactionType: "Limited Risk Distribution & Branded E-Commerce Fulfillment (TNMM OM)",
      fiscalYear: 2025,
      revenue: 240_000_000,
      cogs: 175_200_000,
      opex: 61_440_000,
      usGrossReceipts: 420_000_000,
      usCorporateTaxRatePct: 21,
      contemporaneousDocsInPlace: false,
      isBaselineWholesaleDistributor: false,
      dealsInCommoditiesOrDigital: true,
    },
    costPool: [
      {
        id: "g1",
        department: "Public Holding Co & SEC Filing",
        description: "NASDAQ compliance, shareholder meetings, Form 10-K audit & investor relations",
        category: "SHAREHOLDER",
        amountUsd: 1_450_000,
        isLvaigsEligible: false,
        isScmEligible: false,
      },
      {
        id: "g2",
        department: "Global ERP & Cloud Platform Ops",
        description: "SAP S/4HANA administration, global cybersecurity & IT service desk",
        category: "INDIRECT_POOL",
        amountUsd: 3_200_000,
        isLvaigsEligible: true,
        isScmEligible: true,
      },
      {
        id: "g3",
        department: "Global Treasury, Tax & Payroll",
        description: "Shared cash pooling ops, indirect tax compliance & global HRIS",
        category: "INDIRECT_POOL",
        amountUsd: 2_100_000,
        isLvaigsEligible: true,
        isScmEligible: true,
      },
      {
        id: "g4",
        department: "EMEA VAT & Customs Center",
        description: "Dedicated EU customs brokerage & VAT compliance for Netherlands warehouse",
        category: "DIRECT",
        amountUsd: 850_000,
        directEntityId: "ent-g-nl",
        isLvaigsEligible: true,
        isScmEligible: true,
      },
    ],
    entities: [
      {
        id: "ent-g-us",
        name: "AetherCart Global Holdings Inc",
        countryCode: "US",
        isParent: true,
        headcount: 420,
        revenueUsd: 420_000_000,
        assetsUsd: 280_000_000,
        intercompanyVolumeUsd: 190_000_000,
      },
      {
        id: "ent-g-nl",
        name: "AetherCart Europe BV",
        countryCode: "NL",
        isParent: false,
        headcount: 260,
        revenueUsd: 240_000_000,
        assetsUsd: 110_000_000,
        intercompanyVolumeUsd: 175_200_000,
      },
      {
        id: "ent-g-de",
        name: "AetherCart Germany GmbH",
        countryCode: "DE",
        isParent: false,
        headcount: 140,
        revenueUsd: 115_000_000,
        assetsUsd: 48_000_000,
        intercompanyVolumeUsd: 82_000_000,
      },
      {
        id: "ent-g-gb",
        name: "AetherCart UK Ltd",
        countryCode: "GB",
        isParent: false,
        headcount: 110,
        revenueUsd: 85_000_000,
        assetsUsd: 35_000_000,
        intercompanyVolumeUsd: 61_000_000,
      },
      {
        id: "ent-g-jp",
        name: "AetherCart Japan KK",
        countryCode: "JP",
        isParent: false,
        headcount: 70,
        revenueUsd: 60_000_000,
        assetsUsd: 27_000_000,
        intercompanyVolumeUsd: 44_000_000,
      },
    ],
    mgmtConfig: {
      markupRegime: "LVAIGS_5",
      customMarkupPct: 5.0,
      allocationKey: "REVENUE",
      includeParentInAllocation: true,
      erpSystem: "SAP",
      periodLabel: "FY 2025",
    },
    compliance: {
      groupName: "AetherCart Global Commerce Group",
      ultimateParentCountry: "US",
      consolidatedRevenueUsd: 920_000_000,
      eurUsdFxRate: 1.08,
      hasForeignOwned25PctUsCorp: false,
      form5472Count: 0,
      hasUsOwnedForeignCfc: true,
      form5471Count: 9,
      activeJurisdictions: ["US", "NL", "DE", "GB", "FR", "ES", "CA", "AU", "JP", "BR"],
    },
  },
];

export function getPresetById(id) {
  return TP_PRESETS.find((p) => p.id === id) || TP_PRESETS[0];
}
